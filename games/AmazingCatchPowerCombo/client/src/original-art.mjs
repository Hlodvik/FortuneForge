import assets from './config/original-art-assets.json' with { type: 'json' };

export const ORIGINAL_ART_VERSION = 'reel-riches-original-art-v1';
const logicalSize = Object.freeze({ width: 160, height: 160 });
const removedSpines = new Set(['uiSpinButton', 'uiSpinButtonTracer', 'jackpotPanel',
  'mgBackgroundSpine', 'fsBackgroundSpine', 'treasureChestStub', 'spineModals', 'featureSplash']);
const removedBitmaps = /^(?:uiButton|uiMenu|uiFreeGames|maingameBackground$|fsBackground$|mini$|minor$|major$|mega$|countupBigWin$|countups$|countupsSmall$|jackpotCountup$|dotAndCommaBigWin$|dotandcomma$|dotandcommaSmall$|jackpotDot$)/;

/** Presentation assets only; stable symbol, feature and paid-game IDs remain server-owned. */
export function withOriginalArtwork(manifest, assetBase, baseUrl) {
  const originalBase = new URL(`${assetBase.replace(/\/$/, '')}/`, baseUrl);
  const isCaptured = item => typeof item?.url === 'string'
    && new URL(item.url, baseUrl).href.startsWith(originalBase.href);
  const descriptor = (key, size = logicalSize) => {
    const asset = assets[key];
    if (!asset) throw new Error(`Original artwork metadata is missing: ${key}`);
    return { ...asset, group: 'reelRichesOriginalArt',
      url: new URL(`../${asset.path}`, originalBase).href,
      ...(size ? { logicalSize: size } : {}), minification: 'trilinear',
      origin: 'original-generated-art', assetKey: key };
  };
  const textures = {};
  for (const [id, item] of Object.entries(manifest.textures ?? {})) {
    if (removedBitmaps.test(id)) continue;
    textures[id] = isCaptured(item)
      ? { width: item.width, height: item.height, group: 'reelRichesOriginalArt',
        generated: { kind: 'original-bitmap', id }, origin: 'original-code-art' }
      : item;
  }
  const register = (key, aliases, size = logicalSize) => {
    const item = descriptor(key, size);
    for (const id of aliases) textures[id] = item;
    return item;
  };
  register('goldFish', ['originalGoldFish', 'sym_21', 'sym21', 'sym_30', 'sym_30_jackpot', 'sym30']);
  register('platinumFish', ['originalPlatinumFish', 'sym_20', 'sym20']);
  register('diamondFish', ['originalDiamondFish', 'sym_22', 'sym22']);
  register('fishingRod', ['originalFishingRod', 'sym_02', 'sym2']);
  register('starfishWild', ['originalWild', 'sym_01', 'wildPaytable']);
  register('numberGlyphs', ['originalNumberGlyphs'], null);
  register('goldFish', ['purpleGem'], { width: 60, height: 60 });
  register('platinumFish', ['redGem'], { width: 60, height: 60 });
  register('diamondFish', ['blueGem'], { width: 60, height: 60 });
  for (const [key, id] of [['prizeFrame', 'originalPrizeFrame'], ['informationFrame', 'originalInformationFrame'],
    ['menuFrame', 'originalMenuFrame'], ['spinCrank', 'originalSpinCrank']]) {
    if (assets[key]) textures[id] = descriptor(key, null);
  }
  const rank = descriptor('rankGlyphs');
  const regionOverrides = { ...manifest.regionOverrides,
    winAnimations: { ...manifest.regionOverrides?.winAnimations } };
  for (let index = 0; index < 5; index++) {
    const id = index + 8, width = rank.width / 3, height = rank.height / 2;
    const item = { ...rank, frame: { x: index % 3 * width,
      y: Math.floor(index / 3) * height, width, height } };
    textures[`sym_${String(id).padStart(2, '0')}`] = textures[`sym${id}`] = item;
    regionOverrides.winAnimations[`images/sym_${id}`] = `sym_${String(id).padStart(2, '0')}`;
  }
  const spines = Object.fromEntries(Object.entries(manifest.spines ?? {}).filter(([id]) => !removedSpines.has(id)));
  const images = Object.fromEntries(Object.entries(manifest.images ?? {}).filter(([, item]) => !isCaptured(item)));
  const byGroup = Object.fromEntries(Object.entries(manifest.byGroup ?? {}).map(([id, group]) => [id,
    { ...group, textures: Object.fromEntries(Object.keys(group.textures ?? {})
      .filter(key => textures[key]).map(key => [key, textures[key]])),
      configs: Object.fromEntries(Object.entries(group.configs ?? {}).filter(([key]) => key !== 'helpEnglish')) }]));
  const configs = Object.fromEntries(Object.entries(manifest.configs ?? {}).filter(([key]) => key !== 'helpEnglish'));
  return { ...manifest, textures, images, spines, byGroup, configs, regionOverrides, fonts: {},
    originalArtwork: { version: ORIGINAL_ART_VERSION, synthesizedAtlases: true, neutralizeSlotRgb: true,
      decoratedSymbols: ['wildSymbol', 'collectSymbol', 'moneySymbol', 'tokenSymbol'],
      spriteAssets: Object.fromEntries(Object.entries(textures).map(([id, item]) => [id,
        { origin: item.origin ?? 'original-generated-art', assetKey: item.assetKey,
          path: item.path, url: item.url, sha256: item.sha256, frame: item.frame,
          width: item.width, height: item.height, logicalSize: item.logicalSize,
          generated: item.generated, retained: 'symbol IDs and presentation timing' }])) } };
}
