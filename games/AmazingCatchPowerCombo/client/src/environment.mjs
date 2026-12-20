import { Container, Filter, Rectangle, Sprite } from 'pixi.js';

export const ISLAND_ENVIRONMENT = Object.freeze({
  id: 'reel-riches-island-v1',
  cycleSeconds: 160 / 30,
  landscape: Object.freeze({ id: 'reelRichesIslandLandscape', path: 'art/environment/island-landscape-v1.png',
    width: 1672, height: 941, bytes: 2143883, sha256: '2113a3092cd205ff5096598cfbf53d24085815ec30cd84abb54f0a58fdba74cf',
    shore: Object.freeze({ center: .835, edge: .70, exponent: 1.5 }) }),
  portrait: Object.freeze({ id: 'reelRichesIslandPortrait', path: 'art/environment/island-portrait-v1.png',
    width: 1122, height: 1402, bytes: 2409938, sha256: 'a473181df37cf36b0a9d6a0368dcfedc95c1235780c2a48691ac9598dbd86acc',
    shore: Object.freeze({ center: .828, edge: .72, exponent: 1.5 }) }),
});

/** Replaces active winter media; retained capture files are not loaded by this scene. */
export function withGameEnvironment(manifest, assetBase, baseUrl) {
  const originalBase = new URL(`${assetBase.replace(/\/$/, '')}/`, baseUrl);
  const omit = (values, names) => Object.fromEntries(Object.entries(values ?? {}).filter(([id]) => !names.includes(id)));
  const textures = omit(manifest.textures, ['maingameBackground', 'fsBackground']);
  for (const orientation of ['landscape', 'portrait']) {
    const image = ISLAND_ENVIRONMENT[orientation];
    textures[image.id] = { url: new URL(`../${image.path}`, originalBase).href, group: 'reelRichesOriginalArt',
      width: image.width, height: image.height, bytes: image.bytes, sha256: image.sha256 };
  }
  return { ...manifest, environment: ISLAND_ENVIRONMENT,
    images: omit(manifest.images, ['maingame_bg', 'fs_bg']), textures,
    spines: omit(manifest.spines, ['mgBackgroundSpine', 'fsBackgroundSpine']) };
}

const fragment = `
precision highp float;
varying vec2 vTextureCoord;
uniform sampler2D uSampler;
uniform highp vec4 inputSize;
uniform vec4 inputClamp;
uniform highp vec4 outputFrame;
uniform vec4 photoFrame;
uniform vec3 shoreline;
uniform float phase;
uniform float dimAmount;
void main(){
  // Filter textures can be padded or cropped. Recover image coordinates from
  // the actual output frame and the fitted photograph, not texture UV alone.
  vec2 frameUv=vTextureCoord*inputSize.xy/outputFrame.zw;
  vec2 pixel=outputFrame.xy+frameUv*outputFrame.zw;
  vec2 photoUv=(pixel-photoFrame.xy)/photoFrame.zw;
  float shore=shoreline.x-(shoreline.x-shoreline.y)*pow(abs(photoUv.x*2.-1.),shoreline.z);
  float advance=.017*sin(phase-1.5707963);
  float shoreBand=exp(-pow((photoUv.y-shore)/.064,2.));
  float sea=smoothstep(.49,.61,photoUv.y)*(1.-smoothstep(shore-.035,shore+.003,photoUv.y));
  vec2 displacement=vec2(sin(photoUv.y*115.+sin(phase)*1.4),cos(photoUv.x*99.+cos(phase)*1.3))*.00085*sea;
  displacement.y-=advance*shoreBand;
  // Feathered sidebands bend only the upper palm crowns. Their lower trunks,
  // the clear sky's center, the horizon and distant islands remain stationary.
  float side=1.-smoothstep(.13,.39,min(photoUv.x,1.-photoUv.x));
  float crown=1.-smoothstep(.31,.58,photoUv.y);
  float palm=side*crown*pow(max(0.,1.-photoUv.y),1.5);
  displacement.x+=sin(phase)*.0022*palm*sign(.5-photoUv.x);
  displacement.y+=sin(phase)*.00045*palm;
  vec2 sampledUv=clamp(vTextureCoord+displacement*photoFrame.zw*inputSize.zw,inputClamp.xy,inputClamp.zw);
  vec4 color=texture2D(uSampler,sampledUv);
  float wet=smoothstep(shore-.004,shore+.012,photoUv.y)*(1.-smoothstep(shore+max(advance,0.)+.005,shore+max(advance,0.)+.022,photoUv.y));
  color.rgb=mix(color.rgb,color.rgb*vec3(.88,.96,.94),wet*.16);
  color.rgb*=1.-dimAmount;
  gl_FragColor=color;
}`;

/** Cosmetic island presentation shared by the paid game and its artwork review. */
export function createIslandBackground({ textures, dim = .2 } = {}) {
  const display = new Container();
  display.name = ISLAND_ENVIRONMENT.id;
  const image = new Sprite(); image.anchor.set(.5); display.addChild(image);
  const filter = new Filter(undefined, fragment, { phase: 0, dimAmount: dim,
    photoFrame: new Float32Array([0, 0, 1, 1]), shoreline: new Float32Array([.835, .695, 1.5]) });
  display.filters = [filter];
  let elapsed = 0, orientation = 'landscape', destroyed = false;
  function resize(width, height) {
    if (destroyed) return;
    orientation = width / height < 1.2 ? 'portrait' : 'landscape';
    const specification = ISLAND_ENVIRONMENT[orientation];
    const texture = textures?.get(specification.id);
    if (!texture) throw new Error(`Missing island artwork: ${specification.id}`);
    image.texture = texture;
    const fit = Math.max(width / texture.width, height / texture.height);
    image.scale.set(fit); image.position.set(width / 2, height / 2);
    filter.uniforms.photoFrame.set([(width - texture.width * fit) / 2,
      (height - texture.height * fit) / 2, texture.width * fit, texture.height * fit]);
    filter.uniforms.shoreline.set([specification.shore.center, specification.shore.edge, specification.shore.exponent]);
    display.filterArea = new Rectangle(0, 0, width, height);
  }
  function setTime(seconds) {
    elapsed = ((seconds % ISLAND_ENVIRONMENT.cycleSeconds) + ISLAND_ENVIRONMENT.cycleSeconds) % ISLAND_ENVIRONMENT.cycleSeconds;
    filter.uniforms.phase = elapsed / ISLAND_ENVIRONMENT.cycleSeconds * Math.PI * 2;
  }
  return {
    display, resize, setTime,
    setDim(amount) { filter.uniforms.dimAmount = Math.max(0, Math.min(1, amount)); },
    update(deltaMs, { reducedMotion = false } = {}) { if (!reducedMotion) setTime(elapsed + deltaMs / 1000); },
    get diagnostics() { return { id: ISLAND_ENVIRONMENT.id, orientation, time: elapsed, grass: false, clouds: false }; },
    destroy() { if (destroyed) return; destroyed = true; display.filters = null; filter.destroy();
      display.destroy({ children: true, texture: false, baseTexture: false }); },
  };
}
