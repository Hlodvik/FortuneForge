const fish = (id, name, file, bytes, sha256) => Object.freeze({ id, name, file, bytes, sha256 });

export const FISH_SYMBOLS = Object.freeze([
  fish(3, 'Bass', 'bass-v1.png', 1537035, 'b443ae4741c16260357edcf4d57bb43f6f6bc7df562be92c3fe851946322536a'),
  fish(4, 'Red snapper', 'red-snapper-v1.png', 1402234, 'ed87492c98c488652823d80039aaa7a833d6933ee53fdae8b17364bfc474abea'),
  fish(5, 'Mahi', 'mahi-v1.png', 1163518, '9571e9c6a8debe540bac66f48089b73ed6e87ab2e6ef4ba7714582d478222c18'),
  fish(6, 'Rainbow trout', 'rainbow-trout-v1.png', 1178981, '6e6a906720e512dae31673ccaeab4718071325c8b1dbf1bd2f6697bffc6346ac'),
  fish(7, 'Queen triggerfish', 'queen-triggerfish-v1.png', 1229383, 'fc6cab8e4b8801efc698c87d0d61b02ddc0fd191deb722597175052d119a81ac'),
]);

const logicalSize = Object.freeze({ width: 160, height: 160 });

/** One artwork owner for moving cells, native base/additive win regions and help. */
export function withFishSymbols(manifest, originalBase) {
  const textures = { ...manifest.textures };
  const paytableTextures = { ...manifest.byGroup?.paytableResources?.textures };
  const symbolNames = { ...manifest.symbolNames };
  const overrides = { ...manifest.regionOverrides?.winAnimations };
  for (const item of FISH_SYMBOLS) {
    const descriptor = { group: 'fishArtwork', url: new URL(`../art/fish/${item.file}`, originalBase).href,
      width: 1254, height: 1254, logicalSize, minification: 'trilinear', bytes: item.bytes, sha256: item.sha256 };
    const bitmapId = `sym_${String(item.id).padStart(2, '0')}`;
    textures[bitmapId] = textures[`sym${item.id}`] = paytableTextures[`sym${item.id}`] = descriptor;
    symbolNames[item.id] = item.name;
    overrides[`images/sym_${item.id}`] = bitmapId;
  }
  return { ...manifest, textures, symbolNames,
    byGroup: { ...manifest.byGroup, paytableResources: {
      ...manifest.byGroup?.paytableResources, textures: paytableTextures } },
    regionOverrides: { ...manifest.regionOverrides, winAnimations: overrides } };
}
