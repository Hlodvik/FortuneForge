import { createHash } from 'node:crypto';
import { lstat, mkdir, readFile, realpath, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { prepareCapture } from './extract-capture.mjs';

const digest = value => createHash('sha256').update(value).digest('hex');
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const fail = message => { throw new Error(message); };
const forbiddenMedia = /(?:javascript|ecmascript|html)/i;
const reserved = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i;

/** Preserve relative URLs while rejecting paths unsafe on Windows or POSIX. */
export function safeRelativeUrl(value) {
  if (typeof value !== 'string' || !value || value.includes('\\')
      || value.startsWith('/') || /^[a-z][a-z0-9+.-]*:/i.test(value)
      || value.includes('?') || value.includes('#')) fail(`Unsafe declared resource URL: ${String(value)}.`);
  return value.split('/').map(segment => {
    let decoded;
    try { decoded = decodeURIComponent(segment); } catch { fail('Malformed resource URL encoding.'); }
    if (!decoded || decoded === '.' || decoded === '..' || /[<>:"/\\|?*\x00-\x1f]/.test(decoded)
        || /[. ]$/.test(decoded) || reserved.test(decoded)) fail(`Unsafe resource path segment: ${segment}.`);
    return decoded;
  }).join('/');
}

function safeGroup(value) {
  if (typeof value !== 'string' || !/^[a-z0-9][a-z0-9_.-]*$/i.test(value)
      || value === '.' || value === '..' || reserved.test(value) || /[. ]$/.test(value))
    fail('Each resource must declare a safe resourceGroup.');
  return value;
}

function resourceBundle(value) {
  return object(value) && Object.entries(value).some(([kind, entries]) => Array.isArray(entries)
    && (['image', 'texture', 'spineAsset'].includes(kind)
      || entries.some(entry => object(entry) && ('base64Data' in entry || 'spineSkeleton' in entry))));
}

function decodeResource(entry) {
  if (typeof entry.base64Data !== 'string' || typeof entry.base64Header !== 'string')
    fail('Base64 resources require base64Data and base64Header strings.');
  const header = entry.base64Header.match(/^data:([^;,]+);base64,$/i);
  if (!header || forbiddenMedia.test(header[1])) fail('Unsupported or executable base64 resource media type.');
  const bytes = Buffer.from(entry.base64Data, 'base64');
  if (bytes.toString('base64') !== entry.base64Data) fail('Resource base64 is not canonical.');
  return { bytes, mediaType: header[1].toLowerCase() };
}

function imageHeader(bytes, mediaType) {
  if (!mediaType.startsWith('image/')) return null;
  if (mediaType === 'image/png') {
    if (bytes.length < 24 || !bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
        || bytes.toString('ascii', 12, 16) !== 'IHDR') fail('PNG resource has an invalid image header.');
    return { format: 'png', width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20), headerVerified: true };
  }
  if (mediaType === 'image/jpeg' && (bytes[0] !== 255 || bytes[1] !== 216)) fail('Invalid JPEG resource header.');
  if (mediaType === 'image/webp' && (bytes.toString('ascii', 0, 4) !== 'RIFF'
      || bytes.toString('ascii', 8, 12) !== 'WEBP')) fail('Invalid WebP resource header.');
  return { format: mediaType.slice(6), width: null, height: null,
    headerVerified: ['image/jpeg', 'image/webp'].includes(mediaType) };
}

/** Spine durations are authored final keyframe times, not measured playback. */
export function animationInventory(skeleton) {
  if (!object(skeleton) || !object(skeleton.animations ?? {})) fail('Invalid inline Spine skeleton.');
  return Object.entries(skeleton.animations ?? {}).map(([name, animation]) => {
    let end = 0;
    let timedKeyframes = 0;
    const pending = [animation];
    while (pending.length) {
      const value = pending.pop();
      if (!object(value) && !Array.isArray(value)) continue;
      if (object(value) && Object.hasOwn(value, 'time')) {
        if (!Number.isFinite(value.time) || value.time < 0) fail(`Invalid keyframe time in animation ${name}.`);
        timedKeyframes++;
        end = Math.max(end, value.time);
      }
      for (const child of Object.values(value)) if (object(child) || Array.isArray(child)) pending.push(child);
    }
    return { name, authoredTimelineEndSeconds: end, timedKeyframes };
  });
}

/** A blank line starts an atlas page; region names follow within that page. */
export function atlasPageNames(atlas) {
  const pages = [];
  let pageStart = true;
  for (const line of atlas.split(/\r?\n/)) {
    if (!line.trim()) { pageStart = true; continue; }
    if (pageStart) {
      if (line !== line.trim() || line.includes(':')) fail('Malformed Spine atlas page declaration.');
      const page = safeRelativeUrl(line);
      if (pages.includes(page)) fail(`Duplicate atlas page: ${page}.`);
      pages.push(page);
      pageStart = false;
    }
  }
  if (pages.length === 0) fail('Spine atlas declares no image pages.');
  return pages;
}

/** Pure planning: validates conflicts, paths, image headers and atlas references. */
export function planResources(inputs) {
  const files = new Map();
  const byPath = new Map();
  const assets = new Map();
  const imageFiles = new Set();
  const ignored = [];
  const sources = [];
  function addFile(relative, bytes) {
    const portable = relative.toLowerCase();
    const existing = byPath.get(portable);
    if (existing) {
      if (!files.get(existing).equals(bytes)) fail(`Conflicting resource contents for ${relative}.`);
      return existing;
    }
    byPath.set(portable, relative);
    files.set(relative, bytes);
    return relative;
  }
  for (const input of inputs) {
    if (!object(input) || !resourceBundle(input.bundle)) fail('An input is not a supported resource JSON bundle.');
    sources.push(input.source ?? null);
    for (const [kind, entries] of Object.entries(input.bundle)) {
      if (!Array.isArray(entries)) continue;
      for (const entry of entries) {
        if (!object(entry)) fail(`Invalid ${kind} resource entry.`);
        if (!('base64Data' in entry) && !('spineAtlas' in entry) && !('spineSkeleton' in entry)) {
          ignored.push({ kind, id: entry.id ?? null, reason: 'No supported embedded media payload.' });
          continue;
        }
        if (typeof entry.id !== 'string' || !entry.id) fail('Embedded resources require an id.');
        const group = safeGroup(entry.resourceGroup);
        const declared = safeRelativeUrl(entry.url);
        if (/\.(?:[cm]?js|html?|exe|dll|ps1|cmd|bat)$/i.test(declared)) fail('Executable resource filenames are not media assets.');
        const prefix = `groups/${group}/${declared}`;
        const key = `${group}\0${kind}\0${entry.id}`;
        const item = { group, kind, id: entry.id, url: entry.url, files: [], sources: [input.source ?? null],
          presentation: { premultiplyAlpha: entry.premultiplyAlpha ?? null, flipY: entry.flipY ?? null } };
        if ('base64Data' in entry) {
          const decoded = decodeResource(entry);
          const relative = addFile(prefix, decoded.bytes);
          const image = imageHeader(decoded.bytes, decoded.mediaType);
          if (image) imageFiles.add(relative.toLowerCase());
          item.files.push({ role: 'media', path: relative, bytes: decoded.bytes.length,
            sha256: digest(decoded.bytes), mediaType: decoded.mediaType, representation: 'decoded-base64Data', image });
        }
        if ('spineAtlas' in entry || 'spineSkeleton' in entry) {
          let atlas;
          if (Array.isArray(entry.spineAtlas) && entry.spineAtlas.every(line => typeof line === 'string'))
            atlas = entry.spineAtlas.join('\n');
          else if (typeof entry.spineAtlas === 'string') atlas = entry.spineAtlas;
          else fail('Inline Spine assets require string or string-array spineAtlas.');
          const skeletonText = typeof entry.spineSkeleton === 'string'
            ? entry.spineSkeleton : JSON.stringify(entry.spineSkeleton);
          let skeleton;
          try { skeleton = JSON.parse(skeletonText); } catch { fail('Inline Spine skeleton is not JSON.'); }
          item.spine = {
            version: skeleton.skeleton?.spine ?? null, animations: animationInventory(skeleton),
            pages: atlasPageNames(atlas).map(page => ({ name: page,
              expectedPath: `groups/${group}/${path.posix.join(path.posix.dirname(declared), page)}` })),
          };
          for (const [suffix, role, text] of [['.atlas', 'atlas', atlas], ['.json', 'skeleton', skeletonText]]) {
            const bytes = Buffer.from(text, 'utf8');
            const relative = addFile(`${prefix}${suffix}`, bytes);
            item.files.push({ role, path: relative, bytes: bytes.length, sha256: digest(bytes),
              mediaType: role === 'atlas' ? 'text/plain' : 'application/json',
              representation: role === 'atlas' && Array.isArray(entry.spineAtlas)
                ? 'inline-lines-joined-with-LF' : 'inline-UTF8' });
          }
        }
        const existing = assets.get(key);
        if (existing) {
          const identity = value => JSON.stringify({ url: value.url, files: value.files, spine: value.spine,
            presentation: value.presentation });
          if (identity(existing) !== identity(item)) fail(`Conflicting resource declarations for ${group}/${kind}/${entry.id}.`);
          existing.sources.push(input.source ?? null);
        } else assets.set(key, item);
      }
    }
  }
  const missingAtlasPages = [];
  let atlasPages = 0;
  for (const item of assets.values()) {
    for (const page of item.spine?.pages ?? []) {
      atlasPages++;
      const relative = byPath.get(page.expectedPath.toLowerCase());
      page.available = relative !== undefined && imageFiles.has(relative.toLowerCase());
      page.path = page.available ? relative : null;
      if (page.available) {
        page.sha256 = digest(files.get(relative));
        page.bytes = files.get(relative).length;
      } else missingAtlasPages.push({ group: item.group, id: item.id, page: page.name, expectedPath: page.expectedPath });
    }
  }
  const groups = Object.create(null);
  for (const item of assets.values()) {
    groups[item.group] ??= { resources: 0, kinds: Object.create(null), animations: 0 };
    groups[item.group].resources++;
    groups[item.group].kinds[item.kind] = (groups[item.group].kinds[item.kind] ?? 0) + 1;
    groups[item.group].animations += item.spine?.animations.length ?? 0;
  }
  return { files, manifest: {
    formatVersion: 1, purpose: 'Native media recovered from local REA resources for analysis; no vendor JavaScript is exported.',
    sources, groups, assets: [...assets.values()], ignored, missingAtlasPages,
    verification: {
      allAtlasPagesAvailable: missingAtlasPages.length === 0,
      imageVerification: 'PNG, JPEG and WebP headers checked; retained media are not fully decoded by this tool.',
      animationLengths: 'Authored maximum keyframe times in seconds; not measured playback durations.',
    },
    totals: { bundles: inputs.length, groups: Object.keys(groups).length, resources: assets.size,
      files: files.size, bytes: [...files.values()].reduce((sum, bytes) => sum + bytes.length, 0),
      atlasPages, missingAtlasPages: missingAtlasPages.length,
      spineAssets: [...assets.values()].filter(item => item.spine).length,
      animations: [...assets.values()].reduce((sum, item) => sum + (item.spine?.animations.length ?? 0), 0) },
  } };
}

async function readLocalFile(file) {
  const stat = await lstat(file);
  if (!stat.isFile() || stat.isSymbolicLink()) fail('Input paths must select regular files.');
  return readFile(file);
}

/** Read raw resource bundles, extractor manifests, or complete REA Evidence bundles. */
export async function loadResourceInputs(inputPaths) {
  const inputs = [];
  const inputFiles = [];
  function retainedBundles(retained, inputPath) {
    const resolve = declared => {
      const safe = safeRelativeUrl(declared);
      const matches = retained.filter(({ resource }) => {
        if (resource.status !== 200 || !resource.url?.startsWith('http')) return false;
        return decodeURIComponent(new URL(resource.url).pathname).endsWith(`/${safe}`);
      });
      if (!matches.length) return null;
      if (new Set(matches.map(({ bytes }) => digest(bytes))).size > 1)
        fail(`Ambiguous retained external media: ${declared}.`);
      return matches[0];
    };
    for (const { resource, bytes } of retained) {
      let bundle;
      try { bundle = JSON.parse(bytes.toString('utf8')); } catch { continue; }
      if (!resourceBundle(bundle)) continue;
      for (const kind of ['image', 'texture', 'spineAsset']) {
        for (const entry of bundle[kind] ?? []) {
          if ('base64Data' in entry || 'spineAtlas' in entry || 'spineSkeleton' in entry) continue;
          if (kind === 'spineAsset') {
            const atlas = resolve(`${entry.url}.atlas`);
            const skeleton = resolve(`${entry.url}.json`);
            if (atlas && skeleton) {
              entry.spineAtlas = atlas.bytes.toString('utf8');
              entry.spineSkeleton = skeleton.bytes.toString('utf8');
            }
          } else {
            const image = resolve(entry.url);
            if (image) {
              const media = image.resource.body.mediaType?.split(';', 1)[0];
              if (!media?.startsWith('image/')) fail('An external image has no image media type.');
              entry.base64Data = image.bytes.toString('base64');
              entry.base64Header = `data:${media};base64,`;
            }
          }
        }
      }
      inputs.push({ bundle, source: { inputPath, sourceUrl: resource.url ?? null,
        evidenceId: resource.evidenceId ?? null, transactionId: resource.transactionId ?? null,
        status: resource.status, sha256: digest(bytes), bytes: bytes.length,
        externalMediaResolution: 'Declarations joined only to matching retained successful response bytes.' } });
    }
  }
  for (const inputPath of inputPaths) {
    const absolute = path.resolve(inputPath);
    const bytes = await readLocalFile(absolute);
    let value;
    try { value = JSON.parse(bytes.toString('utf8')); } catch { fail(`Input is not JSON: ${absolute}.`); }
    const source = { inputPath: absolute, sha256: digest(bytes), bytes: bytes.length };
    inputFiles.push(source);
    if (resourceBundle(value)) { inputs.push({ bundle: value, source }); continue; }
    if (Array.isArray(value.records)) {
      const captured = prepareCapture(value);
      const retained = [];
      for (const resource of captured.manifest.resources) {
        if (!resource.file) continue;
        const body = captured.files.get(resource.file);
        retained.push({ resource, bytes: body });
      }
      retainedBundles(retained, absolute);
      continue;
    }
    if (value.formatVersion === 1 && Array.isArray(value.resources)) {
      const retained = [];
      for (const resource of value.resources) {
        if (!resource.file) continue;
        const relative = safeRelativeUrl(resource.file);
        const body = await readLocalFile(path.join(path.dirname(absolute), relative));
        if (resource.body?.state !== 'captured' || resource.body.sha256 !== digest(body)
            || resource.body.bytes !== body.length) fail('Extracted manifest resource hash or length mismatch.');
        retained.push({ resource, bytes: body });
      }
      retainedBundles(retained, absolute);
      continue;
    }
    fail(`Input is neither a resource bundle, extraction manifest nor REA Evidence: ${absolute}.`);
  }
  if (inputs.length === 0) fail('No embedded resource bundles were found.');
  return { inputs, inputFiles };
}

export async function unpackResources(inputPaths, outputDirectory, { allowMissingAtlasPages = false } = {}) {
  if (!Array.isArray(inputPaths) || inputPaths.length === 0) fail('At least one input path is required.');
  if (typeof outputDirectory !== 'string' || !path.isAbsolute(outputDirectory)
      || outputDirectory.split(/[\\/]/).includes('..') || path.resolve(outputDirectory) === path.parse(outputDirectory).root)
    fail('Output must be a new absolute directory without parent traversal.');
  const output = path.resolve(outputDirectory);
  try { await lstat(output); fail('The output directory already exists.'); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  const parent = await lstat(path.dirname(output));
  if (!parent.isDirectory() || parent.isSymbolicLink()) fail('Output parent must be an existing real directory.');
  const loaded = await loadResourceInputs(inputPaths);
  const planned = planResources(loaded.inputs);
  if (planned.manifest.missingAtlasPages.length && !allowMissingAtlasPages)
    fail(`Missing ${planned.manifest.missingAtlasPages.length} atlas image pages: ${planned.manifest.missingAtlasPages.map(page => page.expectedPath).join(', ')}.`);
  planned.manifest.inputFiles = loaded.inputFiles;
  await mkdir(output, { mode: 0o700 });
  for (const [relative, bytes] of planned.files) {
    const file = path.join(output, relative);
    await mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
    await writeFile(file, bytes, { flag: 'wx', mode: 0o600 });
  }
  await writeFile(path.join(output, 'inventory.json'), `${JSON.stringify(planned.manifest, null, 2)}\n`, { flag: 'wx', mode: 0o600 });
  return planned.manifest;
}

const invoked = process.argv[1] ? await realpath(path.resolve(process.argv[1])).catch(() => null) : null;
const own = await realpath(fileURLToPath(import.meta.url));
if (invoked !== null && path.relative(invoked, own) === '') {
  const args = process.argv.slice(2);
  const allowMissingAtlasPages = args.includes('--allow-missing-atlas-pages');
  const positional = args.filter(value => value !== '--allow-missing-atlas-pages');
  if (positional.length < 2) {
    process.stderr.write('Usage: node unpack-resources.mjs <absent absolute output directory> <input.json> [more inputs...] [--allow-missing-atlas-pages]\n');
    process.exitCode = 1;
  } else {
    try {
      const inventory = await unpackResources(positional.slice(1), positional[0], { allowMissingAtlasPages });
      process.stdout.write(`${JSON.stringify(inventory.totals, null, 2)}\n`);
    } catch (error) {
      process.stderr.write(`Unpacking failed: ${error.message}\n`);
      process.exitCode = 1;
    }
  }
}
