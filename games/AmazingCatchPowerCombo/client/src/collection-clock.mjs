import { Container } from 'pixi.js';

export const FEATURE_COLLECTIONS = Object.freeze({
  giantReels: 'gold', multiCollect: 'platinum', cashReel: 'diamond',
});
const MATERIAL_SKINS = Object.freeze({
  gold: '01_reels_extension', platinum: '02_multiple_collects', diamond: '03_golden_reel',
});

/** Invisible choreography and endpoint only; no artwork or display counters. */
export function createCollectionClock(feature, { native } = {}) {
  const material = FEATURE_COLLECTIONS[feature], skin = MATERIAL_SKINS[material];
  if (!skin || !native?.spine) throw new TypeError('A collection feature and native timing resources are required.');
  const clock = native.spine('treasureChest', skin);
  clock.visible = false; clock.renderable = false;
  const anchor = new Container();
  anchor.name = `collection-clock-${feature}`; anchor.nativeId = `collectionClock:${feature}`;
  anchor.alpha = 0; anchor.renderable = false; anchor.eventMode = 'none';
  anchor.skeleton = clock.skeleton; anchor.state = clock.state;
  anchor.update = deltaSeconds => { if (!anchor.destroyed) clock.update(deltaSeconds); };
  Object.defineProperty(anchor, 'collectionTiming', { get: () => ({
    feature, material, skin, clip: clock.state.getCurrent(0)?.animation.name,
    retainedTiming: 'treasureChest', owner: 'collection-clock', visibleArtwork: false,
  }) });
  anchor.destroy = options => {
    if (anchor.destroyed) return;
    clock.destroy({ children: true, texture: false, baseTexture: false });
    Container.prototype.destroy.call(anchor, { ...options, children: true });
  };
  return anchor;
}
