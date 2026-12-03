import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, writeFile, lstat, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { animationInventory, atlasPageNames, loadResourceInputs, planResources,
  safeRelativeUrl, unpackResources } from './unpack-resources.mjs';
import { publishMedia } from './publish-media.mjs';
import { verifyAssets } from './verify-assets.mjs';

const sha = value => createHash('sha256').update(value).digest('hex');
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aMG0AAAAASUVORK5CYII=', 'base64');
const atlas = '\npage.png\nsize: 1, 1\nformat: RGBA8888\nfilter: Linear, Linear\nrepeat: none\nregion\n  rotate: false\n  xy: 0, 0\n  size: 1, 1\n';
const skeleton = { skeleton: { spine: '3.8' }, bones: [{ name: 'root' }], animations: {
  idle: { bones: { root: { rotate: [{ angle: 0 }, { time: 1.25, angle: 30 }] } } },
  event: { events: [{ time: 2.5, name: 'finish' }] },
} };
function bundle() {
  return { image: [{ id: 'page', url: 'spine/page.png', resourceGroup: 'main',
    base64Header: 'data:image/png;base64,', base64Data: png.toString('base64') }],
  spineAsset: [{ id: 'actor', url: 'spine/actor', resourceGroup: 'main',
    spineAtlas: atlas.split('\n'), spineSkeleton: JSON.stringify(skeleton) }] };
}
async function temporary(run) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'rea-media-test-'));
  try { return await run(directory); }
  finally {
    const relative = path.relative(path.resolve(os.tmpdir()), path.resolve(directory));
    assert.ok(relative && !relative.startsWith('..') && !path.isAbsolute(relative));
    await rm(directory, { recursive: true });
  }
}
const input = value => [{ bundle: value, source: { evidenceId: 'test-fixture-only' } }];
async function json(file, value) { await writeFile(file, JSON.stringify(value)); return file; }

test('unpacks native bytes, closes atlas pages, and inventories authored timelines', () => {
  const result = planResources(input(bundle()));
  assert.equal(result.manifest.verification.allAtlasPagesAvailable, true);
  assert.equal(result.manifest.totals.files, 3);
  assert.equal(result.manifest.totals.atlasPages, 1);
  assert.deepEqual(result.files.get('groups/main/spine/page.png'), png);
  const actor = result.manifest.assets.find(asset => asset.id === 'actor');
  assert.equal(actor.spine.pages[0].sha256, sha(png));
  assert.equal(actor.spine.animations.find(a => a.name === 'idle').authoredTimelineEndSeconds, 1.25);
  assert.equal(actor.spine.animations.find(a => a.name === 'event').authoredTimelineEndSeconds, 2.5);
});

test('identical duplicate declarations retain source observations without duplicate files', () => {
  const result = planResources([...input(bundle()), ...input(bundle())]);
  assert.equal(result.manifest.totals.resources, 2);
  assert.equal(result.files.size, 3);
  assert.equal(result.manifest.assets[0].sources.length, 2);
});

test('rejects conflicting bytes at a declared path, including case variants', () => {
  for (const url of ['spine/page.png', 'SPINE/PAGE.PNG']) {
    const value = bundle();
    value.image.push({ ...value.image[0], id: 'other', url,
      base64Data: Buffer.concat([png, Buffer.from([1])]).toString('base64') });
    assert.throws(() => planResources(input(value)), /Conflicting resource contents/);
  }
});

test('rejects traversal, encoded separators, absolute paths and Windows device names', () => {
  for (const value of ['../escape.png', '%2e%2e/escape.png', 'folder/%2fescape.png',
    '/absolute.png', 'C:/escape.png', 'file:///escape.png', 'folder\\escape.png',
    'folder/NUL.png', 'folder/name.', 'folder/name%00.png']) {
    assert.throws(() => safeRelativeUrl(value), /Unsafe/);
  }
  assert.equal(safeRelativeUrl('folder/name%20one.png'), 'folder/name one.png');
});

test('rejects malformed base64 and claimed PNGs with invalid headers', () => {
  const value = bundle();
  value.image[0].base64Data += '!';
  assert.throws(() => planResources(input(value)), /canonical/);
  value.image[0].base64Data = Buffer.from('not a PNG').toString('base64');
  assert.throws(() => planResources(input(value)), /PNG resource/);
});

test('never emits vendor JavaScript from an embedded resource', () => {
  const value = bundle();
  value.image[0].base64Header = 'data:application/javascript;base64,';
  assert.throws(() => planResources(input(value)), /executable/);
  value.image[0].base64Header = 'data:image/png;base64,';
  value.image[0].url = 'vendor.js';
  assert.throws(() => planResources(input(value)), /Executable/);
});

test('parses multiple atlas pages and rejects unsafe or duplicate pages', () => {
  assert.deepEqual(atlasPageNames(`${atlas}\nsecond.png\nsize: 1, 1\n`), ['page.png', 'second.png']);
  assert.throws(() => atlasPageNames('\n../escape.png\nsize: 1, 1'), /Unsafe/);
  assert.throws(() => atlasPageNames(`${atlas}\npage.png\nsize: 1, 1`), /Duplicate atlas page/);
});

test('rejects invalid animation times instead of inventing duration', () => {
  assert.throws(() => animationInventory({ animations: { bad: { events: [{ time: -1 }] } } }), /Invalid keyframe time/);
});

test('missing atlas pages block output before any directory is created', async () => temporary(async directory => {
  const value = bundle();
  value.image = [];
  const file = await json(path.join(directory, 'bundle.json'), value);
  const output = path.join(directory, 'output');
  await assert.rejects(unpackResources([file], output), /Missing 1 atlas image pages/);
  await assert.rejects(lstat(output), error => error.code === 'ENOENT');
  const inventory = await unpackResources([file], output, { allowMissingAtlasPages: true });
  assert.equal(inventory.verification.allAtlasPagesAvailable, false);
  await assert.rejects(unpackResources([file], output), /already exists/);
}));

test('raw bundles round trip to a digest-verifiable native inventory', async () => temporary(async directory => {
  const file = await json(path.join(directory, 'bundle.json'), bundle());
  const output = path.join(directory, 'native');
  const inventory = await unpackResources([file], output);
  for (const asset of inventory.assets) for (const descriptor of asset.files) {
    const bytes = await readFile(path.join(output, descriptor.path));
    assert.equal(bytes.length, descriptor.bytes);
    assert.equal(sha(bytes), descriptor.sha256);
  }
}));

test('extracted manifests resolve external media and Spine declarations from retained bytes', async () => temporary(async directory => {
  const declaration = { image: [{ id: 'page', resourceGroup: 'main', url: 'spine/page.png' }],
    spineAsset: [{ id: 'actor', resourceGroup: 'main', url: 'spine/actor' }] };
  const records = [
    ['config/resources.json', Buffer.from(JSON.stringify(declaration)), 'application/json'],
    ['images/high/spine/page.png', png, 'image/png'],
    ['images/high/spine/actor.atlas', Buffer.from(atlas), 'text/plain'],
    ['images/high/spine/actor.json', Buffer.from(JSON.stringify(skeleton)), 'application/json'],
  ];
  const resources = [];
  for (let i = 0; i < records.length; i++) {
    const [name, bytes, mediaType] = records[i];
    const file = `${i}.bin`;
    await writeFile(path.join(directory, file), bytes);
    resources.push({ file, url: `https://example.test/${name}`, status: 200,
      body: { state: 'captured', sha256: sha(bytes), bytes: bytes.length, mediaType } });
  }
  const manifest = await json(path.join(directory, 'manifest.json'), { formatVersion: 1, resources });
  const loaded = await loadResourceInputs([manifest]);
  assert.equal(planResources(loaded.inputs).manifest.totals.spineAssets, 1);
  resources[1].body.sha256 = '0'.repeat(64);
  await json(manifest, { formatVersion: 1, resources });
  await assert.rejects(loadResourceInputs([manifest]), /hash or length mismatch/);
}));

test('publishes exact native media, ID variants and deduplicated Ogg sound aliases', async () => temporary(async directory => {
  const value = bundle();
  value.image.push({ ...value.image[0], resourceGroup: 'high', id: 'page', url: 'spine/page.png' });
  const raw = await json(path.join(directory, 'bundle.json'), value);
  await unpackResources([raw], path.join(directory, 'native'));
  const ogg = Buffer.from('OggSfixture-test-only');
  await writeFile(path.join(directory, 'clip.ogg'), ogg);
  const audio = await json(path.join(directory, 'audio.json'), { resources: [{ file: 'clip.ogg',
    url: 'https://example.test/sounds/clip.ogg', status: 200,
    body: { state: 'captured', mediaType: 'audio/ogg', sha256: sha(ogg), bytes: ogg.length, redacted: false } }] });
  const definitions = await json(path.join(directory, 'definitions.json'), { sound: [
    { id: 'sound1', url: 'clip', resourceGroup: 'sound' }, { id: 'sound2', url: 'clip', resourceGroup: 'sound' },
  ] });
  const settings = await json(path.join(directory, 'settings.json'), { soundSettings: { sound1: { loop: true } } });
  const output = path.join(directory, 'published');
  const published = await publishMedia(path.join(directory, 'native/inventory.json'), audio, definitions, settings, output);
  assert.equal(published.images.page.group, 'high');
  assert.deepEqual(published.idVariants.images.page, ['main', 'high']);
  assert.ok(published.byGroup.main.images.page.url);
  assert.equal(published.spines.actor.pages.length, 1);
  assert.equal(published.sounds.sound1.url, published.sounds.sound2.url);
  assert.equal(published.totals.files, 5);
  assert.equal(published.soundSettings.sound1.loop, true);
  const verified = await verifyAssets(output);
  assert.equal(verified.atlasPages, 1);
  assert.equal(verified.uniqueRecordings, 1);
  assert.equal(verified.mediaFiles, 5);
  await assert.rejects(publishMedia(path.join(directory, 'native/inventory.json'), audio, definitions, settings, output), /already exists/);
  const bankManifest = path.join(output, 'manifest.json');
  const originalManifest = await readFile(bankManifest, 'utf8');
  const invalidPage = JSON.parse(originalManifest);
  invalidPage.spines.actor.pages[0].name = 'missing.png';
  invalidPage.byGroup.main.spines.actor.pages[0].name = 'missing.png';
  await json(bankManifest, invalidPage);
  await assert.rejects(verifyAssets(output), /Atlas page declarations disagree/);
  await writeFile(bankManifest, originalManifest);
  const extra = path.join(output, 'vendor.js');
  await writeFile(extra, '/* test-only unwanted code file */');
  await assert.rejects(verifyAssets(output), /Unmanifested media or vendor code/);
  await rm(extra);
  const audioFile = path.join(output, decodeURIComponent(published.sounds.sound1.url.slice('/media/'.length)));
  await writeFile(audioFile, Buffer.concat([ogg, Buffer.from([0])]));
  await assert.rejects(verifyAssets(output), /digest or length mismatch/);
}));
