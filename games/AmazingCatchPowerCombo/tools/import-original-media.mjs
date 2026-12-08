import { createHash } from 'node:crypto';
import { lstat, mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PACKAGE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const ORIGINAL_ROOT = path.join(PACKAGE, 'client/public/original');
export const REFERENCE_ROOT = path.join(PACKAGE, 'reference');
const BUILD = 'amazingCatchPowerCombo_JFTW_1_2_4_10';
const BASE = `https://contentioa.gcontent.eu/gameassetsgtr/VersionedGames/${BUILD}/mgs/amazingCatchPowerCombo/`;
const CAPTURES = ['original-media-probe-evidence.json', 'original-opus-probe-evidence.json',
  'original-media-acquisition-evidence.json'];
const OPTIONAL_FONT_CAPTURES = ['original-fonts-local-evidence.json', 'original-fonts-roboto-evidence.json'];
const OPTIONAL_CONFIG_CAPTURES = ['original-runtime-settings-evidence.json'];
export const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const json = bytes => JSON.parse(bytes.toString('utf8'));
const assert = (condition, message) => { if (!condition) throw new Error(message); };
const encoded = relative => `/original/${relative.split('/').map(encodeURIComponent).join('/')}`;
const forbidden = /\.(?:[cm]?js|html?|exe|dll|ps1|cmd|bat|wasm)$/i;
const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);

export function safePath(value) {
  assert(typeof value === 'string' && value && !value.includes('\\') && !/^[a-z]+:|^\//i.test(value), 'Unsafe resource path.');
  const segments = value.split('/').map(segment => decodeURIComponent(segment));
  assert(segments.every(segment => segment && segment !== '.' && segment !== '..'
    && !/[<>:"/\\|?*\x00-\x1f]/.test(segment) && !/[. ]$/.test(segment)
    && !/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(segment)), `Unsafe resource path: ${value}`);
  const result = segments.join('/');
  assert(!forbidden.test(result), `Executable content cannot be published: ${value}`);
  return result;
}

export function imageInfo(bytes) {
  if (bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) {
    assert(bytes.length >= 24 && bytes.toString('ascii', 12, 16) === 'IHDR', 'Invalid PNG header.');
    return { format: 'png', width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
  }
  if (bytes[0] === 255 && bytes[1] === 216) {
    let offset = 2;
    while (offset < bytes.length - 8) {
      if (bytes[offset++] !== 255) continue;
      while (bytes[offset] === 255) offset++;
      const marker = bytes[offset++];
      if ([216, 217].includes(marker) || marker >= 208 && marker <= 215) continue;
      const length = bytes.readUInt16BE(offset);
      assert(length >= 2 && offset + length <= bytes.length, 'Invalid JPEG marker.');
      if ([192, 193, 194, 195, 197, 198, 199, 201, 202, 203, 205, 206, 207].includes(marker))
        return { format: 'jpeg', width: bytes.readUInt16BE(offset + 5), height: bytes.readUInt16BE(offset + 3) };
      offset += length;
    }
  }
  throw new Error('Expected a native PNG or JPEG image.');
}

export function atlasPages(text) {
  const pages = [];
  let start = true;
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) { start = true; continue; }
    if (start) {
      assert(line === line.trim() && !line.includes(':'), 'Invalid atlas page declaration.');
      pages.push(safePath(line)); start = false;
    }
  }
  assert(pages.length && new Set(pages).size === pages.length, 'Missing or duplicate atlas page.');
  return pages;
}

export function spineInfo(skeleton) {
  const animations = Object.entries(skeleton.animations ?? {}).map(([name, clip]) => {
    let end = 0;
    const pending = [clip];
    while (pending.length) {
      const item = pending.pop();
      if (!item || typeof item !== 'object') continue;
      if (Object.hasOwn(item, 'time')) {
        assert(Number.isFinite(item.time) && item.time >= 0, 'Invalid authored animation time.');
        end = Math.max(end, item.time);
      }
      pending.push(...Object.values(item).filter(value => value && typeof value === 'object'));
    }
    return { name, duration: end, authoredTimelineEndSeconds: end };
  });
  return { version: skeleton.skeleton?.spine ?? null, animations,
    skins: Array.isArray(skeleton.skins) ? skeleton.skins.map(skin => skin.name) : Object.keys(skeleton.skins ?? {}),
    bounds: { x: skeleton.skeleton?.x ?? 0, y: skeleton.skeleton?.y ?? 0,
      width: skeleton.skeleton?.width ?? null, height: skeleton.skeleton?.height ?? null } };
}

function capturedBody(body) {
  assert(body.encoding === 'base64' && body.redacted === false && typeof body.content === 'string', 'Unsupported captured body.');
  const bytes = Buffer.from(body.content, 'base64');
  assert(bytes.toString('base64') === body.content && bytes.length === body.bytes && hash(bytes) === body.sha256,
    'Captured response failed canonical base64, length or SHA-256 validation.');
  return bytes;
}

async function inputResources(sourceDirectory) {
  const resources = new Map();
  const fontResources = new Map();
  const sources = [];
  function add(url, bytes, provenance) {
    if (!url.startsWith(BASE)) {
      const parsed = new URL(url);
      if (parsed.origin === 'https://fonts.gstatic.com' && /^\/s\/roboto\/v15\/[^/]+\.woff2$/.test(parsed.pathname)) {
        const prior = fontResources.get(url);
        assert(!prior || hash(prior.bytes) === hash(bytes), 'Conflicting captured Roboto font.');
        if (prior) prior.provenance.push(provenance);
        else fontResources.set(url, { bytes, provenance: [provenance] });
      }
      return;
    }
    const relative = safePath(new URL(url).pathname.slice(new URL(BASE).pathname.length));
    const prior = resources.get(relative);
    assert(!prior || hash(prior.bytes) === hash(bytes), `Conflicting captured resource: ${relative}`);
    if (prior) prior.provenance.push(provenance);
    else resources.set(relative, { bytes, provenance: [provenance] });
  }
  for (const capture of [...CAPTURES, ...OPTIONAL_FONT_CAPTURES, ...OPTIONAL_CONFIG_CAPTURES]) {
    let bytes;
    try { bytes = await readFile(path.join(sourceDirectory, capture)); }
    catch (error) { if (error.code === 'ENOENT' && [...OPTIONAL_FONT_CAPTURES, ...OPTIONAL_CONFIG_CAPTURES].includes(capture)) continue; throw error; }
    sources.push({ capture, sha256: hash(bytes) });
    const evidence = json(bytes);
    for (const record of evidence.records ?? []) {
      if (record.operation !== 'capture_browser_scenario') continue;
      const events = record.normalized_result?.events?.items ?? [];
      const responses = new Map(events.filter(event => event.kind === 'response').map(event => [event.transaction_id, event]));
      for (const event of events) {
        if (event.kind !== 'network-content' || event.phase !== 'response' || event.body?.state !== 'captured') continue;
        const body = capturedBody(event.body);
        const response = responses.get(event.transaction_id);
        if (response?.status !== 200) continue;
        const url = typeof response.url === 'string' ? response.url : response.url?.url;
        if (typeof url !== 'string') continue;
        add(url, body, { capture, evidenceId: record.evidence_id, transactionId: event.transaction_id,
          url, responseSha256: event.body.sha256, responseBytes: event.body.bytes });
      }
    }
  }
  const retainedDirectory = path.join(sourceDirectory, 'power-combo-retained-original-resources');
  const retainedBytes = await readFile(path.join(retainedDirectory, 'manifest.json'));
  sources.push({ capture: 'power-combo-retained-original-resources/manifest.json', sha256: hash(retainedBytes) });
  for (const resource of json(retainedBytes).resources ?? []) {
    if (!resource.file || resource.status !== 200 || resource.body?.state !== 'captured'
        || !resource.url?.startsWith(BASE) || /\.(?:js|html?)(?:\?|$)/i.test(resource.url)) continue;
    const relative = safePath(resource.file);
    const bytes = await readFile(path.join(retainedDirectory, relative));
    assert(hash(bytes) === resource.body.sha256 && bytes.length === resource.body.bytes, `Retained resource hash mismatch: ${relative}`);
    add(resource.url, bytes, { capture: 'power-combo-retained-original-resources/manifest.json',
      evidenceId: resource.evidenceId, transactionId: resource.transactionId, url: resource.url,
      responseSha256: resource.body.sha256, responseBytes: resource.body.bytes });
  }
  return { resources, fontResources, sources };
}

export async function planOriginalMedia(sourceDirectory) {
  const { resources, fontResources, sources } = await inputResources(path.resolve(sourceDirectory));
  const source = relative => {
    const resource = resources.get(relative);
    assert(resource, `Required captured resource missing: ${relative}`);
    return resource;
  };
  const definitions = ['config/resources.json', 'config/lazyLoadResources.json', 'config/lazyLoadWaitResources.json']
    .map(relative => ({ relative, value: json(source(relative).bytes) }));
  const files = new Map();
  const names = new Map();
  const manifest = { formatVersion: 1, game: 'Amazing Catch Power Combo', originalBuild: BUILD,
    images: {}, textures: {}, spines: {}, sounds: {}, fonts: {}, configs: {}, byGroup: {}, groups: [], idVariants: {},
    logo: { kind: 'image', id: 'logo_us', reason: 'Original static logo; external logo Spine JSON/atlas waived by user.' },
    verification: { originalMediaOnly: true, allAtlasPagesAvailable: true,
      flatIdSelection: 'Original base bank followed by declared lazy groups; explicit highQualitySymbolsResources overrides are retained byGroup.',
      animationDurations: 'Authored maximum keyframe times in seconds, not observed playback.',
      missingWaived: ['images/game/high/mainGame/logo_us/logo_us.json', 'images/game/high/mainGame/logo_us/logo_us.atlas'] } };
  const add = (relative, bytes, provenance) => {
    relative = safePath(relative);
    const oldName = names.get(relative.toLowerCase());
    assert(!oldName || oldName === relative, `Case-colliding publication paths: ${relative}`);
    names.set(relative.toLowerCase(), relative);
    const prior = files.get(relative);
    assert(!prior || prior.sha256 === hash(bytes), `Conflicting published file: ${relative}`);
    const descriptor = { path: relative, url: encoded(relative), bytes: bytes.length, sha256: hash(bytes), provenance };
    if (!prior) files.set(relative, { ...descriptor, data: bytes });
    return descriptor;
  };
  const catalogue = (kind, id, group, value) => {
    assert(typeof id === 'string' && id && typeof group === 'string' && /^[a-z\d_.-]+$/i.test(group), 'Invalid native resource ID/group.');
    manifest.byGroup[group] ??= { images: {}, textures: {}, spines: {} };
    if (!manifest.groups.includes(group)) manifest.groups.push(group);
    const same = manifest.byGroup[group][kind][id];
    assert(!same, `Duplicate native ID in ${group}/${kind}: ${id}`);
    const prior = manifest[kind][id];
    if (prior && prior.sha256 !== value.sha256) assert(group === 'highQualitySymbolsResources', `Unexpected resource ID collision: ${kind}/${id}`);
    manifest.byGroup[group][kind][id] = value;
    manifest[kind][id] = value;
    (manifest.idVariants[`${kind}/${id}`] ??= []).push(group);
  };
  for (const { relative, value } of definitions) for (const declaration of value.base64 ?? []) {
    const bankPath = `images/game/high/${safePath(declaration.url)}`;
    const bank = source(bankPath);
    const bundle = json(bank.bytes);
    for (const [kind, entries] of Object.entries(bundle)) {
      assert(['image', 'texture', 'spineAsset'].includes(kind) && Array.isArray(entries), `Unsupported resource bank section: ${kind}`);
      for (const [index, entry] of entries.entries()) {
        assert(entry.resourceGroup === declaration.resourceGroup, `Resource group mismatch in ${bankPath}`);
        const prefix = `groups/${entry.resourceGroup}/${safePath(entry.url)}`;
        const provenance = { kind: 'embedded-payload', bankPath, bankSha256: hash(bank.bytes),
          bankBytes: bank.bytes.length, jsonPointer: `/${kind}/${index}`, capture: bank.provenance,
          declaration: { path: relative, sha256: hash(source(relative).bytes), id: declaration.id } };
        if (kind === 'spineAsset') {
          assert(typeof entry.spineSkeleton === 'string' || isObject(entry.spineSkeleton), 'Invalid native Spine skeleton.');
          const skeletonText = typeof entry.spineSkeleton === 'string' ? entry.spineSkeleton : JSON.stringify(entry.spineSkeleton);
          const atlas = Array.isArray(entry.spineAtlas) ? entry.spineAtlas.join('\n') : entry.spineAtlas;
          assert(typeof atlas === 'string', 'Invalid native Spine atlas.');
          const skeleton = json(Buffer.from(skeletonText));
          const skeletonFile = add(`${prefix}.json`, Buffer.from(skeletonText), { ...provenance,
            transformation: typeof entry.spineSkeleton === 'string' ? 'spineSkeleton-string-UTF8' : 'JSON.stringify-spineSkeleton-object' });
          const atlasFile = add(`${prefix}.atlas`, Buffer.from(atlas), { ...provenance,
            transformation: Array.isArray(entry.spineAtlas) ? 'spineAtlas-lines-joined-LF' : 'spineAtlas-string-UTF8' });
          catalogue('spines', entry.id, entry.resourceGroup, { group: entry.resourceGroup,
            json: skeletonFile.url, atlas: atlasFile.url, sha256: skeletonFile.sha256,
            jsonSha256: skeletonFile.sha256, atlasSha256: atlasFile.sha256,
            pages: atlasPages(atlas).map(name => ({ name, path: path.posix.join(path.posix.dirname(prefix), name) })),
            ...spineInfo(skeleton) });
        } else {
          assert(/^data:image\/(?:png|jpe?g);base64,$/.test(entry.base64Header), 'Unsupported original bitmap media type.');
          const bytes = Buffer.from(entry.base64Data, 'base64');
          assert(bytes.toString('base64') === entry.base64Data, 'Invalid bitmap base64.');
          const file = add(prefix, bytes, { ...provenance, transformation: 'decode-base64Data' });
          const image = imageInfo(bytes);
          catalogue(kind === 'image' ? 'images' : 'textures', entry.id, entry.resourceGroup,
            { group: entry.resourceGroup, url: file.url, sha256: file.sha256, bytes: bytes.length,
              width: image.width, height: image.height, image,
              premultiplyAlpha: entry.premultiplyAlpha, flipY: entry.flipY });
        }
      }
    }
  }
  for (const { relative, value } of definitions) for (const kind of ['image', 'texture']) for (const entry of value[kind] ?? []) {
    const capturedPath = `images/game/high/${safePath(entry.url)}`;
    const original = source(capturedPath);
    const file = add(`groups/${entry.resourceGroup}/${safePath(entry.url)}`, original.bytes,
      { kind: 'captured-response', capture: original.provenance, declaration: { path: relative, id: entry.id } });
    const image = imageInfo(original.bytes);
    catalogue(kind === 'image' ? 'images' : 'textures', entry.id, entry.resourceGroup,
      { group: entry.resourceGroup, url: file.url, sha256: file.sha256, bytes: file.bytes,
        width: image.width, height: image.height, image, premultiplyAlpha: entry.premultiplyAlpha, flipY: entry.flipY });
  }
  for (const { value } of definitions) for (const entry of value.sound ?? []) {
    assert(!manifest.sounds[entry.id], `Duplicate sound ID: ${entry.id}`);
    const capturedPath = `sounds/opus_high/${safePath(entry.url)}.opus`;
    const original = source(capturedPath);
    assert(original.bytes.toString('ascii', 0, 4) === 'OggS' && original.bytes.includes(Buffer.from('OpusHead')), 'Expected original Ogg Opus recording.');
    const file = add(capturedPath, original.bytes, { kind: 'captured-response', capture: original.provenance,
      declaration: { path: 'config/lazyLoadResources.json', id: entry.id } });
    manifest.sounds[entry.id] = { url: file.url, sha256: file.sha256, bytes: file.bytes,
      group: entry.resourceGroup, mediaType: 'audio/ogg; codecs=opus', originalName: entry.url };
  }
  const configPaths = { gameSettings: 'setting/gameSettings.json', soundSettings: 'setting/soundSettings.json',
    imageDimensions: 'setting/imageDimensions.json', helpEnglish: 'language/en.json',
    resources: 'config/resources.json', lazyLoadResources: 'config/lazyLoadResources.json',
    lazyLoadWaitResources: 'config/lazyLoadWaitResources.json', gameSupport: 'gameSupport.json' };
  for (const [id, capturedPath] of Object.entries(configPaths)) {
    const original = source(capturedPath); json(original.bytes);
    manifest.configs[id] = add(`config/${path.posix.basename(capturedPath)}`, original.bytes,
      { kind: 'captured-response', capture: original.provenance });
  }
  if (resources.has('gamesettings.json')) {
    const original = source('gamesettings.json'); json(original.bytes);
    manifest.configs.runtimeSettings = add('runtime/gamesettings.json', original.bytes,
      { kind: 'captured-response', capture: original.provenance,
        declaration: { path: 'gameSupport.json', jsonPointer: '/resourcesSize/gamesettings.json' } });
  }
  for (const spine of Object.values(manifest.spines)) for (const page of spine.pages) {
    const file = files.get(page.path);
    assert(file && imageInfo(file.data), `Unclosed native Spine atlas page: ${page.path}`);
    Object.assign(page, { url: file.url, bytes: file.bytes, sha256: file.sha256 });
  }
  const css = source('css/ui.css');
  const cssText = css.bytes.toString('utf8');
  const fontFaces = [...cssText.matchAll(/@font-face\s*\{[^}]+\}/g)].map(([block]) => ({
    family: block.match(/font-family:\s*['"]?([^;'"\n]+)/)?.[1]?.trim() ?? null,
    weight: block.match(/font-weight:\s*([^;]+)/)?.[1]?.trim() ?? null,
    style: block.match(/font-style:\s*([^;]+)/)?.[1]?.trim() ?? null,
    unicodeRange: block.match(/unicode-range:\s*([^;]+)/)?.[1]?.trim().replace(/\s+/g, ' ') ?? null,
    urls: [...block.matchAll(/url\(([^)]+)\)/g)].map(([, url]) => {
      const absolute = new URL(url.trim().replace(/^['"]|['"]$/g, ''), `${BASE}css/ui.css`).href;
      const captured = absolute.startsWith(BASE) ? resources.get(absolute.slice(BASE.length)) : fontResources.get(absolute);
      return { url: absolute, captured: Boolean(captured) };
    }), originalDeclaration: block,
  }));
  for (const face of fontFaces) for (const declaration of face.urls) {
    if (!declaration.captured) continue;
    const original = declaration.url.startsWith(BASE) ? resources.get(declaration.url.slice(BASE.length)) : fontResources.get(declaration.url);
    const magic = original.bytes.toString('ascii', 0, 4);
    assert(magic === 'wOF2' || magic === 'OTTO' || magic === 'true' || original.bytes.readUInt32BE(0) === 0x00010000,
      `Invalid original font header: ${declaration.url}`);
    const relative = declaration.url.startsWith(BASE) ? declaration.url.slice(BASE.length)
      : `fonts/Roboto/${path.posix.basename(new URL(declaration.url).pathname)}`;
    const file = add(relative, original.bytes, { kind: 'captured-response', capture: original.provenance,
      declaration: { path: 'css/ui.css', sha256: hash(css.bytes), url: declaration.url, family: face.family,
        weight: face.weight, unicodeRange: face.unicodeRange } });
    (manifest.fonts[face.family] ??= []).push({ family: face.family, weight: Number(face.weight), style: face.style,
      unicodeRange: face.unicodeRange, url: file.url, sourceUrl: declaration.url,
      sha256: file.sha256, bytes: file.bytes });
  }
  manifest.totals = { images: Object.keys(manifest.images).length, textures: Object.keys(manifest.textures).length,
    spines: Object.keys(manifest.spines).length, sounds: Object.keys(manifest.sounds).length,
    fonts: Object.values(manifest.fonts).reduce((count, entries) => count + entries.length, 0),
    files: files.size, bytes: [...files.values()].reduce((total, file) => total + file.bytes, 0) };
  assert(manifest.totals.spines === 25 && manifest.totals.sounds === 57, 'Native media closure count differs from audited 25 Spines / 57 recordings.');
  manifest.files = Object.fromEntries([...files].map(([key, { data, ...value }]) => [key, value]));
  const language = json(source(configPaths.helpEnglish).bytes);
  const settings = json(source(configPaths.gameSettings).bytes);
  const reference = { formatVersion: 1, originalBuild: BUILD, sources,
    scope: 'Captured public native media/configuration. Integrity and authored timeline lengths do not establish playable reference behavior or private backend math.',
    responseBytesLimitation: 'Retained Playwright Response.body() bytes are verified; they are not asserted to be original network wire bytes.',
    waived: manifest.verification.missingWaived, totals: manifest.totals,
    files: manifest.files,
    banks: [...resources].filter(([key]) => key.startsWith('images/game/high/') && key.endsWith('_base64.json'))
      .map(([name, value]) => ({ path: name, sha256: hash(value.bytes), bytes: value.bytes.length, capture: value.provenance })),
  };
  const presentation = { formatVersion: 1, originalBuild: BUILD,
    source: { path: 'setting/gameSettings.json', sha256: hash(source(configPaths.gameSettings).bytes) },
    gameEssentials: settings.gameEssentials, reelSetConfig: settings.reelSetConfig,
    runtimeSettings: resources.has('gamesettings.json') ? json(source('gamesettings.json').bytes) : null,
    bigWinSettings: settings.bigWinSettings, standardWinLevels: settings.standardWinLevels,
    spineInventory: Object.fromEntries(Object.entries(manifest.spines).map(([id, spine]) => [id,
      { group: spine.group, version: spine.version, animations: spine.animations, skins: spine.skins, bounds: spine.bounds }])),
    bitmapInventory: Object.fromEntries(['images', 'textures'].flatMap(kind => Object.entries(manifest[kind])
      .map(([id, value]) => [`${kind}/${id}`, { group: value.group, width: value.width, height: value.height }]))),
  };
  const help = { formatVersion: 1, originalBuild: BUILD,
    source: { path: 'language/en.json', sha256: hash(source(configPaths.helpEnglish).bytes) },
    gameName: language.gameName,
    entries: Object.fromEntries(Object.entries(language).filter(([key]) => /^(general|wild|moneySymbol|collectSymbol|token|treasure|freespins|ways|freeSpinsIntro)/.test(key))),
    paytableMedia: manifest.byGroup.paytableResources ?? null };
  const ui = { formatVersion: 1, originalBuild: BUILD,
    source: { path: 'css/ui.css', sha256: hash(css.bytes), bytes: css.bytes.length, capture: css.provenance },
    fontFaces,
    fontCaptureStatus: `${manifest.totals.fonts} of ${fontFaces.flatMap(face => face.urls).length} exact CSS-declared original font files captured and published. No replacement font media was generated.`,
    originalRules: cssText.replace(/@font-face\s*\{[^}]+\}/g, '').trim(),
    nativeIconIds: Object.keys(manifest.textures).filter(id => /^ui(?:Button|Menu|FreeGames)/.test(id)),
    numericPaytableStatus: { availableInCapturedConfiguration: false,
      reason: 'The original client receives regular-symbol paytable combinations from the server response. Media images contain symbol/feature illustrations; the retained failed startup reply contains no numeric combinations.',
      source: { gameScriptSha256: 'ba5a8247969d470f984ee9351914b3eae048adff96d75f2945dd08e970cf93ab',
        utf16Offset: 1284418, field: 'gameResponse.combinations / unscaledAmount' } } };
  return { manifest, files, reference, presentation, help, ui };
}

async function writeIdenticalOrNew(file, bytes, { generated = false } = {}) {
  try {
    const stat = await lstat(file);
    assert(stat.isFile() && !stat.isSymbolicLink(), `Publication target is not a regular file: ${file}`);
    if (!(await readFile(file)).equals(bytes)) {
      assert(generated, `Refusing to overwrite different existing original bytes: ${file}`);
      const next = `${file}.next-${process.pid}`;
      await writeFile(next, bytes, { flag: 'wx' });
      await rename(next, file);
    }
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, bytes, { flag: 'wx' });
  }
}

export async function importOriginalMedia(sourceDirectory) {
  const planned = await planOriginalMedia(sourceDirectory);
  for (const [relative, file] of planned.files) await writeIdenticalOrNew(path.join(ORIGINAL_ROOT, relative), file.data);
  await writeIdenticalOrNew(path.join(ORIGINAL_ROOT, 'manifest.json'), Buffer.from(`${JSON.stringify(planned.manifest, null, 2)}\n`), { generated: true });
  for (const [name, value] of [['source-integrity.json', planned.reference], ['presentation.json', planned.presentation],
    ['help-english.json', planned.help], ['ui-resources.json', planned.ui]])
    await writeIdenticalOrNew(path.join(REFERENCE_ROOT, name), Buffer.from(`${JSON.stringify(value, null, 2)}\n`), { generated: true });
  return planned.manifest.totals;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.length !== 3) {
    process.stderr.write('Usage: node tools/import-original-media.mjs <REA-capture-directory>\n'); process.exitCode = 1;
  } else {
    try { process.stdout.write(`${JSON.stringify(await importOriginalMedia(process.argv[2]), null, 2)}\n`); }
    catch (error) { process.stderr.write(`Original media import failed: ${error.message}\n`); process.exitCode = 1; }
  }
}
