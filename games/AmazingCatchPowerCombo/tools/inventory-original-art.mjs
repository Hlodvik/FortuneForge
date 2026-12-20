import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PACKAGE_ROOT, PUBLIC_ROOT, resolveRuntimeAssets, verifyBuiltRelease } from './release-assets.mjs';
import { describeAtlasReplacement, parseAtlasRegions } from '../client/src/original-atlas.mjs';
import { describeOriginalBitmap } from '../client/src/original-fx.mjs';

const escape = value => String(value ?? '').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
const table = (headings, rows) => [headings, headings.map(() => '---'), ...rows]
  .map(row => `| ${row.map(escape).join(' | ')} |`).join('\n');
const unique = values => [...new Set(values)].sort();
const stockMedia = manifest => ({ ...manifest.images, ...manifest.textures });

function references(id, sources) {
  const result = [], quoted = new RegExp(`['"\x60]${id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}['"\x60]`);
  for (const source of sources) {
    const lines = source.source.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) if (quoted.test(lines[i])) {
      result.push({ file: source.file, line: i + 1 });
      if (result.length >= 8) return result;
    }
  }
  return result;
}

function attachmentUsage(json, regionName) {
  const skins = Array.isArray(json.skins) ? json.skins : Object.entries(json.skins ?? {})
    .map(([name, attachments]) => ({ name, attachments }));
  const locations = [];
  for (const skin of skins) for (const [slot, entries] of Object.entries(skin.attachments ?? {})) {
    for (const [name, attachment] of Object.entries(entries)) {
      const resource = attachment.path ?? attachment.name ?? name;
      const matches = resource === regionName || attachment.sequence && regionName.startsWith(resource);
      if (!matches) continue;
      const clips = [];
      for (const [clip, animation] of Object.entries(json.animations ?? {})) {
        if ((animation.slots?.[slot]?.attachment ?? []).some(key => key.name === name)) clips.push(clip);
      }
      locations.push({ skin: skin.name, slot, attachment: name, attachmentTimelineClips: clips });
    }
  }
  return locations;
}

export async function createOriginalAssetInventory() {
  const catalogue = await resolveRuntimeAssets();
  const { manifest, stockManifest, sources, publicPath } = catalogue;
  const unresolved = [], bitmaps = [], regions = [], audio = [], motion = [];
  const originalBitmaps = stockMedia(stockManifest), currentBitmaps = stockMedia(manifest);
  const aliasGroups = new Map();
  for (const [id, descriptor] of Object.entries(currentBitmaps)) {
    const key = descriptor.url ? `${descriptor.url}:${JSON.stringify(descriptor.frame ?? null)}` : `generated:${id}`;
    const aliases = aliasGroups.get(key) ?? []; aliases.push(id); aliasGroups.set(key, aliases);
  }
  for (const id of unique([...Object.keys(originalBitmaps), ...Object.keys(currentBitmaps)])) {
    const old = originalBitmaps[id], descriptor = currentBitmaps[id];
    const record = { id, previousCapturedPath: old?.path ?? old?.url ?? null,
      active: Boolean(descriptor), sourceReferences: references(id, sources) };
    if (!descriptor) {
      record.classification = 'removed captured bitmap'; record.shipped = false;
    } else if (descriptor.generated) {
      try { Object.assign(record, describeOriginalBitmap(id)); record.classification = 'original procedural artwork'; }
      catch (error) { record.classification = 'unresolved'; record.reason = error.message; unresolved.push({ kind: 'bitmap', id, reason: error.message }); }
      record.shipped = 'generated at runtime';
    } else {
      record.classification = 'new generated artwork'; record.origin = descriptor.origin ?? 'original-generated-art';
      record.path = publicPath(descriptor.url); record.assetKey = descriptor.assetKey ?? null;
      record.sha256 = catalogue.files.find(file => file.path === record.path)?.sha256;
      record.frame = descriptor.frame ?? null; record.shipped = true;
      record.aliases = aliasGroups.get(`${descriptor.url}:${JSON.stringify(descriptor.frame ?? null)}`);
    }
    bitmaps.push(record);
  }
  for (const [spineId, resource] of Object.entries(manifest.spines)) {
    const jsonPath = publicPath(resource.json), atlasPath = publicPath(resource.atlas);
    const json = JSON.parse(await readFile(path.join(PUBLIC_ROOT, jsonPath), 'utf8'));
    const pages = parseAtlasRegions(await readFile(path.join(PUBLIC_ROOT, atlasPath), 'utf8'));
    motion.push({ id: spineId, classification: 'retained motion/mesh/attachment metadata',
      json: jsonPath, atlas: atlasPath, version: resource.version,
      clips: resource.animations.map(animation => ({ name: animation.name, durationSeconds: animation.duration })),
      capturedPagesExcluded: resource.pages.map(page => page.path ?? page.url),
      pixelPolicy: 'Captured pages are not fetched or shipped; original pages or non-rendering clock backings are synthesized.' });
    for (const page of pages) for (const part of page.regions) {
      const record = { spineId, regionName: part.name, capturedPage: page.name,
        sourceAtlas: atlasPath, packed: { x: part.x, y: part.y, width: part.width, height: part.height, rotation: part.rotation },
        stateOccurrences: attachmentUsage(json, part.name) };
      try {
        Object.assign(record, describeAtlasReplacement(spineId, part.name, manifest));
        record.classification = record.origin === 'geometry-only' ? 'hidden geometry/anchor'
          : record.origin === 'retained-hidden-geometry' ? 'retained non-rendering collection clock; no container artwork'
            : record.origin === 'original-code-art' ? 'original procedural artwork'
            : /closed catch-(?:sack|creel)/.test(record.role) ? 'new woven-creel actor; captured slots suppressed'
              : record.role.includes('single original symbol') ? 'new symbol actor; captured slots suppressed'
                : 'new generated atlas replacement';
      } catch (error) {
        record.classification = 'unresolved'; record.reason = error.message;
        unresolved.push({ kind: 'atlas-region', id: `${spineId}/${part.name}`, reason: error.message });
      }
      regions.push(record);
    }
  }
  const settings = Object.entries(catalogue.soundSettings.soundSettings);
  for (const id of unique([...Object.keys(stockManifest.sounds), ...Object.keys(manifest.sounds)])) {
    const descriptor = manifest.sounds[id], used = catalogue.soundIds.has(id);
    const events = settings.filter(([, config]) => config.sound === id).map(([setting, config]) => ({
      setting, triggerEvents: config.triggerEvent ?? [], stopEvents: config.stopEvent ?? [], loop: Boolean(config.loop) }));
    audio.push({ id, active: used,
      classification: id === manifest.music?.id ? 'approved licensed existing music'
        : used ? 'original authored sound effect' : 'inactive audio alias',
      path: used ? publicPath(typeof descriptor === 'string' ? descriptor : descriptor.url) : null,
      previousCapturedPath: stockManifest.sounds[id]?.path ?? stockManifest.sounds[id]?.url ?? null,
      effect: descriptor?.effect ?? null, events,
      ...(id === manifest.music?.id ? { credit: { title: manifest.music.title,
        composer: manifest.music.composer, license: manifest.music.license,
        licenseUrl: manifest.music.licenseUrl, sourceUrl: manifest.music.sourceUrl } } : {}) });
  }
  const fonts = Object.entries(stockManifest.fonts ?? {}).flatMap(([family, faces]) => faces.map(face => ({
    family, path: face.path ?? face.url, classification: 'removed captured font; system typography or new glyph atlas', shipped: false })));
  const retiredSpines = Object.entries(stockManifest.spines).filter(([id]) => !manifest.spines[id])
    .map(([id, resource]) => ({ id, classification: 'removed captured controller/art',
      pages: resource.pages.map(page => page.path ?? page.url), shipped: false }));
  const configs = Object.entries(stockManifest.configs).map(([id, descriptor]) => ({ id,
    active: catalogue.configIds.includes(id), classification: catalogue.configIds.includes(id)
      ? 'retained presentation configuration' : id === 'helpEnglish' ? 'replaced by package-owned language.mjs' : 'inactive capture configuration',
    path: descriptor.path ?? descriptor.url }));
  const presentationSources = sources.filter(item => /\/(?:original-[^/]+|environment|cabinet|spin-crank|collection-clock|information-panel|prize-panel|opening-screen|typography|controls|styles|branding|language)\.(?:mjs|css)$/.test(item.file)).map(item => item.file).sort();
  return { scope: 'Source-resolved runtime catalogue, not a claim that every feature/animation/audio event was exercised.',
    entry: 'client/src/entry.mjs', pipeline: catalogue.pipeline,
    evidence: { routing: 'The exact entry URL helper and ordered decorators are executed by tools/release-assets.mjs.',
      images: 'All image URLs preloaded by native-resources.mjs are included; original-art mode excludes captured pages[].url.',
      audio: 'Effective audio settings include the approved music replacement; aliases with no remaining setting are inactive.',
      stateOccurrences: 'Skin/slot/attachment and explicit attachment-timeline references; absence of a timeline reference does not mean invisible.',
      limitation: 'Reachability/replacement evidence is static. Browser visual review, full feature coverage, settlement and RTP are separate.' },
    release: { policy: 'Only resolved new artwork/audio/credits and required original JSON/atlas metadata are copied.',
      files: catalogue.files, capturedBitmapFontAudioFiles: 0 },
    bitmaps, regions, audio, fonts, motion, retiredSpines, configs, presentationSources, unresolved };
}

function markdown(inventory) {
  const activeBitmaps = inventory.bitmaps.filter(record => record.active);
  const activeAudio = inventory.audio.filter(record => record.active);
  const sections = [
    '# REEL RICHES — original asset register',
    'Generated by `node tools/inventory-original-art.mjs` from the actual package entry, its manifest decorators and the original-art replacement registry. Do not edit generated rows by hand.',
    '**Scope:** source-resolved presentation reachability and replacement ownership. This is not evidence that every bonus, animation frame or sound cue was exercised. See `ORIGINAL-ASSET-REGISTER.json` for complete aliases, source references, hashes, clips and skin/slot/attachment occurrences.',
    `Active bitmap IDs: **${activeBitmaps.length}**. Active atlas regions: **${inventory.regions.length}** across **${inventory.motion.length}** retained rigs. Active audio IDs: **${activeAudio.length}**. Release static files: **${inventory.release.files.length}**. Unresolved active replacements: **${inventory.unresolved.length}**.`,
    '## Actual manifest pipeline',
    table(['Decorator', 'Authoritative source'], inventory.pipeline.map(item => [item.name, item.source])),
    '## Release boundary',
    'The Vite release disables automatic public-directory copying. Its build plugin uses the same resolver as this register. New image/audio files and attribution are copied explicitly; captured PNG/JPG/WebP, fonts and OPUS/OGG audio remain on source disk as evidence and are excluded from the release. Captured JSON/atlas metadata remains for the requested choreography, mesh/UV layout, anchors and configuration. It is retained source material, not newly authored motion.',
    'The manifest still documents captured page URLs for provenance. `native-resources.mjs` does not fetch them in original-art mode: visible pages are synthesized and replaced-symbol/hidden-anchor backings are non-rendering. Old captured English prose is replaced by `language.mjs`.',
    table(['Release path', 'Role', 'Bytes'], inventory.release.files.map(item => [item.path, item.kinds.join('; '), item.bytes])),
    '## Bitmap IDs and aliases',
    table(['ID', 'Active replacement', 'New file / owner'], inventory.bitmaps.map(item => [item.id, item.classification,
      item.path ?? item.source ?? (item.active ? item.reason : 'Excluded from release')])),
    '## Atlas regions',
    'Every region below belongs to a retained active rig. Its old pixels are replaced or deliberately suppressed behind an original symbol actor or a non-rendering clock/geometry anchor. Collection timing metadata does not imply visible container artwork. JSON records retain the exact skin/slot/attachment and explicit attachment-timeline occurrences.',
    table(['Rig', 'Region', 'Replacement', 'Owner / texture'], inventory.regions.map(item => [item.spineId, item.regionName, item.classification, item.replacementTexture ?? item.source ?? item.reason])),
    '## Audio IDs',
    'The existing Bassa Island Game Loop is the user-approved licensed exception and requires the credited CC BY 4.0 attribution. Other active audio aliases resolve to newly authored effects. Event aliases do not imply copied audio.',
    table(['Audio ID', 'Classification', 'Current file'], inventory.audio.map(item => [item.id, item.classification, item.path ?? 'Not referenced by effective audio settings'])),
    '## Retained motion and geometry',
    table(['Rig', 'Source metadata', 'Clips'], inventory.motion.map(item => [item.id, `${item.json}; ${item.atlas}`, item.clips.map(clip => `${clip.name} (${clip.durationSeconds}s)`).join(', ')])),
    '## Removed captured controllers and fonts',
    table(['Removed rig', 'Excluded captured pages'], inventory.retiredSpines.map(item => [item.id, item.pages.join(', ')])),
    table(['Font family', 'Excluded file'], inventory.fonts.map(item => [item.family, item.path])),
    '## Configuration and presentation owners',
    table(['Configuration', 'Status'], inventory.configs.map(item => [item.id, item.classification])),
    inventory.presentationSources.map(file => `- \`${file}\``).join('\n'),
    '## Unresolved and verification limits',
    inventory.unresolved.length ? table(['Kind', 'ID', 'Reason'], inventory.unresolved.map(item => [item.kind, item.id, item.reason]))
      : 'No unresolved replacement was found in this source-resolved catalogue. This does not certify all feature execution, visual quality, originality of retained motion/geometry, paid settlement or RTP. Package build and observed browser results must be reported separately.',
  ];
  if (inventory.releaseVerification) sections.push('## Completed package-build verification',
    'Produced with `npm run build`, then `node tools/inventory-original-art.mjs --verify-release`. This is artifact and resolved-import evidence; it does not replace observed browser/game behavior or paid settlement verification.',
    table(['Check', 'Result'], [
      ['Status', inventory.releaseVerification.status],
      ['Whitelisted static files checked against source hashes', inventory.releaseVerification.staticFilesChecked],
      ['Total built client files', inventory.releaseVerification.totalClientFiles],
      ['Retained original JSON/atlas metadata files', inventory.releaseVerification.retainedOriginalMetadataFiles],
      ['Captured bitmap/font/audio files', inventory.releaseVerification.capturedBitmapFontAudioFiles],
      ['Active presentation configurations', inventory.releaseVerification.activeConfigurations.join(', ')],
      ['Client package-owned source inputs', inventory.releaseVerification.ownership.client.packageSourceFiles],
      ['Server package-owned source inputs', inventory.releaseVerification.ownership.server.packageSourceFiles],
      ['Outside-package game implementation inputs', inventory.releaseVerification.ownership.client.outsidePackageImplementation + inventory.releaseVerification.ownership.server.outsidePackageImplementation],
    ]),
    'Compiled artifact hashes from this verified build:',
    table(['Artifact', 'Bytes', 'SHA-256'], inventory.releaseVerification.compiledArtifacts.map(item => [item.path, item.bytes, item.sha256])));
  return `${sections.join('\n\n')}\n`;
}

export async function writeOriginalAssetInventory({ verifyRelease = false } = {}) {
  const inventory = await createOriginalAssetInventory();
  if (verifyRelease) inventory.releaseVerification = await verifyBuiltRelease();
  const docs = path.join(PACKAGE_ROOT, 'docs'); await mkdir(docs, { recursive: true });
  await writeFile(path.join(docs, 'ORIGINAL-ASSET-REGISTER.json'), `${JSON.stringify(inventory, null, 2)}\n`);
  await writeFile(path.join(docs, 'ORIGINAL-ASSET-REGISTER.md'), markdown(inventory));
  if (inventory.unresolved.length) throw new Error(`${inventory.unresolved.length} active replacements are unresolved; see the asset register.`);
  return inventory;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const inventory = await writeOriginalAssetInventory({ verifyRelease: process.argv.includes('--verify-release') });
  console.log(JSON.stringify({ releaseFiles: inventory.release.files.length,
    activeBitmaps: inventory.bitmaps.filter(record => record.active).length,
    atlasRegions: inventory.regions.length, activeAudio: inventory.audio.filter(record => record.active).length,
    unresolved: inventory.unresolved.length, releaseVerification: inventory.releaseVerification ?? null }));
}
