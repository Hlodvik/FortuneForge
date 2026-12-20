import { Assets, Container, Rectangle, Sprite, Texture } from 'pixi.js';

export const NUMBER_ATLAS_ID = 'originalNumberGlyphs';
// The unused currency-sign cell is deliberately excluded from displayed glyphs.
const cells = Object.freeze({ '0': 0, '1': 1, '2': 2, '3': 3, '4': 4, '5': 5,
  '6': 6, '7': 7, '8': 8, '9': 9, '.': 11, ',': 12, '×': 13, '+': 14, '−': 15, '-': 15 });
const atlases = new WeakMap();

/** Find complete glyphs even when painted extrusion extends past an equal-cell edge. */
export function numberGlyphFrames(pixels, width, height) {
  const groups = new Map();
  if (!pixels) return groups;
  const visited = new Uint8Array(width * height), queue = new Int32Array(width * height);
  for (let seed = 0; seed < visited.length; seed++) {
    if (visited[seed] || pixels[seed * 4 + 3] < 20) continue;
    let head = 0, tail = 1, left = width, top = height, right = -1, bottom = -1;
    visited[seed] = 1; queue[0] = seed;
    const add = index => {
      if (!visited[index] && pixels[index * 4 + 3] >= 20) { visited[index] = 1; queue[tail++] = index; }
    };
    while (head < tail) {
      const pixel = queue[head++], x = pixel % width, y = Math.floor(pixel / width);
      left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y);
      if (x) add(pixel - 1); if (x + 1 < width) add(pixel + 1);
      if (y) add(pixel - width); if (y + 1 < height) add(pixel + width);
    }
    const column = Math.max(0, Math.min(3, Math.floor((left + right) / 2 * 4 / width)));
    const row = Math.max(0, Math.min(3, Math.floor((top + bottom) / 2 * 4 / height))), index = row * 4 + column;
    if (tail > (groups.get(index)?.pixels ?? 0)) groups.set(index,
      { x: left, y: top, width: right - left + 1, height: bottom - top + 1, pixels: tail });
  }
  return groups;
}

export function formatAmount(minor) {
  return new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    .format((Number.isFinite(minor) ? minor : 0) / 100);
}
export function formatMultiplier(value) {
  return new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(value);
}
function glyphAtlas(texture) {
  const base = texture.baseTexture;
  if (atlases.has(base)) return atlases.get(base);
  const width = base.width, height = base.height;
  if (!(width > 0 && height > 0)) throw new Error('Number artwork must have positive dimensions.');
  const canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  context.drawImage(base.resource.source, 0, 0);
  let pixels;
  try { pixels = context.getImageData(0, 0, width, height).data; }
  catch { /* A cross-origin display can retain full-cell metrics without reading pixels. */ }
  const frames = numberGlyphFrames(pixels, width, height);
  const glyphs = new Map();
  for (const [char, index] of Object.entries(cells)) {
    const column = index % 4, row = Math.floor(index / 4);
    const cellX = Math.round(column * width / 4), cellY = Math.round(row * height / 4);
    const cw = Math.round((column + 1) * width / 4) - cellX, ch = Math.round((row + 1) * height / 4) - cellY;
    const bounds = frames.get(index), frame = bounds
      ? new Rectangle(bounds.x, bounds.y, bounds.width, bounds.height) : new Rectangle(cellX, cellY, cw, ch);
    glyphs.set(char, { frame, top: frame.y - cellY, texture: new Texture(base, frame) });
  }
  const digits = [...'0123456789'].map(char => glyphs.get(char));
  const digitTop = Math.min(...digits.map(item => item.top));
  const digitBottom = Math.max(...digits.map(item => item.top + item.frame.height));
  const result = { width, height, glyphs, digitTop, digitHeight: digitBottom - digitTop };
  atlases.set(base, result); return result;
}
function numberLayout(atlas, value, height) {
  const text = String(value), scale = height / atlas.digitHeight, gap = height * .045;
  let advance = 0;
  const glyphs = [...text].map(char => {
    const glyph = atlas.glyphs.get(char);
    if (!glyph) throw new TypeError(`Unsupported number artwork glyph ${char}`);
    const width = glyph.frame.width * scale, glyphHeight = glyph.frame.height * scale;
    let y = (glyph.top - atlas.digitTop) * scale;
    if (char === '.') y = height - glyphHeight;
    else if (char === ',') y = height - glyphHeight * .78;
    else if (['×', '+', '−', '-'].includes(char)) y = height * .52 - glyphHeight / 2;
    const result = { glyph, x: advance, y, width, height: glyphHeight };
    advance += width + gap; return result;
  });
  return { glyphs, width: Math.max(0, advance - (glyphs.length ? gap : 0)), height };
}

/** The same original glyph artwork is used by counters, prize values and the HTML HUD. */
export function createBitmapNumber(value, { textures, height = 84, maxWidth = Infinity, scale = 1, align = 'center' } = {}) {
  const texture = textures?.get(NUMBER_ATLAS_ID);
  if (!texture) throw new Error('The original number artwork is missing.');
  const atlas = glyphAtlas(texture), display = new Container();
  let current = String(value), options = { height, maxWidth, scale, align };
  function setNumber(next = current, changes = {}) {
    current = String(next); options = { ...options, ...changes };
    for (const child of display.removeChildren()) child.destroy({ texture: false, baseTexture: false });
    const layout = numberLayout(atlas, current, options.height);
    for (const item of layout.glyphs) {
      const sprite = new Sprite(item.glyph.texture);
      sprite.position.set(item.x, item.y - options.height / 2); sprite.width = item.width; sprite.height = item.height;
      display.addChild(sprite);
    }
    display.pivot.x = options.align === 'center' ? layout.width / 2 : options.align === 'right' ? layout.width : 0;
    display.scale.set(Math.min(options.scale, options.maxWidth / (layout.width || 1)));
    return display;
  }
  display.setNumber = setNumber;
  Object.defineProperty(display, 'text', { get: () => current, set: value => setNumber(value) });
  setNumber(); return display;
}

export function drawBitmapNumber(context, value, { textures, x = 0, y = 0, width, height } = {}) {
  const texture = textures?.get(NUMBER_ATLAS_ID);
  if (!texture || !(width > 0 && height > 0)) throw new Error('Original numeric artwork needs a texture and positive target bounds.');
  const atlas = glyphAtlas(texture), layout = numberLayout(atlas, value, height);
  const fit = Math.min(1, width / (layout.width || 1));
  const left = x + (width - layout.width * fit) / 2, top = y + (height - height * fit) / 2;
  const source = texture.baseTexture.resource.source;
  for (const item of layout.glyphs) {
    const frame = item.glyph.frame;
    context.drawImage(source, frame.x, frame.y, frame.width, frame.height,
      left + item.x * fit, top + item.y * fit, item.width * fit, item.height * fit);
  }
}

export function createDomNumberRenderer(manifest) {
  const descriptor = manifest.textures?.[NUMBER_ATLAS_ID];
  if (!descriptor?.url) throw new Error('The original number artwork URL is missing.');
  const entries = new Map(); let atlas, destroyed = false;
  function render(element, value, options = {}) {
    if (destroyed) return;
    const text = String(value);
    if (text.includes('$')) throw new TypeError('Currency signs are not part of this game display.');
    entries.set(element, { text, options }); element.classList.add('rr-bitmap-number');
    element.setAttribute('aria-label', text);
    if (!atlas) { element.textContent = text; return; }
    const height = options.height ?? Math.max(8, Number.parseFloat(getComputedStyle(element).fontSize) || 18);
    const layout = numberLayout(atlas, text, height), scale = Math.min(1, (options.maxWidth ?? Infinity) / (layout.width || 1));
    const spoken = document.createElement('span'); spoken.className = 'acpc-sr-only'; spoken.textContent = text;
    const run = document.createElement('span'); run.className = 'rr-bitmap-run'; run.setAttribute('aria-hidden', 'true');
    Object.assign(run.style, { position: 'relative', display: 'inline-block', width: `${layout.width * scale}px`,
      height: `${height * scale}px`, verticalAlign: 'middle', pointerEvents: 'none' });
    for (const item of layout.glyphs) {
      const glyph = document.createElement('span'); glyph.className = 'rr-bitmap-glyph';
      const pixelScale = item.width * scale / item.glyph.frame.width;
      Object.assign(glyph.style, { position: 'absolute', display: 'block', left: `${item.x * scale}px`, top: `${item.y * scale}px`,
        width: `${item.width * scale}px`, height: `${item.height * scale}px`,
        backgroundImage: `url(${JSON.stringify(descriptor.url)})`, backgroundRepeat: 'no-repeat',
        backgroundSize: `${atlas.width * pixelScale}px ${atlas.height * pixelScale}px`,
        backgroundPosition: `${-item.glyph.frame.x * pixelScale}px ${-item.glyph.frame.y * pixelScale}px` });
      run.appendChild(glyph);
    }
    element.replaceChildren(spoken, run);
  }
  const ready = Assets.load(descriptor.url).then(texture => {
    if (destroyed) return;
    atlas = glyphAtlas(texture);
    for (const [element, entry] of entries) render(element, entry.text, entry.options);
  });
  // Native scene loading reports the same asset failure; keep any pending numeric text readable.
  void ready.catch(() => {});
  return { render, ready,
    refresh(element, options) { const entry = entries.get(element); if (entry) render(element, entry.text, options ?? entry.options); },
    forgetWithin(parent) { for (const element of entries.keys()) if (parent.contains(element)) entries.delete(element); },
    destroy() { destroyed = true; entries.clear(); } };
}
