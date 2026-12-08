import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { BaseTexture, Rectangle, Texture } from 'pixi.js';
import { TextureAtlas } from '@pixi-spine/base';
import { AtlasAttachmentLoader, SkeletonJson, Spine } from '@pixi-spine/runtime-4.1';
import { applyRegionOverrides } from '../src/region-overrides.mjs';

const originalRoot = new URL('../public/original/groups/resources/symbolAnimations/regularSyms/', import.meta.url);
const json = JSON.parse(await readFile(new URL('initial_win.json', originalRoot), 'utf8'));
const atlasText = await readFile(new URL('initial_win.atlas', originalRoot), 'utf8');
const fishIds = [3, 4, 5, 6, 7];
const mapping = Object.fromEntries(fishIds.map(id => [`images/sym_${id}`, `sym_0${id}`]));

async function fixture() {
  // Buffer textures exercise real Pixi UV/trim logic without a browser or GPU.
  const page = BaseTexture.fromBuffer(new Uint8Array(412 * 412 * 4), 412, 412);
  const bases = [page], textures = new Map();
  const atlas = await new Promise((resolve, reject) => {
    try { new TextureAtlas(atlasText, (_name, callback) => callback(page), resolve); }
    catch (error) { reject(error); }
  });
  const ownedTextures = new Set(atlas.regions.map(region => region.texture));
  for (const id of fishIds) {
    const base = BaseTexture.fromBuffer(new Uint8Array(32 * 32 * 4), 32, 32);
    bases.push(base);
    const logical = new Rectangle(0, 0, 160, 160);
    const texture = new Texture(base, new Rectangle(0, 0, 32, 32), logical, logical.clone());
    textures.set(`sym_0${id}`, texture); ownedTextures.add(texture);
  }
  return { atlas, textures, parse: () => new SkeletonJson(new AtlasAttachmentLoader(atlas)).readSkeletonData(json),
    dispose() { for (const texture of ownedTextures) texture.destroy(false); for (const base of bases) base.destroy(); } };
}

function sample(data, id, animation, time, inspect = () => {}) {
  const actor = new Spine(data);
  try {
    actor.autoUpdate = false;
    actor.skeleton.setSkinByName(`sym_${id}`); actor.skeleton.setSlotsToSetupPose();
    actor.state.setAnimation(0, animation, false); actor.update(time);
    const bone = actor.skeleton.findBone(`sym_${id}`);
    const base = actor.skeleton.findSlot(`sym_${id}`), add = actor.skeleton.findSlot(`sym_${id}_add`);
    inspect({ actor, bone, base, add });
    return { x: bone.x, y: bone.y, scaleX: bone.scaleX, scaleY: bone.scaleY,
      alpha: base.color.a, addAlpha: add.color.a, addAttachment: add.getAttachment()?.name ?? null };
  } finally { actor.destroy({ children: true, texture: false, baseTexture: false }); }
}

test('all five fish replace native base and additive attachments while rank regions stay original', async () => {
  const f = await fixture();
  try {
    const originalCards = new Map([8, 9, 10, 11, 12].map(id => [id, f.atlas.findRegion(`images/sym_${id}`).texture]));
    assert.equal(f.atlas.findRegion('images/sym_6').degrees, 90, 'The captured sixth-symbol region is rotated');
    applyRegionOverrides(f.atlas, mapping, f.textures, 'winAnimations');
    const data = f.parse();
    for (const id of fishIds) {
      const texture = f.textures.get(`sym_0${id}`), region = f.atlas.findRegion(`images/sym_${id}`);
      assert.equal(region.texture, texture); assert.equal(region.degrees, 0);
      assert.equal(region.originalWidth, 160); assert.equal(region.originalHeight, 160);
      assert.equal(region.offsetX, 0); assert.equal(region.offsetY, 0);
      for (const slotName of [`sym_${id}`, `sym_${id}_add`]) {
        const attachment = data.defaultSkin.getAttachment(data.findSlot(slotName).index, `images/sym_${id}`);
        assert.equal(attachment.region.texture, texture);
        assert.equal(attachment.width, 160); assert.equal(attachment.height, 160);
        assert.deepEqual([attachment.region.u, attachment.region.v, attachment.region.u2, attachment.region.v2], [0, 0, 1, 1]);
      }
      for (const [animation, time] of [['idle', 0], ['static', 0], ['land', 0.1333], ['dimmed_land', 0.1333],
        ['dimmed', 0], ['initial_win', 0.5], ['cycle_win', 0.3333], ['micro_win', 0.3333]]) {
        sample(data, id, animation, time, ({ actor, base, add }) => {
          assert.equal(base.getAttachment().region.texture, texture, `${id}/${animation} base texture`);
          if (add.getAttachment()) assert.equal(add.getAttachment().region.texture, texture, `${id}/${animation} glow texture`);
          for (const slot of [base, add]) {
            if (slot.getAttachment()) assert.equal(slot.currentSprite.texture, texture, 'The real Spine actor uses the override');
          }
          assert.equal(typeof actor.update, 'function'); assert.equal(typeof actor.destroy, 'function');
          assert.equal(typeof actor.state.setAnimation, 'function');
        });
      }
    }
    for (const [id, texture] of originalCards) {
      for (const slotName of [`sym_${id}`, `sym_${id}_add`]) {
        const attachment = data.defaultSkin.getAttachment(data.findSlot(slotName).index, `images/sym_${id}`);
        assert.equal(attachment.region.texture, texture, `Rank ${id} must retain its captured atlas texture`);
      }
      sample(data, id, 'initial_win', 0.5, ({ base, add }) => {
        assert.equal(base.getAttachment().region.texture, texture); assert.equal(add.getAttachment().region.texture, texture);
      });
    }
  } finally { f.dispose(); }
});

test('fish region replacement preserves authored native animation behavior and skin switching', async () => {
  const f = await fixture();
  try {
    const before = f.parse(), cases = [['land', 0.1333], ['land', 0.2667], ['dimmed', 0], ['dimmed_land', 0.1333],
      ['initial_win', 0.1667], ['initial_win', 0.5], ['initial_win', 1], ['cycle_win', 0.3333], ['micro_win', 0.3333]];
    const expected = fishIds.map(id => cases.map(([animation, time]) => sample(before, id, animation, time)));
    applyRegionOverrides(f.atlas, mapping, f.textures, 'winAnimations');
    const after = f.parse();
    assert.deepEqual(after.animations.map(a => [a.name, a.duration]), before.animations.map(a => [a.name, a.duration]));
    for (let i = 0; i < fishIds.length; i++) for (let j = 0; j < cases.length; j++) {
      const [animation, time] = cases[j]; assert.deepEqual(sample(after, fishIds[i], animation, time), expected[i][j]);
    }
    assert.ok(Math.abs(expected[0][0].y + 10) < 0.001);
    assert.ok(Math.abs(expected[0][2].alpha - 149 / 255) < 0.0001);
    assert.ok(Math.abs(expected[0][5].scaleX - 1.3) < 0.001);
    assert.ok(Math.abs(expected[0][7].scaleX - 1.1) < 0.001);
    assert.equal(expected[0][8].scaleX, 1, 'Native micro wins do not add the cycle-win scale pulse');

    const actor = new Spine(after);
    try {
      for (const id of [...fishIds, 8, 3]) {
        actor.skeleton.setSkinByName(`sym_${id}`); actor.skeleton.setSlotsToSetupPose();
        actor.state.setAnimation(0, 'initial_win', false); actor.update(0.5);
        for (const suffix of ['', '_add']) {
          const attachment = actor.skeleton.findSlot(`sym_${id}${suffix}`).getAttachment();
          assert.equal(attachment.region.texture, id === 8 ? f.atlas.findRegion('images/sym_8').texture : f.textures.get(`sym_0${id}`));
        }
      }
    } finally { actor.destroy({ children: true, texture: false, baseTexture: false }); }
  } finally { f.dispose(); }
});

test('invalid override configuration fails before any atlas region is changed', () => {
  const original = {}, replacement = {}, region = { texture: original };
  const atlas = { findRegion: name => name === 'known' ? region : null }, textures = new Map([['new', replacement]]);
  assert.throws(() => applyRegionOverrides(atlas, { known: 'new', missing: 'new' }, textures, 'test'), /Missing override region test\/missing/);
  assert.equal(region.texture, original);
  assert.throws(() => applyRegionOverrides(atlas, { known: 'absent' }, textures, 'test'), /Missing override texture test\/absent/);
  assert.equal(region.texture, original);
  for (const mapping of [[], 'known', { known: 3 }, { '': 'new' }, { known: '' }]) {
    assert.throws(() => applyRegionOverrides(atlas, mapping, textures), TypeError);
  }
  applyRegionOverrides(null, undefined, null); applyRegionOverrides(null, null, null);
});
