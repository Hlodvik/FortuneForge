import { Container, Graphics, Point, Rectangle, SimplePlane, Sprite, Texture } from 'pixi.js';
import { createSpinCrank } from './spin-crank.mjs';
import { createBitmapNumber } from './typography.mjs';
import { CABINET_ART_SCALE as ROD_SCALE, REEL_GRID_WIDTH } from './scene-math.mjs';
import assembly from './config/cabinet-assembly.json' with { type: 'json' };
import art from './config/original-art-assets.json' with { type: 'json' };

export const CABINET_ASSEMBLY = assembly;
export const GAME_CABINET = Object.freeze({ id: 'reelRichesCabinet', ...art[assembly.imageKey] });
const SOURCE_X = assembly.sourceX, SOURCE_Y = assembly.sourceY;
const NATIVE = assembly.native, CONTROL_ART = assembly.controls;
const glassRows = SOURCE_Y.map(y => Number(y >= assembly.openingSource.top && y <= assembly.openingSource.bottom));
const clampCompression = value => Math.max(.66, Math.min(1, value));

export function withGameCabinet(manifest, assetBase, baseUrl) {
  const originalBase = new URL(`${assetBase.replace(/\/$/, '')}/`, baseUrl);
  const removed = ['uiSpinButton', 'uiSpinButtonTracer', 'jackpotPanel'];
  const spines = Object.fromEntries(Object.entries(manifest.spines ?? {}).filter(([id]) => !removed.includes(id)));
  const retainedPages = new Set(Object.values(spines).flatMap(resource => resource.pages.map(page => page.url)));
  const unusedPages = new Set(removed.flatMap(id => manifest.spines?.[id]?.pages ?? [])
    .map(page => page.url).filter(url => !retainedPages.has(url)));
  return { ...manifest, cabinet: GAME_CABINET, spines,
    images: Object.fromEntries(Object.entries(manifest.images ?? {}).filter(([, image]) => !unusedPages.has(image.url))),
    textures: { ...manifest.textures, [GAME_CABINET.id]: {
      url: new URL(`../${GAME_CABINET.path}`, originalBase).href,
      width: GAME_CABINET.width, height: GAME_CABINET.height,
      bytes: GAME_CABINET.bytes, sha256: GAME_CABINET.sha256, minification: 'trilinear',
    } },
  };
}

function interpolate(value, source, destination) {
  let segment = source.length - 2;
  for (let i = 0; i < source.length - 1; i++) if (value <= source[i + 1]) { segment = i; break; }
  const ratio = (value - source[segment]) / (source[segment + 1] - source[segment]);
  return destination[segment] + (destination[segment + 1] - destination[segment]) * ratio;
}

/** Map the accepted assembly to the existing native board; rod tails do not change game scale. */
export function cabinetGeometry(expansion = 0, panelCompression = 1, viewport = null) {
  const progress = Math.max(0, Math.min(1, expansion)), up = NATIVE.expansionUp * progress;
  const bodyTop = NATIVE.top - up;
  const bodyBottom = NATIVE.consoleTop + (NATIVE.bottom - NATIVE.consoleTop) * clampCompression(panelCompression);
  const targetX = [
    NATIVE.left - (assembly.bodySource.left - SOURCE_X[0]) * ROD_SCALE,
    NATIVE.left, NATIVE.windowLeft, NATIVE.windowRight, NATIVE.right,
    NATIVE.right + (SOURCE_X.at(-1) - assembly.bodySource.right) * ROD_SCALE,
  ];
  // Widen only the glass rows. Keep the rod, cork and round controls at their
  // original aspect ratio, blending the extra width through the frame lips.
  const deckX = [...targetX];
  deckX[2] = -REEL_GRID_WIDTH / 2;
  deckX[3] = REEL_GRID_WIDTH / 2;
  const xRows = glassRows.map(glass => glass ? targetX : deckX);
  const topJoin = bodyTop - (assembly.bodySource.top - SOURCE_Y[1]) * ROD_SCALE;
  const bottomJoin = bodyBottom + (SOURCE_Y.at(-2) - assembly.bodySource.bottom) * ROD_SCALE;
  const targetY = [
    Math.min(topJoin - (SOURCE_Y[1] - SOURCE_Y[0]) * ROD_SCALE, viewport ? viewport.top - 32 : Infinity),
    topJoin, bodyTop, NATIVE.windowTop - up, NATIVE.windowBottom, NATIVE.consoleTop, bodyBottom, bottomJoin,
    Math.max(bottomJoin + (SOURCE_Y.at(-1) - SOURCE_Y.at(-2)) * ROD_SCALE, viewport ? viewport.bottom + 32 : -Infinity),
  ];
  return {
    x: targetX, xRows, y: targetY, mirrored: false,
    opening: { x: NATIVE.windowLeft, y: NATIVE.windowTop - up,
      width: NATIVE.windowRight - NATIVE.windowLeft, height: NATIVE.windowBottom - NATIVE.windowTop + up },
    body: { x: NATIVE.left, y: bodyTop, width: NATIVE.right - NATIVE.left, height: bodyBottom - bodyTop },
    viewport: viewport ?? { left: targetX[0], top: targetY[0], right: targetX.at(-1), bottom: targetY.at(-1) },
    project(x, y) {
      const glass = interpolate(y, SOURCE_Y, glassRows);
      const edge = interpolate(x, SOURCE_X, targetX);
      const deck = interpolate(x, SOURCE_X, deckX);
      return { x: deck + (edge - deck) * glass, y: interpolate(y, SOURCE_Y, targetY) };
    },
  };
}

function projectRect(geometry, source) {
  const first = geometry.project(source.x, source.y), last = geometry.project(source.x + source.width, source.y + source.height);
  return { x: first.x, y: first.y, width: last.x - first.x, height: last.y - first.y };
}
export function cabinetControlRects(expansion = 0, panelCompression = 1) {
  const geometry = cabinetGeometry(expansion, panelCompression);
  return Object.fromEntries(Object.entries(CONTROL_ART).map(([id, source]) => [id, projectRect(geometry, source)]));
}

export function createCabinet({ textures, previewAmount } = {}) {
  const texture = textures?.get(GAME_CABINET.id);
  if (!texture) throw new Error('The original REEL RICHES cabinet could not be loaded.');
  const display = new Container(); display.name = GAME_CABINET.id;
  const artwork = new SimplePlane(texture, SOURCE_X.length, SOURCE_Y.length);
  const artMask = new Graphics(), feedback = new Graphics();
  // Cover the printed sample digits with the adjacent unprinted button surface.
  const {blankStrip, y, height} = CONTROL_ART.wagerAmount;
  const faceTexture = new Texture(texture.baseTexture, new Rectangle(blankStrip.x, y, blankStrip.width, height));
  const wagerBacking = new Sprite(faceTexture);
  const crank = createSpinCrank({ textures });
  const sample = previewAmount === undefined ? null : createBitmapNumber(previewAmount, { textures, height: 49, maxWidth: 190 });
  display.addChild(artwork, artMask, wagerBacking, feedback, crank.display); artwork.mask = artMask;
  if (sample) display.addChild(sample);
  const uvs = artwork.geometry.getBuffer('aTextureCoord');
  for (let row = 0; row < SOURCE_Y.length; row++) for (let column = 0; column < SOURCE_X.length; column++) {
    const offset = (row * SOURCE_X.length + column) * 2;
    uvs.data[offset] = SOURCE_X[column] / GAME_CABINET.width;
    uvs.data[offset + 1] = SOURCE_Y[row] / GAME_CABINET.height;
  }
  uvs.update();
  let geometry, expansion = 0, panelCompression = 1, viewport = null, pulse = 0;
  let state = { busy: false, auto: false, fast: false }, destroyed = false;
  const localRect = source => projectRect(geometry, source);
  function paintFeedback() {
    feedback.clear();
    for (const [id, active] of [['turbo', state.fast], ['auto', state.auto]]) if (active) {
      const rect = localRect(CONTROL_ART[id]);
      feedback.lineStyle(4, 0xc6fff1, .38 + Math.sin(pulse) * .16)
        .drawEllipse(rect.x + rect.width / 2, rect.y + rect.height / 2, rect.width * .46, rect.height * .46);
    }
  }
  function applyGeometry() {
    geometry = cabinetGeometry(expansion, panelCompression, viewport);
    const vertices = artwork.geometry.getBuffer('aVertexPosition');
    for (let row = 0; row < SOURCE_Y.length; row++) for (let column = 0; column < SOURCE_X.length; column++) {
      const offset = (row * SOURCE_X.length + column) * 2;
      vertices.data[offset] = geometry.xRows[row][column]; vertices.data[offset + 1] = geometry.y[row];
    }
    vertices.update();
    const hole = geometry.opening, view = geometry.viewport;
    artMask.clear().beginFill(0xffffff).drawRect(view.left - 2, view.top - 2, view.right - view.left + 4, view.bottom - view.top + 4)
      .beginHole().drawRect(hole.x, hole.y, hole.width, hole.height).endHole().endFill();
    const amount = localRect(CONTROL_ART.wagerAmount);
    wagerBacking.position.set(amount.x, amount.y);
    wagerBacking.width = amount.width; wagerBacking.height = amount.height;
    if (sample) {
      sample.setNumber(previewAmount, { height: amount.height * .76, maxWidth: amount.width * .9 });
      sample.position.set(amount.x + amount.width / 2, amount.y + amount.height / 2);
    }
    crank.setGeometry(geometry);
    paintFeedback();
  }
  function setExpansion(value) {
    const next = Math.max(0, Math.min(1, value));
    if (next === expansion) return;
    expansion = next; applyGeometry();
  }
  function nativeScreenRect(rect) {
    const a = display.toGlobal(new Point(rect.x, rect.y)), b = display.toGlobal(new Point(rect.x + rect.width, rect.y + rect.height));
    return { x: a.x, y: a.y, width: b.x - a.x, height: b.y - a.y };
  }
  const screenRect = source => nativeScreenRect(localRect(source));
  applyGeometry();
  return {
    display, setExpansion,
    get expansion() { return expansion; },
    fitControlsToViewport(width, height, bottomPadding = 8) {
      const a = display.toGlobal(new Point(0, NATIVE.consoleTop));
      const b = display.toGlobal(new Point(0, NATIVE.bottom));
      panelCompression = clampCompression((height - bottomPadding - a.y) / (b.y - a.y));
      const first = display.toLocal(new Point(0, 0)), last = display.toLocal(new Point(width, height));
      viewport = { left: first.x, top: first.y, right: last.x, bottom: last.y };
      applyGeometry();
      const auto = localRect(CONTROL_ART.auto);
      crank.fitToViewport(width, height, bottomPadding, Math.max(geometry.opening.x + geometry.opening.width, auto.x + auto.width) + 4);
    },
    setControls(next) { state = { ...state, ...next }; crank.setSpinning(state.busy); paintFeedback(); },
    update(deltaMs, reducedMotion = false) {
      crank.update(deltaMs, reducedMotion);
      if (!reducedMotion) pulse += deltaMs / 330;
      if (state.fast || state.auto) paintFeedback();
    },
    getLayout() {
      const controls = Object.fromEntries(Object.entries(CONTROL_ART).map(([id, rect]) => [id, screenRect(rect)]));
      controls.wagerAmount.fontSize = Math.min(controls.wagerAmount.height * .66, controls.wagerAmount.width * .22);
      controls.spin = crank.getHitRect(); return controls;
    },
    get diagnostics() { return { id: GAME_CABINET.id, expansion, panelCompression, opening: geometry.opening,
      borrowedGeometryRig: 'reelAreaFrame', originalFramePixelsVisible: false, mirrored: false,
      spinCrank: { ...crank.diagnostics, mirrored: false } }; },
    get bounds() { return nativeScreenRect(geometry.body); },
    destroy() {
      if (destroyed) return; destroyed = true; artwork.mask = null; crank.destroy();
      display.destroy({ children: true, texture: false, baseTexture: false });
      faceTexture.destroy(false);
    },
  };
}
