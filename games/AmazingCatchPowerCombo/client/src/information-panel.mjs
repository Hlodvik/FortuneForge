import { Container, Text } from 'pixi.js';
import { CATCH_FEATURES } from './language.mjs';

const GUIDE_PAGES = Object.freeze([
  ...Object.entries(CATCH_FEATURES).map(([id, {title, art, guide}]) => ({id, title, icon: art, message: guide})),
  { id: 'rod', title: 'ROD COLLECTOR', icon: 'originalFishingRod',
    message: 'A rod collects prize fish\non the same spin.' },
]);
const CYCLE_MS = 30000;
const FADE_MS = 500;
export const INFORMATION_PANEL_SIZE = Object.freeze({ width: 640, height: 320 });
const FRAME_SIZE = Object.freeze({ width: 1774, height: 887 });
const SAFE_SOURCE = Object.freeze({
  header: Object.freeze({ x: 420, y: 130, width: 940, height: 65 }),
  body: Object.freeze({ x: 260, y: 290, width: 1270, height: 335 }),
});

/** Package-owned rotating guide; presents rules without determining an award. */
export function createInformationPanel({ native, textureId = 'originalInformationFrame',
  width = INFORMATION_PANEL_SIZE.width, height = INFORMATION_PANEL_SIZE.height } = {}) {
  if (!native?.sprite || !(width > 0) || !(height > 0)) throw new TypeError('Original information-panel resources and positive dimensions are required');
  const display = new Container(), labels = [];
  display.name = 'reel-riches-catch-guide';
  const frame = native.sprite(textureId); frame.width = width; frame.height = height;
  display.addChild(frame);
  function label(value, size, color = 0xfff2cc, body = false) {
    const item = new Text(value, { fontFamily: 'Georgia, Times New Roman, serif',
      fontSize: size, fontWeight: body ? '700' : '900', fontStyle: body ? 'normal' : 'italic',
      fill: [0xfffce7, color, 0xfff7dc, body ? 0xe5d4b2 : 0xd1b074],
      fillGradientStops: [0, .36, .58, 1], fillGradientType: 0,
      stroke: body ? 0x154349 : 0xc2984b,
      strokeThickness: Math.max(1, size * (body ? .045 : .055)), lineJoin: 'round',
      padding: 2, dropShadow: true, dropShadowColor: 0x07383e,
      dropShadowAlpha: body ? .6 : .95, dropShadowBlur: body ? .5 : .8,
      dropShadowAngle: Math.PI / 2, dropShadowDistance: Math.max(1, size * (body ? .05 : .09)) });
    item.resolution = Math.min(2, globalThis.devicePixelRatio || 1);
    labels.push(item); return item;
  }
  function safeRect(source, insetX, insetY) {
    const rect = { x: -width / 2 + source.x / FRAME_SIZE.width * width,
      y: -height / 2 + source.y / FRAME_SIZE.height * height,
      width: source.width / FRAME_SIZE.width * width, height: source.height / FRAME_SIZE.height * height };
    rect.x += insetX; rect.y += insetY; rect.width -= insetX * 2; rect.height -= insetY * 2;
    return rect;
  }
  const headerArea = safeRect(SAFE_SOURCE.header, width * .008, height * .004);
  const bodyArea = safeRect(SAFE_SOURCE.body, width * .012, height * .022);
  function fitInside(item, rect, align = 'left') {
    item.scale.set(1);
    const bounds = item.getLocalBounds();
    const fit = Math.min(1, rect.width / Math.max(1, bounds.width), rect.height / Math.max(1, bounds.height));
    item.scale.set(fit);
    item.position.set(rect.x - bounds.x * fit + (align === 'center' ? (rect.width - bounds.width * fit) / 2 : 0),
      rect.y - bounds.y * fit + (rect.height - bounds.height * fit) / 2);
  }
  const heading = label('CATCH GUIDE', headerArea.height * .90, 0xffdc96);
  fitInside(heading, headerArea, 'center'); display.addChild(heading);
  const pages = GUIDE_PAGES.map(page => {
    const content = new Container(), icon = new Container();
    content.name = `catch-guide-${page.id}`;
    content.addChild(icon);
    const iconArea = { x: bodyArea.x, y: bodyArea.y, width: bodyArea.width * .25, height: bodyArea.height };
    icon.addChild(native.sprite(page.icon));
    fitInside(icon, iconArea, 'center');
    const textArea = { x: bodyArea.x + bodyArea.width * .29, y: bodyArea.y,
      width: bodyArea.width * .71, height: bodyArea.height };
    const title = label(page.title, bodyArea.height * .265, 0xffdda0);
    fitInside(title, { ...textArea, height: bodyArea.height * .31 });
    const body = label(page.message, bodyArea.height * .235, 0xfff2cc, true);
    body.style.lineHeight = bodyArea.height * .27;
    fitInside(body, { ...textArea, y: textArea.y + bodyArea.height * .36, height: bodyArea.height * .64 });
    content.addChild(title, body); content.visible = false; display.addChild(content);
    return content;
  });
  let elapsed = 0, reducedMotion = false, paused = false, pageIndex = 0;
  function paint() {
    const pageMs = CYCLE_MS / pages.length;
    pageIndex = Math.floor(elapsed / pageMs) % pages.length;
    const within = elapsed % pageMs;
    const fade = reducedMotion ? 0 : Math.max(0, Math.min(1, (within - (pageMs - FADE_MS)) / FADE_MS));
    const next = (pageIndex + 1) % pages.length;
    for (let index = 0; index < pages.length; index++) {
      pages[index].visible = index === pageIndex || fade > 0 && index === next;
      pages[index].alpha = index === pageIndex ? 1 - fade : index === next ? fade : 0;
    }
  }
  display.update = deltaMs => {
    if (display.destroyed) return;
    if (!paused) elapsed = (elapsed + Math.max(0, Number.isFinite(deltaMs) ? deltaMs : 0)) % CYCLE_MS;
    paint();
  };
  display.setControls = controls => {
    if (display.destroyed) return;
    if (controls?.reducedMotion !== undefined) reducedMotion = Boolean(controls.reducedMotion);
    if (controls?.paused !== undefined) paused = Boolean(controls.paused);
    paint();
  };
  Object.defineProperty(display, 'diagnostics', { get: () => ({ frame: textureId,
    page: GUIDE_PAGES[pageIndex].id, cycleMs: CYCLE_MS, reducedMotion, originalArtwork: true,
    intrinsic: { width, height }, safeAreas: { header: headerArea, body: bodyArea } }) });
  display.destroy = options => {
    if (display.destroyed) return;
    for (const item of labels) if (!item.destroyed) item.destroy({ texture: true, baseTexture: true });
    Container.prototype.destroy.call(display, { ...options, children: true, texture: false, baseTexture: false });
  };
  paint(); return display;
}
