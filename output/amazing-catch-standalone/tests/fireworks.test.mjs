import assert from 'node:assert/strict';
import test from 'node:test';
import { BaseTexture, Container, Texture } from 'pixi.js';
import { createFireworks } from '../src/fireworks.mjs';

function setup(options) {
  const base = BaseTexture.fromBuffer(new Uint8Array(80 * 50 * 4), 80, 50);
  const texture = new Texture(base);
  const parent = new Container();
  const fireworks = createFireworks(texture, options);
  const cleanup = () => { fireworks.destroy(); parent.destroy({ children: true }); texture.destroy(true); };
  return { base, texture, parent, fireworks, cleanup };
}

test('native fireworks advance at 33ms per frame and complete one 40-frame loop', async () => {
  const scene = setup();
  try {
    const completion = scene.fireworks.burst(scene.parent, { x: 20, y: -30 });
    const sprite = scene.parent.children[0];
    assert.equal(sprite.autoUpdate, false);
    assert.equal(sprite.totalFrames, 40);
    assert.equal(sprite.texture.frame.width, 10);
    assert.equal(sprite.texture.frame.height, 10);
    assert.equal(sprite.anchor.x, .5);
    assert.equal(sprite.scale.x, 3);
    scene.fireworks.update(33);
    assert.equal(sprite.currentFrame, 1);
    scene.fireworks.update(33 * 39 + 1);
    await completion;
    assert.equal(scene.parent.children.length, 0);
    assert.equal(sprite.destroyed, true);
    assert.equal(scene.base.destroyed, false);
  } finally { scene.cleanup(); }
});

test('cluster preserves authored delays and converts native upward Y coordinates', async () => {
  const delays = [];
  const scene = setup({ delay: async ms => { delays.push(ms); } });
  try {
    const completion = scene.fireworks.cluster(scene.parent);
    await Promise.resolve();
    await Promise.resolve();
    assert.deepEqual(delays, [50, 100, 150, 200, 250, 300, 350, 400, 500]);
    assert.equal(scene.parent.children.length, 10);
    const first = scene.parent.children[0];
    assert.deepEqual([first.x, first.y, first.scale.x], [480, 320, 2]);
    scene.fireworks.update(1321);
    await completion;
    assert.equal(scene.parent.children.length, 0);
  } finally { scene.cleanup(); }
});

test('generation changes finish active effects without touching the shared texture', async () => {
  let generation = 1;
  const scene = setup({ getGeneration: () => generation, isCurrent: value => value === generation });
  try {
    const completion = scene.fireworks.burst(scene.parent);
    generation++;
    scene.fireworks.update(1);
    await completion;
    assert.equal(scene.parent.children.length, 0);
    scene.fireworks.destroy();
    assert.equal(scene.texture.destroyed, false);
    assert.equal(scene.base.destroyed, false);
  } finally { scene.cleanup(); }
});

test('clear prevents delayed effects from appearing after cancellation', async () => {
  let release;
  const scene = setup({ delay: () => new Promise(resolve => { release = resolve; }) });
  try {
    const completion = scene.fireworks.burst(scene.parent, { delayMs: 500 });
    scene.fireworks.clear();
    release();
    await completion;
    assert.equal(scene.parent.children.length, 0);
    scene.fireworks.destroy();
    await scene.fireworks.burst(scene.parent);
    assert.equal(scene.parent.children.length, 0);
  } finally { scene.cleanup(); }
});
