import { Container, Graphics, Point, Rectangle, SimplePlane, Sprite, Text, Texture } from 'pixi.js';
import assembly from './config/cabinet-assembly.json' with { type: 'json' };
import { CABINET_ART_SCALE as gripScale } from './scene-math.mjs';
import { ENGLISH } from './language.mjs';

const spec = assembly.crank, TAU = Math.PI * 2;

/** Cosmetic top-down winding around the reel's horizontal axle. */
export function createSpinCrank({ textures } = {}) {
  const texture = textures?.get(spec.textureId);
  if (!texture) throw new Error('The original fishing-reel crank is missing.');
  const display = new Container(), rotor = new Container();
  display.name = 'reel-riches-spin-crank'; display.addChild(rotor);
  const bar = new SimplePlane(texture, 2, spec.barRows.length);
  const label = new Text(ENGLISH.ui_spin.toUpperCase(), {
    fontFamily: 'Georgia, Times New Roman, serif', fontWeight: '900', fontStyle: 'italic', fontSize: 100,
    letterSpacing: 2, fill: [0xfffce6, 0xffe392, 0xffb637, 0xffedac], fillGradientStops: [0, .44, .62, 1],
    stroke: 0x04252a, strokeThickness: 12, lineJoin: 'round', padding: 5,
    dropShadow: true, dropShadowColor: 0x001316, dropShadowAlpha: .85, dropShadowDistance: 7, dropShadowBlur: 4,
  });
  label.anchor.set(.5);
  const labelWidth = label.width;
  rotor.addChild(label, bar);
  const frames = [], handles = spec.grips.map(item => {
    const frame = new Texture(texture.baseTexture, new Rectangle(item.frame.x, item.frame.y, item.frame.width, item.frame.height));
    frames.push(frame);
    const holder = new Container(), sprite = new Sprite(frame), mask = new Graphics();
    sprite.pivot.set(item.spindle.x - item.frame.x, item.spindle.y - item.frame.y);
    mask.beginFill(0xffffff)
      .drawRect(10, item.frame.y - item.spindle.y, item.frame.width - (item.spindle.x - item.frame.x) - 10, item.frame.height)
      .drawRect(item.frame.x - item.spindle.x, -19, item.spindle.x - item.frame.x + 14, 38).endFill();
    holder.addChild(sprite, mask); sprite.mask = mask; rotor.addChild(holder);
    return { ...item, holder, x: 0, y: 0 };
  });
  let geometry, size = 1, bounds, viewport, minimumHitX = 0;
  let busy = false, moving = false, turns = 0, stopAt = 0;

  function paint() {
    if (!geometry) return;
    const angle = turns * TAU, cosine = Math.cos(angle), sine = Math.sin(angle);
    const positions = bar.geometry.getBuffer('aVertexPosition'), uvs = bar.geometry.getBuffer('aTextureCoord');
    for (let row = 0; row < spec.barRows.length; row++) for (let column = 0; column < 2; column++) {
      const sx = spec.barCenters[row] + (column ? 1 : -1) * spec.barHalfWidth, sy = spec.barRows[row];
      const point = geometry.project(sx, sy), index = (row * 2 + column) * 2;
      positions.data[index] = point.x - display.x;
      positions.data[index + 1] = (point.y - display.y) * cosine;
      uvs.data[index] = sx / texture.width; uvs.data[index + 1] = sy / texture.height;
    }
    positions.update(); uvs.update(); bar.visible = Math.abs(cosine) > .015;
    for (const item of handles) {
      item.holder.position.set(item.x, item.y * cosine);
      item.holder.scale.set(gripScale);
    }
    // The near winding grip occludes the far grip at quarter turns.
    for (const item of [...handles].sort((a, b) => a.y * sine - b.y * sine))
      rotor.setChildIndex(item.holder, rotor.children.length - 1);
  }

  function setGeometry(next) {
    geometry = next;
    const mount = next.project(spec.pivot.x, spec.pivot.y);
    display.position.set(mount.x, mount.y);
    bounds = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
    for (const item of handles) {
      const point = next.project(item.spindle.x, item.spindle.y);
      item.x = point.x - mount.x; item.y = point.y - mount.y;
      bounds.left = Math.min(bounds.left, item.x + (item.frame.x - item.spindle.x) * gripScale);
      bounds.right = Math.max(bounds.right, item.x + (item.frame.x + item.frame.width - item.spindle.x) * gripScale);
      const reach = Math.abs(item.y);
      bounds.top = Math.min(bounds.top, -reach + (item.frame.y - item.spindle.y) * gripScale);
      bounds.bottom = Math.max(bounds.bottom, reach + (item.frame.y + item.frame.height - item.spindle.y) * gripScale);
    }
    // Keep the word inside the existing Spin target, between the two resting grips.
    label.position.set(bounds.right * .56, 0);
    label.scale.set(bounds.right * .75 / labelWidth);
    paint();
  }

  function setSpinning(value) {
    const next = Boolean(value);
    if (next && !busy) { stopAt = Math.floor(turns) + 1; moving = true; }
    busy = next;
  }

  function update(deltaMs, reducedMotion = false) {
    label.visible = !busy && !moving;
    if (!moving) return;
    turns = reducedMotion ? stopAt : Math.min(stopAt, turns + Math.max(0, deltaMs) / spec.turnMs);
    if (turns >= stopAt) { turns = 0; stopAt = 0; moving = false; }
    paint();
  }

  function fitToViewport(width, height, padding = 8, minimumCabinetX = 484) {
    if (!geometry) return;
    viewport = { width, height };
    const origin = display.toGlobal(new Point()), xUnit = display.toGlobal(new Point(1, 0)), yUnit = display.toGlobal(new Point(0, 1));
    const sx = Math.max(.00001, Math.abs(xUnit.x - origin.x)), sy = Math.max(.00001, Math.abs(yUnit.y - origin.y));
    minimumHitX = display.toGlobal(new Point(minimumCabinetX - display.x, 0)).x;
    size = Math.max(.01, Math.min(1,
      (width - padding - origin.x) / (bounds.right * sx),
      (origin.x - minimumHitX) / (-bounds.left * sx),
      (height - padding - origin.y) / (bounds.bottom * sy),
      (origin.y - padding) / (-bounds.top * sy)));
    rotor.scale.set(size);
  }

  function getHitRect() {
    if (!bounds) return { x: 0, y: 0, width: 44, height: 44 };
    const a = display.toGlobal(new Point(bounds.left * size, bounds.top * size));
    const b = display.toGlobal(new Point(bounds.right * size, bounds.bottom * size));
    const width = Math.max(44, b.x - a.x), height = Math.max(44, b.y - a.y);
    let x = (a.x + b.x - width) / 2, y = (a.y + b.y - height) / 2;
    if (viewport) { x = Math.max(minimumHitX, Math.min(viewport.width - width, x)); y = Math.max(0, Math.min(viewport.height - height, y)); }
    return { x, y, width, height };
  }

  return { display, setGeometry, setSpinning, update, fitToViewport, getHitRect,
    get diagnostics() { return { role: 'spin', busy, moving, turns, turnMs: spec.turnMs,
      camera: 'orthographic-top-down', horizontalOrbit: 0, mountX: display.x, mountY: display.y, artworkScale: size }; },
    destroy() { display.destroy({ children: true, texture: false, baseTexture: false });
      for (const frame of frames) frame.destroy(false); },
  };
}
