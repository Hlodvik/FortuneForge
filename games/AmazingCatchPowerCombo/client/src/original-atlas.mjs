import { MIPMAP_MODES, SCALE_MODES, Texture } from 'pixi.js';
import { describeOriginalBitmap, describeOriginalRegion, drawOriginalBitmap, drawOriginalRegion } from './original-fx.mjs';
import { drawBitmapNumber } from './typography.mjs';

function canvas(width, height) {
  const result = document.createElement('canvas'); result.width = width; result.height = height;
  return result;
}
export function drawOriginalArtwork(context, textures, id, x, y, width, height) {
  const texture = textures.get(id), source = texture?.baseTexture?.resource?.source;
  if (!texture || !source) throw new Error(`Original source artwork is missing: ${id}`);
  const frame = texture.frame;
  context.drawImage(source, frame.x, frame.y, frame.width, frame.height, x, y, width, height);
}
export function createOriginalBitmap(id, descriptor, textures, registry) {
  const description = describeOriginalBitmap(id), output = canvas(descriptor.width, descriptor.height);
  const context = output.getContext('2d');
  drawOriginalBitmap(context, { id, width: output.width, height: output.height,
    drawNumber: (value, x, y, width, height) => drawBitmapNumber(context, value, { textures, x, y, width, height }),
    drawArtwork: (...args) => drawOriginalArtwork(context, textures, ...args) });
  const texture = Texture.from(output);
  texture.baseTexture.setStyle(SCALE_MODES.LINEAR, MIPMAP_MODES.ON);
  registry.push({ bitmapId: id, ...description }); return texture;
}

/** Atlas geometry is retained; this parser never reads the captured page pixels. */
export function parseAtlasRegions(text) {
  const pages = []; let page, region, pageStart = true;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) { pageStart = true; region = null; continue; }
    const separator = line.indexOf(':');
    if (separator === -1) {
      if (!page || pageStart) { page = { name: line, regions: [] }; pages.push(page); }
      else { region = { name: line, rotation: 0 }; page.regions.push(region); }
      pageStart = false; continue;
    }
    const key = line.slice(0, separator), values = line.slice(separator + 1).split(',').map(Number);
    if (key === 'size' && !region) [page.width, page.height] = values;
    if (!region) continue;
    if (key === 'bounds') [region.x, region.y, region.width, region.height] = values;
    if (key === 'xy') [region.x, region.y] = values;
    if (key === 'size') [region.width, region.height] = values;
    if (key === 'rotate') region.rotation = line.slice(separator + 1).trim() === 'true' ? 90 : values[0] || 0;
  }
  for (const item of pages) {
    if (!(item.width > 0 && item.height > 0)) throw new Error(`Atlas page has no dimensions: ${item.name}`);
    for (const part of item.regions) if (!(part.width > 0 && part.height > 0)) throw new Error(`Atlas region has no dimensions: ${part.name}`);
  }
  return pages;
}
/** New artwork owns its palette; retained opacity curves still dim and fade it. */
export function neutralizeNativeSlotRgb(json) {
  const white = value => typeof value === 'string' ? `ffffff${value.length === 8 ? value.slice(6) : ''}` : value;
  for (const slot of json.slots ?? []) {
    if (slot.color) slot.color = white(slot.color);
    if (slot.dark) slot.dark = '000000';
  }
  for (const animation of Object.values(json.animations ?? {})) {
    for (const slot of Object.values(animation.slots ?? {})) {
      for (const key of ['rgba', 'rgb', 'color', 'rgba2', 'rgb2', 'twoColor']) {
        for (const frame of slot[key] ?? []) {
          if (frame.color) frame.color = white(frame.color);
          if (frame.light) frame.light = white(frame.light);
          if (frame.dark) frame.dark = '000000';
        }
      }
    }
  }
  return json;
}
export function describeAtlasReplacement(spineId, regionName, manifest) {
  const replacement = manifest.regionOverrides?.[spineId]?.[regionName];
  if (replacement) return { origin: 'original-generated-art', role: 'replacement atlas region', replacementTexture: replacement,
    retained: 'native timing, mesh and attachment geometry' };
  if (manifest.originalArtwork?.decoratedSymbols?.includes(spineId)) return {
    origin: 'original-generated-art', role: 'native slot suppressed; single original symbol sprite',
    source: 'client/src/original-symbols.mjs', retained: 'native animation clock and main-bone motion' };
  if (spineId === 'reelAreaFrame') return { origin: 'geometry-only', role: 'invisible cabinet attachment anchor',
    source: 'client/src/cabinet.mjs', retained: 'native attachment geometry and feature timing' };
  if (spineId === 'treasureChest') return { origin: 'retained-hidden-geometry', role: 'non-rendering collection clock; no container artwork',
    source: 'client/src/collection-clock.mjs', retained: 'native clip clock and collection/activation choreography' };
  return describeOriginalRegion(spineId, regionName);
}
export function createOriginalAtlasPages(spineId, atlasText, textures, manifest, registry) {
  const pages = new Map(), scratch = canvas(1, 1);
  for (const page of parseAtlasRegions(atlasText)) {
    const output = canvas(page.width, page.height), target = output.getContext('2d');
    for (const part of page.regions) {
      const description = describeAtlasReplacement(spineId, part.name, manifest);
      registry.push({ spineId, regionName: part.name, ...description });
      if (description.origin !== 'original-code-art') continue;
      scratch.width = part.width; scratch.height = part.height;
      const context = scratch.getContext('2d');
      drawOriginalRegion(context, { spineId, regionName: part.name, width: part.width, height: part.height,
        drawNumber: (value, x, y, width, height) => drawBitmapNumber(context, value, { textures, x, y, width, height }),
        drawArtwork: (...args) => drawOriginalArtwork(context, textures, ...args) });
      target.save();
      if (part.rotation === 90) { target.translate(part.x + part.height, part.y); target.rotate(Math.PI / 2); }
      else if (part.rotation === 180) { target.translate(part.x + part.width, part.y + part.height); target.rotate(Math.PI); }
      else if (part.rotation === 270) { target.translate(part.x, part.y + part.width); target.rotate(Math.PI * 1.5); }
      else if (part.rotation === 0) target.translate(part.x, part.y);
      else throw new Error(`Unsupported atlas packing rotation ${part.rotation}`);
      target.drawImage(scratch, 0, 0); target.restore();
    }
    const texture = Texture.from(output);
    texture.baseTexture.setStyle(SCALE_MODES.LINEAR, MIPMAP_MODES.ON); pages.set(page.name, texture);
  }
  return pages;
}
