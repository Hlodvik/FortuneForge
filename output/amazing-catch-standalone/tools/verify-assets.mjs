import { createHash } from 'node:crypto';
import { lstat, readFile, readdir, realpath } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { animationInventory, atlasPageNames, safeRelativeUrl } from './unpack-resources.mjs';

const digest = value => createHash('sha256').update(value).digest('hex');
const fail = message => { throw new Error(message); };
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const mediaExtensions = new Set(['.png', '.jpg', '.jpeg', '.webp', '.avif', '.gif', '.svg', '.ktx', '.ktx2',
  '.woff', '.woff2', '.ttf', '.otf', '.ogg', '.mp3', '.wav', '.m4a', '.mp4', '.webm', '.json', '.atlas']);

function relativeMediaUrl(url) {
  if (typeof url !== 'string' || !url.startsWith('/media/')) fail(`Invalid local media URL: ${String(url)}.`);
  return safeRelativeUrl(url.slice('/media/'.length));
}

/** Verify the published bank independently of its recovered-source inventory. */
export async function verifyAssets(mediaDirectory = fileURLToPath(new URL('../public/media/', import.meta.url))) {
  const root = await realpath(mediaDirectory);
  const rootStat = await lstat(mediaDirectory);
  if (!rootStat.isDirectory() || rootStat.isSymbolicLink()) fail('The media bank must be a real directory.');
  const manifest = JSON.parse(await readFile(path.join(root, 'manifest.json'), 'utf8'));
  if (manifest.formatVersion !== 1 || !object(manifest.files) || Object.keys(manifest.files).length === 0)
    fail('The media manifest needs a nonempty authoritative file table.');
  const bytesByPath = new Map();
  const portablePaths = new Set();
  let totalBytes = 0;
  for (const [declared, descriptor] of Object.entries(manifest.files)) {
    const relative = safeRelativeUrl(declared);
    if (relative !== declared || relative === 'manifest.json') fail('The file table contains a noncanonical resource path.');
    if (portablePaths.has(relative.toLowerCase())) fail(`Case-colliding media path: ${relative}.`);
    portablePaths.add(relative.toLowerCase());
    if (!mediaExtensions.has(path.extname(relative).toLowerCase())) fail(`Non-media or vendor JavaScript file: ${relative}.`);
    if (!object(descriptor) || !Number.isSafeInteger(descriptor.bytes) || descriptor.bytes < 0
        || !/^[a-f0-9]{64}$/.test(descriptor.sha256 ?? '')) fail(`Invalid file integrity metadata: ${relative}.`);
    const file = path.join(root, relative);
    const actual = await realpath(file);
    const containment = path.relative(root, actual);
    if (!containment || containment.startsWith(`..${path.sep}`) || containment === '..' || path.isAbsolute(containment))
      fail(`Media path escapes the bank: ${relative}.`);
    const stat = await lstat(file);
    if (!stat.isFile() || stat.isSymbolicLink()) fail(`Media path is not a regular file: ${relative}.`);
    const bytes = await readFile(file);
    if (bytes.length !== descriptor.bytes || digest(bytes) !== descriptor.sha256)
      fail(`Media digest or length mismatch: ${relative}.`);
    if (path.extname(relative).toLowerCase() === '.svg' && /<script\b|javascript:/i.test(bytes.toString('utf8')))
      fail(`Scripted SVG is not inert game media: ${relative}.`);
    bytesByPath.set(relative, bytes);
    totalBytes += bytes.length;
  }
  const physical = [];
  async function walk(directory, prefix = '') {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isSymbolicLink()) fail(`Symlinks are not allowed in the media bank: ${relative}.`);
      if (entry.isDirectory()) await walk(path.join(directory, entry.name), relative);
      else if (entry.isFile()) physical.push(relative);
      else fail(`Unsupported media filesystem entry: ${relative}.`);
    }
  }
  await walk(root);
  for (const relative of physical) {
    if (relative !== 'manifest.json' && !bytesByPath.has(relative)) fail(`Unmanifested media or vendor code file: ${relative}.`);
  }
  if (physical.length !== bytesByPath.size + 1) fail('The physical media bank and file table disagree.');
  const referenced = new Set();
  function verifyReference(url, expected = undefined) {
    const relative = relativeMediaUrl(url);
    const bytes = bytesByPath.get(relative);
    if (bytes === undefined) fail(`A catalog references missing media: ${relative}.`);
    if (expected && (digest(bytes) !== expected.sha256 || bytes.length !== expected.bytes))
      fail(`Catalog integrity disagrees with the file table: ${relative}.`);
    referenced.add(relative);
    return { relative, bytes };
  }
  const catalogs = [manifest];
  for (const group of Object.values(manifest.byGroup ?? {})) catalogs.push(group);
  for (const catalog of catalogs) {
    for (const kind of ['images', 'textures']) {
      for (const resource of Object.values(catalog[kind] ?? {})) verifyReference(resource.url, resource);
    }
  }
  let pages = 0;
  let animations = 0;
  const spineCatalog = new Map();
  for (const catalog of catalogs) for (const spine of Object.values(catalog.spines ?? {})) {
    const key = `${spine.json}\0${spine.atlas}`;
    const existing = spineCatalog.get(key);
    if (existing && JSON.stringify(existing) !== JSON.stringify(spine))
      fail(`Spine catalog declarations disagree: ${spine.json}.`);
    spineCatalog.set(key, spine);
  }
  for (const spine of spineCatalog.values()) {
    const atlas = verifyReference(spine.atlas);
    const json = verifyReference(spine.json);
    const names = atlasPageNames(atlas.bytes.toString('utf8'));
    if (!Array.isArray(spine.pages) || JSON.stringify(names) !== JSON.stringify(spine.pages.map(page => page.name)))
      fail(`Atlas page declarations disagree with the Spine catalog: ${atlas.relative}.`);
    for (const page of spine.pages) {
      const image = verifyReference(page.url, page);
      const expected = path.posix.join(path.posix.dirname(atlas.relative), safeRelativeUrl(page.name));
      if (image.relative !== expected) fail(`An atlas page does not resolve beside its atlas: ${page.name}.`);
      pages++;
    }
    const skeleton = JSON.parse(json.bytes.toString('utf8'));
    const authored = animationInventory(skeleton);
    if (JSON.stringify(authored) !== JSON.stringify(spine.animations))
      fail(`Spine animation inventory disagrees with its skeleton: ${json.relative}.`);
    animations += authored.length;
  }
  const uniqueAudio = new Set();
  for (const sound of Object.values(manifest.sounds ?? {})) {
    const file = verifyReference(sound.url, sound);
    if (file.bytes.toString('ascii', 0, 4) !== 'OggS') fail(`Sound is not the declared Ogg media: ${file.relative}.`);
    uniqueAudio.add(file.relative);
  }
  if (referenced.size !== bytesByPath.size) fail('The media bank has files with no catalog owner.');
  if (manifest.verification?.allAtlasPagesAvailable !== true) fail('The manifest reports incomplete atlas closure.');
  if (manifest.totals?.files !== bytesByPath.size || manifest.totals?.bytes !== totalBytes)
    fail('Published media totals disagree with verified files.');
  return { mediaFiles: bytesByPath.size, bytes: totalBytes, groups: Object.keys(manifest.byGroup ?? {}).length,
    images: Object.keys(manifest.images ?? {}).length, textures: Object.keys(manifest.textures ?? {}).length,
    spines: spineCatalog.size, atlasPages: pages, animations,
    soundIds: Object.keys(manifest.sounds ?? {}).length, uniqueRecordings: uniqueAudio.size,
    vendorJavaScriptFiles: 0, scope: 'Published file integrity, catalog ownership and native atlas closure; no original runtime fidelity claim.' };
}

const invoked = process.argv[1] ? await realpath(path.resolve(process.argv[1])).catch(() => null) : null;
const own = await realpath(fileURLToPath(import.meta.url));
if (invoked !== null && path.relative(invoked, own) === '') {
  if (process.argv.length > 3) {
    process.stderr.write('Usage: node verify-assets.mjs [media-directory]\n');
    process.exitCode = 1;
  } else {
    try { process.stdout.write(`${JSON.stringify(await verifyAssets(process.argv[2]), null, 2)}\n`); }
    catch (error) { process.stderr.write(`Media verification failed: ${error.message}\n`); process.exitCode = 1; }
  }
}
