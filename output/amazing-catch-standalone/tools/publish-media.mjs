import { createHash } from 'node:crypto';
import { lstat, mkdir, readFile, realpath, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { safeRelativeUrl } from './unpack-resources.mjs';

const digest = value => createHash('sha256').update(value).digest('hex');
const fail = message => { throw new Error(message); };
const publicUrl = relative => `/media/${relative.split('/').map(encodeURIComponent).join('/')}`;
const readJson = async file => JSON.parse(await readFile(file, 'utf8'));

async function verifiedFile(base, descriptor) {
  const relative = safeRelativeUrl(descriptor.path ?? descriptor.file);
  const file = path.join(base, relative);
  const stat = await lstat(file);
  if (!stat.isFile() || stat.isSymbolicLink()) fail(`Expected a regular media file: ${relative}.`);
  const bytes = await readFile(file);
  if (bytes.length !== descriptor.bytes || digest(bytes) !== descriptor.sha256)
    fail(`Media integrity mismatch: ${relative}.`);
  return { relative, bytes };
}

/** Publish only verified native media, JSON skeletons and atlases; no vendor scripts. */
export async function publishMedia(inventoryPath, audioManifestPath, definitionsPath, soundSettingsPath, outputDirectory) {
  if (!path.isAbsolute(outputDirectory) || outputDirectory.split(/[\\/]/).includes('..')
      || path.resolve(outputDirectory) === path.parse(outputDirectory).root)
    fail('Output must be a new absolute directory without parent traversal.');
  const output = path.resolve(outputDirectory);
  try { await lstat(output); fail('The output directory already exists.'); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  const parent = await lstat(path.dirname(output));
  if (!parent.isDirectory() || parent.isSymbolicLink()) fail('Output parent must be an existing real directory.');
  const inventory = await readJson(inventoryPath);
  const audio = await readJson(audioManifestPath);
  const definitions = await readJson(definitionsPath);
  const authoredSound = await readJson(soundSettingsPath);
  if (inventory.verification?.allAtlasPagesAvailable !== true) fail('Media inventory has incomplete atlas pages.');
  if (!Array.isArray(inventory.assets) || !Array.isArray(audio.resources) || !Array.isArray(definitions.sound))
    fail('Invalid media inventory, audio manifest or sound definitions.');
  const files = new Map();
  const manifest = { formatVersion: 1, images: Object.create(null), textures: Object.create(null),
    spines: Object.create(null), sounds: Object.create(null), groups: inventory.groups,
    byGroup: Object.create(null), idVariants: { images: Object.create(null), textures: Object.create(null), spines: Object.create(null) },
    soundSettings: authoredSound.soundSettings ?? {}, soundEvents: authoredSound.soundEvents ?? {},
    verification: { allAtlasPagesAvailable: true, mediaBytesVerified: true,
      spineAnimationLengths: 'Authored maximum keyframe times in seconds, not measured playback.',
      flatIdSelection: 'Later resource groups in the input inventory replace earlier ID variants; byGroup retains every exact group mapping.' } };
  const add = (relative, bytes) => {
    if (/\.(?:[cm]?js|html?|exe|dll|ps1|cmd|bat)$/i.test(relative)) fail('Executable files are not game media.');
    if (files.has(relative) && !files.get(relative).equals(bytes)) fail(`Conflicting media file: ${relative}.`);
    files.set(relative, bytes);
  };
  const catalog = (kind, id, group, value) => {
    manifest.byGroup[group] ??= { images: Object.create(null), textures: Object.create(null), spines: Object.create(null) };
    if (Object.hasOwn(manifest.byGroup[group][kind], id)) fail(`Duplicate ${kind} id in group ${group}: ${id}.`);
    manifest.byGroup[group][kind][id] = value;
    manifest[kind][id] = value;
    manifest.idVariants[kind][id] ??= [];
    manifest.idVariants[kind][id].push(group);
  };
  for (const asset of inventory.assets) {
    if (!Array.isArray(asset.files) || typeof asset.id !== 'string') fail('Invalid resource inventory entry.');
    for (const descriptor of asset.files) {
      const file = await verifiedFile(path.dirname(path.resolve(inventoryPath)), descriptor);
      add(file.relative, file.bytes);
    }
    if (asset.spine) {
      const json = asset.files.find(file => file.role === 'skeleton');
      const atlas = asset.files.find(file => file.role === 'atlas');
      if (!json || !atlas || asset.spine.pages.some(page => !page.available)) fail('Incomplete Spine media entry.');
      catalog('spines', asset.id, asset.group, {
        group: asset.group, json: publicUrl(json.path), atlas: publicUrl(atlas.path),
        pages: asset.spine.pages.map(page => ({ name: page.name, url: publicUrl(page.path), sha256: page.sha256, bytes: page.bytes })),
        version: asset.spine.version, animations: asset.spine.animations,
      });
    } else {
      const descriptor = asset.files.find(file => file.role === 'media');
      if (!descriptor) fail('A media entry has no file.');
      const kind = asset.kind === 'texture' ? 'textures' : 'images';
      catalog(kind, asset.id, asset.group, { group: asset.group, url: publicUrl(descriptor.path),
        sha256: descriptor.sha256, bytes: descriptor.bytes, image: descriptor.image,
        presentation: asset.presentation });
    }
  }
  for (const asset of inventory.assets) {
    for (const page of asset.spine?.pages ?? []) {
      const relative = safeRelativeUrl(page.path);
      const bytes = files.get(relative);
      if (!bytes || digest(bytes) !== page.sha256 || bytes.length !== page.bytes)
        fail(`Spine atlas page is missing or unverified: ${relative}.`);
    }
  }
  const audioByName = new Map();
  for (const resource of audio.resources) {
    if (!resource.file || resource.body?.state !== 'captured' || !resource.body.mediaType?.startsWith('audio/')) continue;
    if (resource.status !== 200 || resource.body.redacted) fail('Audio is not an unredacted successful capture.');
    const name = path.posix.basename(new URL(resource.url).pathname).replace(/\.[^.]+$/, '');
    const old = audioByName.get(name);
    if (old && old.body.sha256 !== resource.body.sha256) fail(`Conflicting audio source: ${name}.`);
    audioByName.set(name, resource);
  }
  for (const definition of definitions.sound) {
    if (typeof definition.id !== 'string' || !definition.id) fail('A sound definition has no id.');
    const name = safeRelativeUrl(definition.url);
    const resource = audioByName.get(path.posix.basename(name));
    if (!resource) fail(`Missing audio capture for ${definition.id}: ${name}.`);
    if (Object.hasOwn(manifest.sounds, definition.id)) fail(`Duplicate sound id: ${definition.id}.`);
    const file = await verifiedFile(path.dirname(path.resolve(audioManifestPath)), {
      file: resource.file, sha256: resource.body.sha256, bytes: resource.body.bytes,
    });
    if (file.bytes.toString('ascii', 0, 4) !== 'OggS') fail('Expected the declared native Ogg recording.');
    const relative = `audio/${resource.body.sha256}.ogg`;
    add(relative, file.bytes);
    manifest.sounds[definition.id] = { url: publicUrl(relative), group: definition.resourceGroup,
      sha256: resource.body.sha256, bytes: resource.body.bytes, mediaType: resource.body.mediaType };
  }
  const totals = { images: Object.keys(manifest.images).length, textures: Object.keys(manifest.textures).length,
    spines: Object.keys(manifest.spines).length, sounds: Object.keys(manifest.sounds).length,
    files: files.size, bytes: [...files.values()].reduce((sum, bytes) => sum + bytes.length, 0) };
  manifest.totals = totals;
  manifest.files = Object.fromEntries([...files].map(([relative, bytes]) => [relative, {
    sha256: digest(bytes), bytes: bytes.length,
  }]));
  await mkdir(output, { mode: 0o700 });
  for (const [relative, bytes] of files) {
    const file = path.join(output, relative);
    await mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
    await writeFile(file, bytes, { flag: 'wx', mode: 0o600 });
  }
  await writeFile(path.join(output, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`, { flag: 'wx', mode: 0o600 });
  return manifest;
}

const invoked = process.argv[1] ? await realpath(path.resolve(process.argv[1])).catch(() => null) : null;
const own = await realpath(fileURLToPath(import.meta.url));
if (invoked !== null && path.relative(invoked, own) === '') {
  if (process.argv.length !== 7) {
    process.stderr.write('Usage: node publish-media.mjs <inventory.json> <audio-manifest.json> <lazyLoadResources.json> <soundSettings.json> <absent absolute output directory>\n');
    process.exitCode = 1;
  } else {
    try { process.stdout.write(`${JSON.stringify((await publishMedia(...process.argv.slice(2))).totals, null, 2)}\n`); }
    catch (error) { process.stderr.write(`Publishing media failed: ${error.message}\n`); process.exitCode = 1; }
  }
}
