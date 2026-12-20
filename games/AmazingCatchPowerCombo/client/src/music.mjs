export const GAME_MUSIC = Object.freeze({
  id: 'reelRichesBackground',
  path: 'audio/bassa-island-game-loop.mp3',
  title: 'Bassa Island Game Loop',
  composer: 'Kevin MacLeod',
  composerUrl: 'https://incompetech.com/',
  sourceUrl: 'https://incompetech.com/music/royalty-free/index.html?isrc=USUAN1100840',
  license: 'CC BY 4.0',
  licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
  bytes: 1312530,
  sha256: 'b33590971b03689711c0b47c230b72c613211d5df07ae10c4e7c165019d6db39',
});

export function withGameMusic(manifest, assetBase, baseUrl) {
  const originalBase = new URL(`${assetBase.replace(/\/$/, '')}/`, baseUrl);
  return { ...manifest, music: GAME_MUSIC, sounds: { ...manifest.sounds,
    [GAME_MUSIC.id]: { url: new URL(`../${GAME_MUSIC.path}`, originalBase).href,
      bytes: GAME_MUSIC.bytes, sha256: GAME_MUSIC.sha256 } } };
}

/** One approved loop replaces the captured music; effects retain their event cues. */
export function withGameMusicSettings(original) {
  const captured = Object.entries(original.soundSettings ?? {});
  const musicSounds = new Set(captured.filter(([, config]) => config.type === 'ambience')
    .map(([, config]) => config.sound));
  const effects = captured.filter(([, config]) => config.type !== 'ambience').map(([id, config]) => {
    if (!config.duck) return [id, config];
    const envelopes = Object.entries(config.duck);
    const musicEnvelope = envelopes.find(([sound]) => musicSounds.has(sound))?.[1];
    const duck = Object.fromEntries(envelopes.filter(([sound]) => !musicSounds.has(sound)));
    if (musicEnvelope) duck[GAME_MUSIC.id] = musicEnvelope;
    return [id, { ...config, duck }];
  });
  return { ...original, soundSettings: { ...Object.fromEntries(effects),
    [GAME_MUSIC.id]: {
      triggerEvent: ['PostInitGame.enter', 'freespinAmbience'],
      sound: GAME_MUSIC.id, type: 'ambience', loop: true, allowOnlyOne: true,
      volume: 0.4, pitch: 0, fadeIn: 0.6, fadeOut: 0.25,
    } } };
}
