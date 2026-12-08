import { withFishSymbols } from './fish-symbols.mjs';

export const GAME_DISPLAY_NAME = 'REEL RICHES';

export const GAME_LOGO = Object.freeze({
  path: 'branding/reel-riches-logo-v2.png',
  width: 2169, height: 725, bytes: 1732339,
  sha256: '6ecc7f118da1efc4122b890f8ed5e675bd29f5e8535af7b979a6aaef736f0569',
  logicalSize: Object.freeze({ width: 494, height: 165 }),
});

/** Presentation branding preserves the captured manifest and stable paid-game identifiers. */
export function withGameBranding(manifest, assetBase, baseUrl) {
  const originalBase = new URL(`${assetBase.replace(/\/$/, '')}/`, baseUrl);
  const logo = { group: 'branding', url: new URL(`../${GAME_LOGO.path}`, originalBase).href,
    width: GAME_LOGO.width, height: GAME_LOGO.height, bytes: GAME_LOGO.bytes,
    sha256: GAME_LOGO.sha256, logicalSize: GAME_LOGO.logicalSize };
  return withFishSymbols({ ...manifest, branding: { displayName: GAME_DISPLAY_NAME, originalMediaOnly: false },
    images: { ...manifest.images, logo_us: logo } }, originalBase);
}
