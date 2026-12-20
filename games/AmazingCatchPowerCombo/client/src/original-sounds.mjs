import effects from './config/original-sfx-assets.json' with { type: 'json' };
import { GAME_MUSIC } from './music.mjs';

/** Cosmetic event classification only; no random outcomes or gameplay decisions. */
export function originalEffectKind(id) {
  if (/menu|button|quickStop/i.test(id)) return 'click';
  if (/reelSpin|Ambience|dummyLoop/i.test(id)) return 'reel';
  if (/reelStop/i.test(id)) return 'stop';
  if (/count|summary|Loop/i.test(id)) return 'count';
  if (/land|tokenHit/i.test(id)) return 'land';
  if (/collect|trail/i.test(id)) return 'collect';
  if (/win|excitement/i.test(id)) return 'win';
  return 'feature';
}

export function withOriginalSounds(manifest, assetBase, baseUrl) {
  const base = new URL(assetBase.replace(/\/$/, '') + '/', baseUrl);
  const sounds = {}, mapping = {};
  for (const [id, existing] of Object.entries(manifest.sounds ?? {})) {
    if (id === GAME_MUSIC.id) { sounds[id] = existing; continue; }
    const kind = originalEffectKind(id), effect = effects[kind];
    sounds[id] = { url: new URL('../audio/original/' + effect.file, base).href,
      bytes: effect.bytes, sha256: effect.sha256, origin: 'original-authored-effect', effect: kind };
    mapping[id] = kind;
  }
  return { ...manifest, sounds, originalSoundEffects: mapping };
}
