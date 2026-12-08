import { lstat, readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { ORIGINAL_ROOT, REFERENCE_ROOT, atlasPages, hash, imageInfo, planOriginalMedia, safePath,
  spineInfo } from './import-original-media.mjs';

const assert = (condition, message) => { if (!condition) throw new Error(message); };
const readJson = async file => JSON.parse(await readFile(file, 'utf8'));
const local = url => {
  assert(typeof url === 'string' && url.startsWith('/original/'), `Nonlocal native media URL: ${url}`);
  return safePath(url.slice('/original/'.length));
};

async function walk(directory, prefix = '') {
  const result = [];
  for (const name of await readdir(directory)) {
    const file = path.join(directory, name);
    const stat = await lstat(file);
    assert(!stat.isSymbolicLink(), `Native publication contains a symlink: ${prefix}${name}`);
    if (stat.isDirectory()) result.push(...await walk(file, `${prefix}${name}/`));
    else { assert(stat.isFile(), `Unexpected publication object: ${file}`); result.push(`${prefix}${name}`); }
  }
  return result;
}

export async function verifyOriginalMedia({ sourceDirectory } = {}) {
  const manifest = await readJson(path.join(ORIGINAL_ROOT, 'manifest.json'));
  const integrity = await readJson(path.join(REFERENCE_ROOT, 'source-integrity.json'));
  const ui = await readJson(path.join(REFERENCE_ROOT, 'ui-resources.json'));
  assert(manifest.formatVersion === 1 && manifest.originalBuild === integrity.originalBuild, 'Invalid native manifest identity.');
  assert(isDeepStrictEqual(manifest.files, integrity.files), 'Manifest/source-integrity inventory mismatch.');
  const files = new Map();
  for (const [relative, expected] of Object.entries(manifest.files)) {
    assert(safePath(relative) === relative && expected.path === relative && local(expected.url) === relative, `Unsafe file descriptor: ${relative}`);
    const file = path.join(ORIGINAL_ROOT, relative);
    const stat = await lstat(file);
    assert(stat.isFile() && !stat.isSymbolicLink(), `Expected a regular original media file: ${relative}`);
    const bytes = await readFile(file);
    assert(bytes.length === expected.bytes && hash(bytes) === expected.sha256, `Native file hash mismatch: ${relative}`);
    const p = expected.provenance;
    assert(p && ['embedded-payload', 'captured-response'].includes(p.kind), `Missing native provenance: ${relative}`);
    const captures = p.capture;
    assert(Array.isArray(captures) && captures.length && captures.every(capture =>
      /^ev_[a-f\d]{64}$/.test(capture.evidenceId) && /^[a-f\d]{64}$/.test(capture.responseSha256)
      && typeof capture.url === 'string' && (capture.url.includes(manifest.originalBuild)
        || ui.fontFaces.some(face => face.urls.some(url => url.url === capture.url)))), `Invalid source capture link: ${relative}`);
    if (p.kind === 'embedded-payload') assert(integrity.banks.some(bank => bank.path === p.bankPath
      && bank.sha256 === p.bankSha256 && bank.bytes === p.bankBytes) && /^\/(image|texture|spineAsset)\/\d+$/.test(p.jsonPointer),
    `Unlinked embedded bank payload: ${relative}`);
    else assert(captures.some(capture => capture.responseSha256 === expected.sha256
      && capture.responseBytes === expected.bytes), `Captured response bytes differ: ${relative}`);
    files.set(relative, bytes);
  }
  const onDisk = (await walk(ORIGINAL_ROOT)).filter(file => file !== 'manifest.json').sort();
  assert(isDeepStrictEqual(onDisk, [...files.keys()].sort()), 'Unexpected or missing files in native publication.');
  let bitmaps = 0;
  for (const [relative, bytes] of files) if (/\.(png|jpe?g)$/i.test(relative)) { imageInfo(bytes); bitmaps++; }
  for (const kind of ['images', 'textures']) for (const [id, item] of Object.entries(manifest[kind])) {
    const bytes = files.get(local(item.url));
    assert(bytes && hash(bytes) === item.sha256 && bytes.length === item.bytes, `Unverified bitmap ID: ${kind}/${id}`);
    const image = imageInfo(bytes);
    assert(image.width === item.width && image.height === item.height, `Bitmap dimensions differ: ${kind}/${id}`);
    assert(isDeepStrictEqual(manifest.byGroup[item.group]?.[kind]?.[id], item), `Group mapping mismatch: ${kind}/${id}`);
  }
  for (const [group, catalogue] of Object.entries(manifest.byGroup)) for (const kind of ['images', 'textures'])
    for (const [id, item] of Object.entries(catalogue[kind])) {
      const bytes = files.get(local(item.url));
      assert(item.group === group && bytes && hash(bytes) === item.sha256 && bytes.length === item.bytes,
        `Invalid group-specific bitmap mapping: ${group}/${id}`);
      const info = imageInfo(bytes);
      assert(info.width === item.width && info.height === item.height, `Group bitmap dimensions differ: ${group}/${id}`);
    }
  let atlasPageCount = 0;
  let animations = 0;
  const versions = {};
  for (const [id, item] of Object.entries(manifest.spines)) {
    assert(isDeepStrictEqual(manifest.byGroup[item.group]?.spines?.[id], item), `Spine group mapping differs: ${id}`);
    const skeletonBytes = files.get(local(item.json));
    const atlasBytes = files.get(local(item.atlas));
    assert(skeletonBytes && atlasBytes && hash(skeletonBytes) === item.jsonSha256 && hash(atlasBytes) === item.atlasSha256,
      `Unverified native Spine files: ${id}`);
    const skeleton = JSON.parse(skeletonBytes.toString('utf8'));
    const info = spineInfo(skeleton);
    assert(info.version === item.version && isDeepStrictEqual(info.animations, item.animations)
      && isDeepStrictEqual(info.skins, item.skins), `Spine metadata differs from original skeleton: ${id}`);
    const pages = atlasPages(atlasBytes.toString('utf8'));
    assert(isDeepStrictEqual(pages, item.pages.map(page => page.name)), `Atlas page inventory differs: ${id}`);
    for (const page of item.pages) {
      const expectedPath = path.posix.join(path.posix.dirname(local(item.atlas)), page.name);
      assert(local(page.url) === expectedPath && page.path === expectedPath, `Atlas page is not colocated: ${id}/${page.name}`);
      const bytes = files.get(expectedPath);
      assert(bytes && hash(bytes) === page.sha256 && bytes.length === page.bytes, `Missing atlas page: ${id}/${page.name}`);
      imageInfo(bytes); atlasPageCount++;
    }
    animations += info.animations.length;
    versions[info.version] = (versions[info.version] ?? 0) + 1;
  }
  const declarations = [];
  for (const id of ['resources', 'lazyLoadResources', 'lazyLoadWaitResources']) {
    const config = await readJson(path.join(ORIGINAL_ROOT, local(manifest.configs[id].url)));
    declarations.push(...config.sound ?? []);
  }
  assert(declarations.length === 57 && declarations.length === Object.keys(manifest.sounds).length, 'Sound declaration/recording closure differs.');
  for (const declaration of declarations) {
    const sound = manifest.sounds[declaration.id];
    assert(sound && sound.originalName === declaration.url && sound.group === declaration.resourceGroup, `Sound ID mapping differs: ${declaration.id}`);
    const bytes = files.get(local(sound.url));
    assert(bytes && hash(bytes) === sound.sha256 && bytes.length === sound.bytes
      && bytes.toString('ascii', 0, 4) === 'OggS' && bytes.includes(Buffer.from('OpusHead')), `Invalid original Opus recording: ${declaration.id}`);
  }
  for (const [id, descriptor] of Object.entries(manifest.configs)) {
    const bytes = files.get(local(descriptor.url));
    assert(bytes && hash(bytes) === descriptor.sha256, `Invalid original configuration: ${id}`);
    JSON.parse(bytes.toString('utf8'));
  }
  let fontCount = 0;
  for (const [family, entries] of Object.entries(manifest.fonts)) for (const font of entries) {
    const bytes = files.get(local(font.url));
    const magic = bytes?.toString('ascii', 0, 4);
    assert(font.family === family && ui.fontFaces.some(face => face.family === family && Number(face.weight) === font.weight
      && face.urls.some(url => url.url === font.sourceUrl && url.captured)), `Font has no original CSS declaration: ${family}`);
    assert(bytes && hash(bytes) === font.sha256 && bytes.length === font.bytes
      && (magic === 'wOF2' || magic === 'OTTO' || magic === 'true' || bytes.readUInt32BE(0) === 0x00010000), `Invalid original font: ${family}`);
    fontCount++;
  }
  assert(fontCount === manifest.totals.fonts && fontCount === ui.fontFaces.flatMap(face => face.urls).filter(url => url.captured).length,
    'Original CSS font declarations/publication count differs.');
  assert(manifest.images[manifest.logo.id]?.url && manifest.logo.id === 'logo_us', 'Original static logo selection missing.');
  const totals = { files: files.size, bytes: [...files.values()].reduce((n, value) => n + value.length, 0),
    bitmapFiles: bitmaps, spines: Object.keys(manifest.spines).length, atlasPages: atlasPageCount,
    animations, sounds: Object.keys(manifest.sounds).length, fonts: fontCount, spineVersions: versions };
  assert(totals.spines === 25 && totals.atlasPages === 25 && totals.bitmapFiles === 152
    && totals.sounds === 57 && totals.files === manifest.totals.files && totals.bytes === manifest.totals.bytes,
  'Native closure totals differ from audited publication.');
  if (sourceDirectory) {
    const source = await planOriginalMedia(sourceDirectory);
    assert(isDeepStrictEqual(source.manifest, manifest) && isDeepStrictEqual(source.reference, integrity),
      'Published resources do not reproduce from retained original captures.');
    for (const [name, expected] of [['presentation.json', source.presentation], ['help-english.json', source.help], ['ui-resources.json', source.ui]])
      assert(isDeepStrictEqual(await readJson(path.join(REFERENCE_ROOT, name)), expected), `Source-derived report differs: ${name}`);
  }
  return { ...totals, originalCapturesReproduced: Boolean(sourceDirectory),
    scope: 'Original bytes, embedded provenance, bitmap/font headers, CSS font links, Spine pages/metadata and Opus closure only; no claim of runtime or private-math equivalence.' };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  if (args.length && (args.length !== 2 || args[0] !== '--source')) {
    process.stderr.write('Usage: node tools/verify-original-media.mjs [--source <REA-capture-directory>]\n'); process.exitCode = 1;
  } else {
    try { process.stdout.write(`${JSON.stringify(await verifyOriginalMedia({ sourceDirectory: args[1] }), null, 2)}\n`); }
    catch (error) { process.stderr.write(`Original media verification failed: ${error.message}\n`); process.exitCode = 1; }
  }
}
