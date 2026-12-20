import { Container, Graphics, Sprite } from 'pixi.js';

const symbols = Object.freeze({
  wildSymbol: { texture: 'sym_01', bone: 'wild', slot: 'wild', size: 160 },
  collectSymbol: { texture: 'sym_02', bone: 'hook', slot: 'hook', size: 160 },
  moneySymbol: { texture: 'sym_30', bone: 'fish_cash', slot: 'fish_cash', size: 160 },
  tokenSymbol: { bone: 'token', slot: 'token', size: 242 },
});
const tokenTextures = Object.freeze({ expandedReels: 'sym_21', multipleCollects: 'sym_20', goldenReel: 'sym_22' });

/** Retains the native clip clock and main-bone motion, replacing all captured slot artwork. */
export function decorateOriginalSymbol(actor, id, skin, textures, manifest) {
  if (!manifest.originalArtwork?.decoratedSymbols?.includes(id)) return false;
  const spec = symbols[id];
  if (!spec) throw new Error(`Unsupported original symbol adapter ${id}`);
  const textureId = spec.texture ?? tokenTextures[skin], texture = textures.get(textureId);
  if (!texture) throw new Error(`Original symbol texture is missing: ${id}/${textureId}`);
  const bone = actor.skeleton.findBone(spec.bone), slot = actor.skeleton.findSlot(spec.slot);
  if (!bone || !slot) throw new Error(`Native symbol motion anchor is missing: ${id}`);
  const presentation = new Container(), halo = new Graphics(), art = new Sprite(texture);
  presentation.name = `original-art:${id}`; art.anchor.set(.5);
  halo.lineStyle(3, 0xefda9c, .75).beginFill(0x7dd9d3, .09)
    .drawRoundedRect(-spec.size * .48, -spec.size * .48, spec.size * .96, spec.size * .96, 20).endFill();
  presentation.addChild(halo, art); actor.addChild(presentation);
  const setupX = Math.abs(bone.data.scaleX ?? 1) || 1, setupY = Math.abs(bone.data.scaleY ?? 1) || 1;
  function synchronize() {
    for (const child of actor.children) if (child !== presentation) child.visible = false;
    presentation.visible = bone.active !== false;
    presentation.position.set(bone.worldX, bone.worldY);
    presentation.rotation = bone.matrix ? Math.atan2(bone.matrix.b, bone.matrix.a) : -Math.atan2(bone.c, bone.a);
    const matrix = bone.matrix;
    presentation.scale.set((matrix ? Math.hypot(matrix.a, matrix.b) : Math.hypot(bone.a, bone.c)) / setupX,
      (matrix ? Math.hypot(matrix.c, matrix.d) : Math.hypot(bone.b, bone.d)) / setupY);
    presentation.alpha = (slot.color?.a ?? 1) * (actor.skeleton.color?.a ?? 1);
    art.width = art.height = spec.size;
    const color = slot.color;
    art.tint = color ? ((Math.round(color.r * 255) << 16) | (Math.round(color.g * 255) << 8) | Math.round(color.b * 255)) : 0xffffff;
    const track = actor.state.getCurrent(0), name = track?.animation?.name ?? '';
    const duration = track?.animation?.duration || 1, time = track?.trackTime ?? 0;
    const progress = track?.loop ? (time % duration) / duration : Math.min(1, time / duration);
    halo.visible = /land|win|collect_money/.test(name) && !name.includes('dimmed');
    halo.alpha = Math.max(0, Math.sin(progress * Math.PI)) * .7;
    actor.setChildIndex(presentation, actor.children.length - 1);
  }
  const update = actor.update.bind(actor);
  actor.update = delta => { update(delta); synchronize(); };
  // Runtime 4.2 builds slot meshes during updateTransform, after update().
  if (typeof actor.renderMeshes === 'function') actor.renderMeshes = synchronize;
  synchronize();
  actor.originalArt = { source: textureId, retained: 'native animation clock and main-bone motion',
    suppressed: actor.skeleton.slots.map(value => value.data.name) };
  return true;
}
