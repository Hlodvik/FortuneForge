import { AnimatedSprite, BLEND_MODES, Rectangle, Texture } from 'pixi.js';

const COLUMNS = 8;
const ROWS = 5;
const FRAME_MS = 33;
const CLUSTER = Object.freeze([
  [480, -320, 2, 0], [-320, 0, 1.2, 50], [0, 16, .8, 100],
  [416, 96, 1.2, 150], [-224, -208, 1, 200], [128, 64, .8, 250],
  [-464, -304, 1.5, 300], [64, 176, 1.1, 350], [-304, -32, .9, 400], [0, 0, 3, 500],
].map(Object.freeze));

/** Native sprite-sheet presentation, driven exclusively by the owning scene's ticker. */
export function createFireworks(texture, {
  delay = ms => new Promise(resolve => setTimeout(resolve, ms)),
  getGeneration = () => 0,
  isCurrent = () => true,
} = {}) {
  if (!texture?.baseTexture || texture.destroyed || !texture.frame)
    throw new Error('Native fireworks require a loaded sprite-sheet texture.');
  const width = texture.frame.width / COLUMNS;
  const height = texture.frame.height / ROWS;
  if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0)
    throw new Error('Native fireworks sheet must divide into eight columns and five rows.');
  const frames = Array.from({ length: COLUMNS * ROWS }, (_, frame) => new Texture(texture.baseTexture,
    new Rectangle(texture.frame.x + frame % COLUMNS * width,
      texture.frame.y + Math.floor(frame / COLUMNS) * height, width, height)));
  const active = new Set();
  let epoch = 0;
  let destroyed = false;
  const valid = (generation, startedEpoch) => !destroyed && epoch === startedEpoch && isCurrent(generation);

  function finish(record) {
    if (!active.delete(record)) return;
    const { sprite, resolve } = record;
    if (!sprite.destroyed) {
      sprite.onComplete = null;
      sprite.stop();
      sprite.parent?.removeChild(sprite);
      sprite.destroy({ children: false, texture: false, baseTexture: false });
    }
    resolve();
  }

  async function burst(parent, { x = 0, y = 0, scale = 3, delayMs = 0 } = {}) {
    const generation = getGeneration();
    const startedEpoch = epoch;
    if (!valid(generation, startedEpoch) || parent?.destroyed) return;
    if (![x, y, scale, delayMs].every(Number.isFinite) || scale <= 0 || delayMs < 0)
      throw new Error('Invalid fireworks presentation coordinates or delay.');
    if (delayMs > 0) {
      await delay(delayMs);
      if (!valid(generation, startedEpoch) || parent?.destroyed) return;
    }
    if (!parent || typeof parent.addChild !== 'function') throw new Error('Fireworks need a presentation container.');
    await new Promise(resolve => {
      const sprite = new AnimatedSprite(frames, false);
      sprite.anchor.set(.5);
      sprite.position.set(x, y);
      sprite.scale.set(scale);
      sprite.blendMode = BLEND_MODES.ADD;
      sprite.animationSpeed = 1000 / (FRAME_MS * 60);
      sprite.loop = false;
      const record = { sprite, resolve, generation, startedEpoch };
      active.add(record);
      sprite.onComplete = () => finish(record);
      parent.addChild(sprite);
      sprite.gotoAndPlay(0);
    });
    if (!valid(generation, startedEpoch)) return;
  }

  async function cluster(parent) {
    const generation = getGeneration();
    const startedEpoch = epoch;
    if (!valid(generation, startedEpoch)) return;
    await Promise.all(CLUSTER.map(([x, y, scale, delayMs]) =>
      burst(parent, { x, y: -y, scale, delayMs })));
    if (!valid(generation, startedEpoch)) return;
  }

  function update(deltaMs) {
    if (destroyed || !Number.isFinite(deltaMs) || deltaMs < 0) return;
    for (const record of [...active]) {
      if (!valid(record.generation, record.startedEpoch) || record.sprite.destroyed) finish(record);
      else record.sprite.update(deltaMs * 60 / 1000);
    }
  }

  function clear() {
    epoch++;
    for (const record of [...active]) finish(record);
  }

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    clear();
    for (const frame of frames) frame.destroy(false);
  }

  return { burst, cluster, update, clear, destroy };
}
