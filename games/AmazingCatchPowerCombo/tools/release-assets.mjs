import { copyFile, mkdir, readFile, readdir, stat } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const PACKAGE_ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
export const PUBLIC_ROOT = path.join(PACKAGE_ROOT, 'client/public');
const BASE_URI = 'https://reel-riches-package.invalid/client/index.html';
const ORIGINAL_PREFIX = 'original/';
const MEDIA_FILE = /\.(?:png|jpe?g|webp|gif|svg|ico|ttf|otf|woff2?|eot|opus|ogg|mp3|wav|webm|mp4)$/i;
const slash = value => value.split(path.sep).join('/');

function publicPath(url) {
  const parsed = new URL(url, BASE_URI);
  if (parsed.origin !== new URL(BASE_URI).origin) throw new Error(`An active runtime asset points outside the game package: ${url}`);
  const relative = decodeURIComponent(parsed.pathname).replace(/^\/+/, '');
  const absolute = path.resolve(PUBLIC_ROOT, relative);
  if (!absolute.startsWith(`${PUBLIC_ROOT}${path.sep}`)) throw new Error(`Runtime asset escapes the public directory: ${url}`);
  return slash(path.relative(PUBLIC_ROOT, absolute));
}

export async function runtimeSources() {
  const visited = new Map();
  async function visit(file) {
    if (visited.has(file)) return;
    if (!file.startsWith(`${PACKAGE_ROOT}${path.sep}`)) throw new Error(`Source dependency escapes its game package: ${file}`);
    if (!/\.(?:mjs|js|css)$/.test(file)) return;
    const source = await readFile(file, 'utf8');
    visited.set(file, { file: slash(path.relative(PACKAGE_ROOT, file)), source });
    for (const match of source.matchAll(/(?:import|export)\s+(?:[^;'"\n]*?\s+from\s+)?['"](\.[^'"]+)['"]/g)) {
      await visit(path.resolve(path.dirname(file), match[1]));
    }
  }
  await visit(path.join(PACKAGE_ROOT, 'client/src/entry.mjs'));
  return [...visited.values()];
}

/** Resolve the actual entry's decorators, in its declared order, without a DOM or gameplay. */
export async function resolveRuntimeAssets() {
  const entryFile = path.join(PACKAGE_ROOT, 'client/src/entry.mjs');
  const entry = await readFile(entryFile, 'utf8');
  const imports = new Map();
  for (const match of entry.matchAll(/import\s*\{([^}]+)\}\s*from\s*['"](\.[^'"]+)['"]/g)) {
    for (const binding of match[1].split(',')) {
      const [exported, local = exported] = binding.trim().split(/\s+as\s+/);
      imports.set(local, { exported, file: path.resolve(path.dirname(entryFile), match[2]) });
    }
  }
  const loop = /for\s*\(const decorate of \[([^\]]+)\]\)/.exec(entry);
  const urlHelper = /(?:^|\n)(function originalUrls\([\s\S]*?\n\})\s*\n/.exec(entry)?.[1];
  if (!loop || !urlHelper) throw new Error('The entry manifest composition changed; update the release resolver before publishing.');
  const stockManifest = JSON.parse(await readFile(path.join(PUBLIC_ROOT, 'original/manifest.json'), 'utf8'));
  // Execute the repository-owned URL helper verbatim with only its document URI
  // dependency supplied. This avoids a second implementation of asset routing.
  const routeUrls = Function('document', `return (${urlHelper});`)({ baseURI: BASE_URI });
  let manifest = routeUrls(stockManifest, '/original');
  const pipeline = [];
  for (const name of loop[1].split(',').map(value => value.trim()).filter(Boolean)) {
    const imported = imports.get(name);
    if (!imported) throw new Error(`The entry decorator is not a named package import: ${name}`);
    const module = await import(pathToFileURL(imported.file).href);
    if (typeof module[imported.exported] !== 'function') throw new Error(`Missing manifest decorator ${name}`);
    manifest = module[imported.exported](manifest, '/original', BASE_URI);
    pipeline.push({ name, source: slash(path.relative(PACKAGE_ROOT, imported.file)) });
  }
  if (!manifest.originalArtwork?.synthesizedAtlases) throw new Error('Captured atlas pages cannot ship without the original-art renderer.');
  if (Object.values(manifest.fonts ?? {}).some(values => values?.length)) throw new Error('Captured font files remain active in the release manifest.');
  const sources = await runtimeSources();
  const configIds = new Set();
  for (const { source } of sources) {
    for (const match of source.matchAll(/getConfig\(['"]([^'"]+)['"]\)/g)) configIds.add(match[1]);
    for (const match of source.matchAll(/(?:manifest|mediaManifest)\.configs\.([A-Za-z0-9_]+)/g)) configIds.add(match[1]);
  }
  const files = new Map();
  function add(url, kind, id, media = false) {
    const relative = publicPath(url);
    if (relative.startsWith(ORIGINAL_PREFIX) && (media || !/\.(json|atlas)$/.test(relative))) throw new Error(`Captured visual/audio media is still active: ${relative}`);
    if (!relative.startsWith(ORIGINAL_PREFIX) && !/^(art|branding|audio)\//.test(relative)) throw new Error(`Unclassified public runtime path: ${relative}`);
    const record = files.get(relative) ?? { path: relative, kinds: [], ids: [] };
    if (!record.kinds.includes(kind)) record.kinds.push(kind);
    if (id && !record.ids.includes(id)) record.ids.push(id);
    files.set(relative, record);
  }
  add('/original/manifest.json', 'retained asset-routing metadata', 'manifest');
  for (const id of configIds) {
    const config = manifest.configs[id];
    if (!config?.url) throw new Error(`Runtime code requests missing configuration ${id}`);
    add(config.url, 'retained presentation configuration', id);
  }
  for (const [id, resource] of Object.entries(manifest.spines)) {
    add(resource.json, 'retained motion/geometry metadata', id);
    add(resource.atlas, 'retained atlas layout metadata', id);
    // pages[].url documents captured provenance. The loader synthesizes pages
    // from original art; no captured page file is a release dependency.
  }
  for (const [id, descriptor] of Object.entries({ ...manifest.images, ...manifest.textures })) {
    if (descriptor.url) add(descriptor.url, 'original artwork', id, true);
    else if (!descriptor.generated) throw new Error(`Bitmap has neither original artwork nor a procedural owner: ${id}`);
  }
  let soundSettings = { soundSettings: {} };
  if (manifest.configs.soundSettings?.url) {
    const settingsPath = publicPath(manifest.configs.soundSettings.url);
    soundSettings = JSON.parse(await readFile(path.join(PUBLIC_ROOT, settingsPath), 'utf8'));
    const { withGameMusicSettings } = await import(pathToFileURL(path.join(PACKAGE_ROOT, 'client/src/music.mjs')).href);
    if (manifest.music) soundSettings = withGameMusicSettings(soundSettings);
  }
  const soundIds = new Set(Object.values(soundSettings.soundSettings).map(config => config.sound));
  for (const id of soundIds) {
    const descriptor = manifest.sounds[id], url = typeof descriptor === 'string' ? descriptor : descriptor?.url;
    if (!url) throw new Error(`Configured audio has no replacement sound: ${id}`);
    add(url, id === manifest.music?.id ? 'approved licensed music' : 'original authored sound', id, true);
  }
  if (manifest.music && (await stat(path.join(PUBLIC_ROOT, 'audio/credits.txt')).catch(() => null))?.isFile()) add('/audio/credits.txt', 'music attribution', manifest.music.id);
  const capturedMediaHashes = new Set([
    ...Object.values(stockManifest.images ?? {}), ...Object.values(stockManifest.textures ?? {}),
    ...Object.values(stockManifest.sounds ?? {}), ...Object.values(stockManifest.fonts ?? {}).flat(),
    ...Object.values(stockManifest.spines ?? {}).flatMap(resource => resource.pages),
  ].map(descriptor => descriptor?.sha256).filter(Boolean));
  for (const record of files.values()) {
    const data = await readFile(path.join(PUBLIC_ROOT, record.path));
    record.bytes = data.length; record.sha256 = createHash('sha256').update(data).digest('hex');
    if (MEDIA_FILE.test(record.path) && capturedMediaHashes.has(record.sha256)) throw new Error(`Captured media was reused under a release path: ${record.path}`);
    record.ids.sort(); record.kinds.sort();
  }
  return { manifest, stockManifest, pipeline, sources, configIds: [...configIds].sort(),
    soundSettings, soundIds, files: [...files.values()].sort((a, b) => a.path.localeCompare(b.path)), publicPath };
}

async function releaseFiles(directory) {
  const output = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) output.push(...await releaseFiles(file));
    else output.push(file);
  }
  return output;
}

export async function copyReleaseAssets(outputDirectory) {
  const output = path.resolve(outputDirectory);
  if (!output.startsWith(`${PACKAGE_ROOT}${path.sep}`)) throw new Error('Release assets must remain inside the independently buildable game package.');
  const catalogue = await resolveRuntimeAssets();
  for (const record of catalogue.files) {
    const target = path.resolve(output, record.path);
    if (!target.startsWith(`${output}${path.sep}`)) throw new Error(`Release target escaped its output directory: ${record.path}`);
    await mkdir(path.dirname(target), { recursive: true });
    await copyFile(path.join(PUBLIC_ROOT, record.path), target);
  }
  const originalOutput = path.join(output, 'original');
  for (const file of await releaseFiles(originalOutput)) {
    const relative = slash(path.relative(output, file));
    if (!/\.(json|atlas)$/.test(relative) || !catalogue.files.some(record => record.path === relative)) throw new Error(`Unexpected captured file reached the release: ${relative}`);
  }
  const allowed = new Set(catalogue.files.map(record => record.path));
  for (const file of await releaseFiles(output)) {
    const relative = slash(path.relative(output, file));
    if (MEDIA_FILE.test(relative) && !allowed.has(relative)) throw new Error(`Unclassified media reached the release outside the asset whitelist: ${relative}`);
  }
  return catalogue;
}

/** Inspect a completed package build; this does not execute gameplay or settlement. */
export async function verifyBuiltRelease(outputDirectory = path.join(PACKAGE_ROOT, 'dist/client')) {
  const output = path.resolve(outputDirectory), catalogue = await resolveRuntimeAssets();
  if (!output.startsWith(`${PACKAGE_ROOT}${path.sep}`)) throw new Error('Release verification must remain inside its game package.');
  const allowed = new Set(catalogue.files.map(record => record.path));
  const actualFiles = (await releaseFiles(output)).map(file => slash(path.relative(output, file)));
  for (const record of catalogue.files) {
    const data = await readFile(path.join(output, record.path));
    const hash = createHash('sha256').update(data).digest('hex');
    if (hash !== record.sha256) throw new Error(`Built runtime asset differs from its current source: ${record.path}`);
  }
  for (const file of actualFiles) {
    if (file.startsWith(ORIGINAL_PREFIX) && (!/\.(json|atlas)$/.test(file) || !allowed.has(file))) throw new Error(`Captured or unneeded data reached the release: ${file}`);
    if (MEDIA_FILE.test(file) && !allowed.has(file)) throw new Error(`Unclassified media reached the release: ${file}`);
    if (/\.(?:ttf|otf|woff2?|eot|opus|ogg)$/i.test(file)) throw new Error(`Captured font/audio format remains in the release: ${file}`);
  }
  const inputs = JSON.parse(await readFile(path.join(PACKAGE_ROOT, 'dist/build-inputs.json'), 'utf8'));
  const ownership = {};
  for (const side of ['client', 'server']) {
    if (!Array.isArray(inputs[side]) || !inputs[side].length) throw new Error(`The build has no resolved ${side} ownership inputs.`);
    const outside = inputs[side].filter(file => file.startsWith('../') && !file.split('/').includes('node_modules'));
    if (outside.length) throw new Error(`Built ${side} imports implementation outside the game package: ${outside.join(', ')}`);
    ownership[side] = { packageSourceFiles: inputs[side].filter(file => !file.split('/').includes('node_modules')).length,
      libraryInputs: inputs[side].filter(file => file.split('/').includes('node_modules')).length,
      outsidePackageImplementation: outside.length };
  }
  const compiledArtifacts = [];
  for (const file of [...actualFiles.filter(file => !allowed.has(file)).map(file => path.join(output, file)),
    path.join(PACKAGE_ROOT, 'dist/server/power-combo.mjs')]) {
    const data = await readFile(file);
    compiledArtifacts.push({ path: slash(path.relative(PACKAGE_ROOT, file)), bytes: data.length,
      sha256: createHash('sha256').update(data).digest('hex') });
  }
  return { scope: 'Built package files, exact static-asset hashes and resolved source inputs only; not browser behavior, settlement or RTP.',
    status: 'passed', staticFilesChecked: catalogue.files.length, totalClientFiles: actualFiles.length,
    retainedOriginalMetadataFiles: actualFiles.filter(file => file.startsWith(ORIGINAL_PREFIX)).length,
    capturedBitmapFontAudioFiles: 0, capturedEnglishConfigIncluded: actualFiles.some(file => /help.*english/i.test(file)),
    activeConfigurations: catalogue.configIds, ownership, compiledArtifacts };
}

export function originalReleaseAssetsPlugin() {
  return { name: 'reel-riches-original-release-assets', apply: 'build',
    async writeBundle(outputOptions) {
      if (!outputOptions.dir) throw new Error('A release output directory is required.');
      const catalogue = await copyReleaseAssets(outputOptions.dir);
      this.info(`Copied ${catalogue.files.length} approved runtime assets; captured bitmap/font/audio pages excluded.`);
    } };
}
