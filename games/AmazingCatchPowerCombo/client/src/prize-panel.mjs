import { Container, Graphics, SimplePlane, Text } from 'pixi.js';
import { NAMED_PRIZES } from '../../shared/contract.mjs';
import { createBitmapNumber, formatAmount } from './typography.mjs';

export const PRIZE_IDS = Object.freeze(Object.keys(NAMED_PRIZES));
export function prizeLabel(id) {
  if (!PRIZE_IDS.includes(id)) throw new TypeError(`Unknown prize ${id}`);
  return id.toUpperCase();
}

const colors = Object.freeze({ edge: 0x9c6b2c, brass: 0xf3d28c, dark: 0x072c30,
  inset: 0x12464a, text: 0xfff4d5, glow: 0xffe6a8 });
const text = (value, size, fill = colors.text) => {
  const item = new Text(value, { fontFamily: 'Georgia, Times New Roman, serif', fontSize: size,
    fontWeight: '900', fontStyle: 'italic', fill, align: 'center', letterSpacing: 1,
    stroke: 0x06272d, strokeThickness: 2, dropShadow: true, dropShadowColor: 0x001215,
    dropShadowBlur: 2, dropShadowDistance: 2 });
  item.anchor.set(.5); return item;
};
function fitText(item, maxWidth) {
  item.scale.set(1);
  if (item.width > maxWidth) item.scale.set(maxWidth / item.width);
}
const SOURCE_ROWS = Object.freeze([0, 35, 130, 255, 590, 724]);
const pad = box => ({ x: box.x + box.width * .10, y: box.y + box.height * .10,
  width: box.width * .80, height: box.height * .80 });
export function prizePanelGeometry(orientation, sourceWidth = 2172, sourceHeight = 724) {
  const custom = orientation && typeof orientation === 'object', portrait = orientation === 'portrait';
  const width = custom ? orientation.width : portrait ? 334 : 764;
  const height = custom ? orientation.height : portrait ? 230 : 268;
  if (![width, height].every(value => Number.isFinite(value) && value > 0)) throw new TypeError('Invalid prize-card dimensions');
  const scale = width / sourceWidth, top = 35 * scale;
  const bridge = (255 - 130) * scale, bottom = (sourceHeight - 590) * scale;
  const available = height - top - bridge - bottom;
  if (!(available > 0)) throw new TypeError('Prize card is too short for its bronze frame');
  const header = custom ? Math.min(42, Math.max(16, height * .24), available * .46) : portrait ? 42 : 50;
  const rows = [0, top, top + header, top + header + bridge, height - bottom, height];
  return { width, height, rows,
    header: pad({ x: -width / 2 + 360 * scale, y: -height / 2 + rows[1],
      width: (1790 - 360) * scale, height: rows[2] - rows[1] }),
    amount: pad({ x: -width / 2 + 180 * scale, y: -height / 2 + rows[3],
      width: (1990 - 180) * scale, height: rows[4] - rows[3] }) };
}
export function fitPrizeContent(item, box) {
  item.scale.set(1);
  const bounds = item.getLocalBounds();
  const scale = Math.min(1, box.width / (bounds.width || 1), box.height / (bounds.height || 1));
  item.scale.set(scale);
  item.position.set(box.x + box.width / 2 - (bounds.x + bounds.width / 2 - item.pivot.x) * scale,
    box.y + box.height / 2 - (bounds.y + bounds.height / 2 - item.pivot.y) * scale);
}
function panelShape(graphics, width, height, radius = 24) {
  graphics.clear().lineStyle(5, colors.edge).beginFill(colors.dark)
    .drawRoundedRect(-width / 2, -height / 2, width, height, radius).endFill();
  graphics.lineStyle(2, colors.brass, .9)
    .drawRoundedRect(-width / 2 + 7, -height / 2 + 7, width - 14, height - 14, Math.max(5, radius - 5));
  graphics.lineStyle(1, 0x398183, .65)
    .drawRoundedRect(-width / 2 + 15, -height / 2 + 15, width - 30, height - 30, Math.max(4, radius - 10));
}

/** Original three-tier display. All amounts are display projections of server prize settings. */
export function createPrizePanel({ textures } = {}) {
  const display = new Container(), cards = new Map();
  const frame = textures?.get('originalPrizeFrame');
  if (!frame) throw new Error('The original REEL RICHES prize-frame artwork is missing.');
  let configuredPrizes = null, wager = 0, orientation = 'landscape';
  for (const id of PRIZE_IDS) {
    const card = new Container(), back = new SimplePlane(frame, 2, SOURCE_ROWS.length), glow = new Graphics();
    const label = text(prizeLabel(id), 42, colors.brass), amount = createBitmapNumber('', { textures, height: 68 });
    card.addChild(back, glow, label, amount); display.addChild(card);
    cards.set(id, { card, back, glow, label, amount, elapsed: 0, phase: null, width: 0, geometry: null });
  }
  function layout(next = orientation) {
    const custom = next && typeof next === 'object' && Array.isArray(next.cards);
    if (custom ? next.cards.length !== PRIZE_IDS.length : !['landscape', 'portrait'].includes(next)) throw new TypeError('Invalid prize-panel layout');
    orientation = custom ? { cards: next.cards.map(card => ({ ...card })) } : next;
    const portrait = next === 'portrait';
    for (const [index, id] of PRIZE_IDS.entries()) {
      const box = custom ? next.cards[index] : null;
      if (box && ![box.x, box.y].every(Number.isFinite)) throw new TypeError('Invalid prize-card position');
      const geometry = prizePanelGeometry(box ?? next, frame.width, frame.height);
      const { width, height } = geometry;
      const item = cards.get(id); item.width = width; item.geometry = geometry;
      item.card.position.set(box ? box.x : portrait ? (index - 1) * 350 : 9, box ? box.y : portrait ? -55 : 266 - index * 286);
      item.card.scale.set(1);
      const vertices = item.back.geometry.getBuffer('aVertexPosition');
      const uvs = item.back.geometry.getBuffer('aTextureCoord');
      for (let row = 0; row < SOURCE_ROWS.length; row++) for (let column = 0; column < 2; column++) {
        const index = (row * 2 + column) * 2;
        vertices.data[index] = column * width - width / 2; vertices.data[index + 1] = geometry.rows[row] - height / 2;
        uvs.data[index] = column; uvs.data[index + 1] = SOURCE_ROWS[row] / frame.height;
      }
      vertices.update(); uvs.update();
      item.glow.clear().lineStyle(7, colors.glow).drawRoundedRect(-width / 2 + 4, -height / 2 + 4, width - 8, height - 8, 22);
      item.glow.alpha = 0;
      item.label.style.fontSize = custom || portrait ? 28 : 32;
      item.amount.setNumber(undefined, { height: geometry.amount.height, maxWidth: geometry.amount.width });
      fitPrizeContent(item.label, geometry.header); fitPrizeContent(item.amount, geometry.amount);
    }
  }
  function setValues(prizes, wagerMinor = wager) {
    if (prizes !== undefined) {
      if (!prizes || PRIZE_IDS.some(id => !Number.isFinite(prizes[id]) || prizes[id] <= 0)) throw new TypeError('Invalid server prize settings');
      configuredPrizes = Object.fromEntries(PRIZE_IDS.map(id => [id, prizes[id]]));
    }
    if (!Number.isSafeInteger(wagerMinor) || wagerMinor <= 0) throw new TypeError('Invalid displayed wager');
    wager = wagerMinor;
    for (const [id, item] of cards) {
      item.amount.setNumber(configuredPrizes ? formatAmount(Math.round(configuredPrizes[id] * wager)) : '',
        { height: item.geometry.amount.height, maxWidth: item.geometry.amount.width });
      fitPrizeContent(item.amount, item.geometry.amount);
    }
  }
  function cue(id, phase) {
    const item = cards.get(id);
    if (!item || !['attention', 'win'].includes(phase)) throw new TypeError('Invalid prize cue');
    item.phase = phase; item.elapsed = 0;
  }
  function tick(deltaMs, reducedMotion = false) {
    for (const item of cards.values()) {
      if (!item.phase) continue;
      item.elapsed += Math.max(0, deltaMs);
      const duration = item.phase === 'win' ? 2000 : 900;
      const progress = Math.min(1, item.elapsed / duration), strength = Math.sin(Math.PI * progress);
      item.glow.alpha = strength * (item.phase === 'win' ? .95 : .55);
      item.card.scale.set(reducedMotion ? 1 : 1 + strength * (item.phase === 'win' ? .035 : .012));
      if (progress === 1) { item.phase = null; item.card.scale.set(1); item.glow.alpha = 0; }
    }
  }
  layout();
  return { display, layout, setValues, cue, tick,
    destroy() { display.destroy({ children: true, texture: false, baseTexture: false }); } };
}

/** Compact badge leaves the prize fish artwork visible behind its tier name. */
export function createPrizeLabel(id, { width = 132, height = 42 } = {}) {
  const display = new Container(), back = new Graphics(), label = text(prizeLabel(id), height * .59, colors.brass);
  panelShape(back, width, height, 10); fitText(label, width - 18);
  display.addChild(back, label); return display;
}
