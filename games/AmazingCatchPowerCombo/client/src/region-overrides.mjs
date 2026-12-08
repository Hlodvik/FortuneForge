/** Replace atlas regions before parsing attachments so native animation keys remain intact. */
export function applyRegionOverrides(atlas, mapping, textures, label = 'native atlas') {
  if (mapping == null) return;
  if (typeof mapping !== 'object' || Array.isArray(mapping)) throw new TypeError(`Invalid region overrides for ${label}`);
  if (typeof atlas?.findRegion !== 'function' || typeof textures?.get !== 'function') throw new TypeError(`Invalid region override resources for ${label}`);

  const replacements = Object.entries(mapping).map(([name, textureId]) => {
    if (!name || typeof textureId !== 'string' || !textureId) throw new TypeError(`Invalid region override entry for ${label}`);
    const region = atlas.findRegion(name);
    if (!region) throw new Error(`Missing override region ${label}/${name}`);
    const texture = textures.get(textureId);
    if (!texture) throw new Error(`Missing override texture ${label}/${textureId}`);
    return { region, texture };
  });
  for (const { region, texture } of replacements) region.texture = texture;
}
