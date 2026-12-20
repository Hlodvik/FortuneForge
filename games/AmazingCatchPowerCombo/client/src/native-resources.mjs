import {Assets, Container, MIPMAP_MODES, Rectangle, SCALE_MODES, Sprite, Texture} from 'pixi.js';
import {TextureAtlas as TextureAtlas41} from '@pixi-spine/base';
import {Spine as Spine41, SkeletonJson as SkeletonJson41, AtlasAttachmentLoader as AttachmentLoader41} from '@pixi-spine/runtime-4.1';
import {Spine as Spine42, SpineTexture, TextureAtlas as TextureAtlas42, SkeletonJson as SkeletonJson42, AtlasAttachmentLoader as AttachmentLoader42} from '@esotericsoftware/spine-pixi-v7';
import {applyRegionOverrides} from './region-overrides.mjs';
import {createOriginalAtlasPages, createOriginalBitmap, neutralizeNativeSlotRgb} from './original-atlas.mjs';
import {decorateOriginalSymbol} from './original-symbols.mjs';
import {createBitmapNumber} from './typography.mjs';

/** Both native export versions are parsed directly; no skeleton metadata conversion. */
export async function loadNativeResources(manifest, {onProgress = () => {}, signal} = {}) {
  const textures = new Map(), skeletons = new Map(), frameTextures = new Set(), generatedTextures = new Set(), artworkRegistry = [];
  const descriptors = {...manifest.images,...manifest.textures};
  const originalArt = Boolean(manifest.originalArtwork?.synthesizedAtlases);
  const imageUrls = [...new Set([...Object.values(descriptors).map(x=>x.url).filter(Boolean),
    ...(originalArt?[]:Object.values(manifest.spines).flatMap(s=>s.pages.map(p=>p.url)))])];
  const loaded = new Map();let done=0;
  const total=imageUrls.length+Object.keys(manifest.spines).length;
  await Promise.all(imageUrls.map(async url=>{loaded.set(url,await Assets.load(url));onProgress(++done/total)}));
  for(const [id,entry] of Object.entries(descriptors)){
    if(entry.generated)continue;
    let texture=loaded.get(entry.url);
    if(!texture)throw Error(`Missing bitmap resource ${id}`);
    // Non-power-of-two artwork still needs filtered mip levels when shrunk into cells.
    if(entry.minification==='trilinear')texture.baseTexture.setStyle(SCALE_MODES.LINEAR,MIPMAP_MODES.ON);
    if(entry.frame){
      const {x,y,width,height}=entry.frame;
      if(![x,y,width,height].every(Number.isFinite)||x<0||y<0||width<=0||height<=0||x+width>texture.baseTexture.width||y+height>texture.baseTexture.height)throw Error(`Invalid bitmap frame ${id}`);
      texture=new Texture(texture.baseTexture,new Rectangle(x,y,width,height));frameTextures.add(texture);
    }
    if(entry.logicalSize){
      const {width,height}=entry.logicalSize;
      if(!Number.isFinite(width)||width<=0||!Number.isFinite(height)||height<=0)throw Error(`Invalid display size for ${id}`);
      const logicalFrame=new Rectangle(0,0,width,height);
      // Pixi's frame setter preserves logical dimensions only when a trim is supplied.
      texture=new Texture(texture.baseTexture,texture.frame.clone(),logicalFrame,logicalFrame.clone());
      frameTextures.add(texture);
    }
    textures.set(id,texture);
  }
  for(const [id,entry] of Object.entries(descriptors))if(entry.generated){
    const texture=createOriginalBitmap(id,entry,textures,artworkRegistry);textures.set(id,texture);generatedTextures.add(texture);
  }
  async function text(url){const response=await fetch(url,{signal});if(!response.ok)throw Error(`Original resource ${url}: ${response.status}`);return response.text()}
  await Promise.all(Object.entries(manifest.spines).map(async([id,entry])=>{
    const [json,atlasText]=await Promise.all([text(entry.json).then(JSON.parse),text(entry.atlas)]);
    if(originalArt)neutralizeNativeSlotRgb(json);
    const pages=originalArt?createOriginalAtlasPages(id,atlasText,textures,manifest,artworkRegistry):new Map(entry.pages.map(page=>[page.name,loaded.get(page.url)]));
    if(originalArt)for(const texture of pages.values())generatedTextures.add(texture);
    let data,Runtime,atlas;
    if(entry.version.startsWith('4.2.')){
      atlas=new TextureAtlas42(atlasText);
      for(const page of atlas.pages){const texture=pages.get(page.name);if(!texture)throw Error(`Missing native atlas page ${id}/${page.name}`);page.setTexture(SpineTexture.from(texture.baseTexture));}
      data=new SkeletonJson42(new AttachmentLoader42(atlas)).readSkeletonData(json);Runtime=Spine42;
    }else if(entry.version.startsWith('4.1.')){
      atlas=await new Promise((resolve,reject)=>{
        try{new TextureAtlas41(atlasText,(name,callback)=>{const texture=pages.get(name);if(!texture)throw Error(`Missing native atlas page ${id}/${name}`);callback(texture.baseTexture)},resolve)}catch(error){reject(error)}
      });
      applyRegionOverrides(atlas,manifest.regionOverrides?.[id],textures,id);
      data=new SkeletonJson41(new AttachmentLoader41(atlas)).readSkeletonData(json);Runtime=Spine41;
    }else throw Error(`Unimplemented native Spine version ${entry.version}`);
    // Captured atlas filter flags do not own sampling for newly painted pages.
    if(originalArt)for(const texture of pages.values())texture.baseTexture.setStyle(SCALE_MODES.LINEAR,MIPMAP_MODES.ON);
    skeletons.set(id,{data,Runtime,entry,atlas});onProgress(++done/total);
  }));

  function spine(id,skin){
    const resource=skeletons.get(id);if(!resource)throw Error(`Missing original Spine ${id}`);
    const object=resource.entry.version.startsWith('4.2.')?new resource.Runtime({skeletonData:resource.data,autoUpdate:false}):new resource.Runtime(resource.data);
    object.autoUpdate=false;object.name=id;object.nativeId=id;
    if(resource.entry.version.startsWith('4.1.')){
      // SpineBase v4 does not suppress containers for skin-required inactive bones.
      const update=object.update.bind(object);
      object.update=delta=>{update(delta);for(let i=0;i<object.skeleton.slots.length;i++)if(!object.skeleton.slots[i].bone.active)object.slotContainers[i].visible=false};
    }
    if(skin){if(!resource.entry.skins.includes(skin))throw Error(`Missing original skin ${id}/${skin}`);object.skeleton.setSkinByName(skin);object.skeleton.setSlotsToSetupPose();}
    object.update(0);decorateOriginalSymbol(object,id,skin,textures,manifest);return object;
  }
  function sprite(id){const texture=textures.get(id);if(!texture)throw Error(`Missing original bitmap ${id}`);const object=new Sprite(texture);object.anchor.set(.5);return object;}
  const sheets=new Map();
  function sheet(id,columns,rows=1){
    const key=`${id}:${columns}:${rows}`;
    if(!sheets.has(key)){const texture=textures.get(id);if(!texture)throw Error(`Missing original sheet ${id}`);const w=texture.width/columns,h=texture.height/rows;
      sheets.set(key,Array.from({length:columns*rows},(_,i)=>{const frame=new Texture(texture.baseTexture,new Rectangle((i%columns)*w,Math.floor(i/columns)*h,w,h));frameTextures.add(frame);return frame}));}
    return sheets.get(key);
  }
  function number(text,{big=false,small=false,jackpot=false,maxWidth=Infinity,scale=1}={}){
    if(originalArt)return createBitmapNumber(text,{textures,height:big?220:small||jackpot?84:220,maxWidth,scale});
    const container=new Container(),digits=sheet(big?'countupBigWin':jackpot?'jackpotCountup':small?'countupsSmall':'countups',big?15:10);
    const punctuation=sheet(big?'dotAndCommaBigWin':jackpot?'jackpotDot':small?'dotandcommaSmall':'dotandcomma',2);
    let x=0;
    for(const char of String(text)){
      if(!/^[0-9.,]$/.test(char))throw Error(`Unsupported native number glyph ${char}`);
      const item=new Sprite(/[0-9]/.test(char)?digits[Number(char)]:punctuation[char==='.'?1:0]);
      const punctuationGlyph=/[.,]/.test(char);
      item.anchor.set(0,.5);item.x=x;item.y=punctuationGlyph?digits[0].height*5/12:0;container.addChild(item);x+=small||jackpot?(punctuationGlyph?35:45):item.width*(punctuationGlyph?.6:.82);
    }
    container.pivot.x=x/2;container.scale.set(Math.min(scale,maxWidth/(x||1)));return container;
  }
  function destroy(){for(const texture of frameTextures)texture.destroy(false);for(const texture of generatedTextures)texture.destroy(true);frameTextures.clear();generatedTextures.clear();sheets.clear();}
  return {spine,sprite,number,sheet,textures,skeletons,destroy,artworkRegistry,imageUrls,
    retainedAnimationSources:Object.entries(manifest.spines).map(([id,entry])=>({id,json:entry.json,atlas:entry.atlas}))};
}
