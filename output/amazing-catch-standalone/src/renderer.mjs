import { Application, Assets, Container, Graphics, Rectangle, Sprite, Texture, Text } from 'pixi.js';
import { Spine } from 'pixi-spine';
import { MULTIPLIERS, SYMBOLS, validateBoard } from '../shared/contract.mjs';
import { CELL_WIDTH, CELL_HEIGHT, projection, spinProfile, rollingDistance,
  landingBounce, bounceDuration, positionOf, easeOut } from './scene-math.mjs';

const LABEL_STYLE = { fontFamily: 'Roboto, Arial, sans-serif', fontWeight: '900', fill: '#ffffff',
  stroke: '#641c07', strokeThickness: 5, dropShadow: true, dropShadowColor: '#140601',
  dropShadowDistance: 5, dropShadowBlur: 0, align: 'center' };
const SYMBOL_IDS = [0, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 20];
const REQUIRED_TEXTURES = ['frame', 'reelBackground', 'mainGameStaticBG', 'countups',
  'dotandcomma', 'countupsSmall', 'dotandcommaSmall', 'symbolToken',
  ...SYMBOL_IDS.map(id => `sym_${String(id).padStart(2, '0')}_sharp`)];
const ANIMATED_SYMBOL = {
  0: ['freeSpinSymbolAnimations', null, 'idle', 'land', 'initial_win'],
  2: ['collectSymbolAnimations', null, 'static', 'spin', 'collect_payout'],
  3: ['midSymbolAnimations', 'Sym_03', 'static', 'spin', 'normal_win'],
  4: ['midSymbolAnimations', 'Sym_04', 'static', 'spin', 'normal_win'],
  5: ['midSymbolAnimations', 'Sym_05', 'static', 'spin', 'normal_win'],
  6: ['midSymbolAnimations', 'Sym_06', 'static', 'spin', 'normal_win'],
  7: ['lowSymbolAnimations', 'Sym_07', 'static', 'spin', 'normal_win'],
  8: ['lowSymbolAnimations', 'Sym_08', 'static', 'spin', 'normal_win'],
  9: ['lowSymbolAnimations', 'Sym_09', 'static', 'spin', 'normal_win'],
  10: ['lowSymbolAnimations', 'Sym_10', 'static', 'spin', 'normal_win'],
  11: ['moneySymbolAnimations', 'gold_bar_1', 'static', 'spin', 'normal_win'],
  20: ['freeSpinGemAnimations', null, 'idle', 'landing', 'transition_to_empty'],
};

export async function createScene(element, { mediaManifest, onSpin = () => {},
  onQuickStop = () => {}, onProgress = () => {}, onCue = () => {} } = {}) {
  const manifest = mediaManifest ?? await fetch('/media/manifest.json').then(response => {
    if (!response.ok) throw new Error('Amazing Catch media manifest could not be loaded.');
    return response.json();
  });
  const textures = new Map();
  const skeletons = new Map();
  const textureDefs = { ...manifest.images, ...manifest.textures };
  const wantedTextures = new Set([...REQUIRED_TEXTURES, 'fsStaticBG', 'fsLogo', 'freeSpinFlyingGem',
    'countupsSmallAlt', 'dotandcommaSmallAlt', 'countupBigWin', 'countupGlow',
    'sym_11_bar2_sharp', 'sym_11_bar3_sharp', 'sym_21_sharp', 'jackpotWheel',
    'moneySymNumbers', 'moneySymDotComma']);
  for (const id of REQUIRED_TEXTURES) if (!textureDefs[id]) throw new Error(`Missing native texture: ${id}`);
  const jobs = [...wantedTextures].filter(id => textureDefs[id]).map(id => ({ id, type: 'texture',
    definition: textureDefs[id] })).concat(Object.entries(manifest.spines).map(([id, definition]) =>
    ({ id, definition, type: 'spine' })));
  let loaded = 0;
  // Avoid fetching and decoding all atlas pages simultaneously on mobile GPUs.
  for (let offset = 0; offset < jobs.length; offset += 4) {
    await Promise.all(jobs.slice(offset, offset + 4).map(async ({ id, type, definition }) => {
      try {
        const resource = type === 'texture' ? await Assets.load(definition.url)
          : await Assets.load({ src: definition.json, data: { spineAtlasFile: definition.atlas } });
        if (type === 'texture') textures.set(id, resource);
        else {
          if (!resource.spineData) throw new Error('Spine skeleton was not parsed by the 3.8 loader');
          skeletons.set(id, resource.spineData);
        }
        onProgress(++loaded / jobs.length);
      } catch (error) { throw new Error(`Native Amazing Catch asset ${id} failed: ${error.message}`, { cause: error }); }
    }));
  }
  for (const id of ['maingameBackground', 'uiSpinButton', 'lowSymbolAnimations', 'midSymbolAnimations'])
    if (!skeletons.has(id)) throw new Error(`Missing native animation: ${id}`);

  const app = new Application({ backgroundAlpha: 0, antialias: true,
    autoDensity: true, resolution: Math.min(devicePixelRatio || 1, 2), width: 1, height: 1 });
  element.appendChild(app.view);
  app.view.setAttribute('aria-hidden', 'true');
  app.view.style.width = '100%';
  app.view.style.height = '100%';
  const world = new Container();
  world.sortableChildren = true;
  const ui = new Container();
  const backdrop = new Container();
  backdrop.zIndex = -3;
  const reelArea = new Container();
  reelArea.sortableChildren = true;
  const overlay = new Container();
  overlay.zIndex = 100;
  overlay.sortableChildren = true;
  app.stage.addChild(world, ui);
  world.addChild(backdrop, reelArea, overlay);
  let session = null;
  let destroyed = false;
  let uiState = { busy: false, quick: false, canSpin: false };
  let spin = null;
  let cancelGeneration = 0;
  let featureVisible = false;
  let currentProjection;
  let hurryRequested = false;
  let tokenCount = 0;
  const animations = new Set();
  const waiters = new Set();

  function sprite(id, { width, height } = {}) {
    const texture = textures.get(id);
    if (!texture) throw new Error(`Native texture ${id} is unavailable.`);
    const object = new Sprite(texture);
    object.anchor.set(.5);
    if (width) object.width = width;
    if (height) object.height = height;
    return object;
  }
  function native(id, parent, { x = 0, y = 0, scale = 1, animation, loop = true, skin } = {}) {
    const data = skeletons.get(id);
    if (!data) return null;
    const object = new Spine(data);
    object.autoUpdate = false;
    object.position.set(x, y);
    object.scale.set(scale);
    if (skin && data.findSkin(skin)) { object.skeleton.setSkinByName(skin); object.skeleton.setSlotsToSetupPose(); }
    if (animation && data.findAnimation(animation)) object.state.setAnimation(0, animation, loop);
    object.update(0);
    animations.add(object);
    parent?.addChild(object);
    return object;
  }
  function dispose(object) {
    if (!object || object.destroyed) return;
    const all = [object];
    for (let index = 0; index < all.length; index++) if (all[index].children) all.push(...all[index].children);
    for (const child of all) animations.delete(child);
    object.parent?.removeChild(object);
    object.destroy({ children: true, texture: false, baseTexture: false });
  }
  function clear(parent) { for (const child of [...parent.children]) dispose(child); }
  function animate(object, name, loop = false, track = 0) {
    if (!object || !object.spineData.findAnimation(name)) return Promise.resolve();
    const entry = object.state.setAnimation(track, name, loop);
    if (loop) return Promise.resolve();
    return delay(entry.animation.duration * 1000 / Math.max(.01, object.state.timeScale));
  }
  function delay(ms) {
    const generation = cancelGeneration;
    return new Promise(resolve => {
      const waiter = { until: performance.now() + ms, resolve, generation };
      waiters.add(waiter);
    });
  }
  async function tween(ms, update, { skippable = true } = {}) {
    const generation = cancelGeneration;
    const begun = performance.now();
    while (!destroyed && cancelGeneration === generation) {
      const progress = Math.min(1, (performance.now() - begun) / (skippable && hurryRequested ? Math.min(150, ms) : ms));
      update(progress);
      if (progress === 1) return;
      await delay(16);
    }
  }
  function label(text, size = 55) {
    const object = new Text(text, { ...LABEL_STYLE, fontSize: size });
    object.anchor.set(.5);
    return object;
  }
  function digits(value, { sheet = 'countupsSmall', punctuation = 'dotandcommaSmall',
    advance = 70, punctuationAdvance = 60, scale = .75, decimals = true, sheetColumns = 10 } = {}) {
    const group = new Container();
    const source = textures.get(sheet);
    const marks = textures.get(punctuation);
    const characters = typeof value === 'string' ? value : decimals ? Number(value).toFixed(2) : String(value);
    const widths = [...characters].map(char => /\d/.test(char) ? advance : punctuationAdvance);
    let x = -widths.reduce((a, b) => a + b, 0) / 2;
    [...characters].forEach((char, index) => {
      const numeric = /\d/.test(char);
      if (!numeric && char !== '.' && char !== ',') return;
      const texture = numeric ? source : marks;
      const columns = numeric ? sheetColumns : 2;
      const frame = numeric ? Number(char) : char === '.' ? 1 : 0;
      const glyph = new Sprite(new Texture(texture.baseTexture,
        new Rectangle(frame * texture.width / columns, 0, texture.width / columns, texture.height)));
      glyph.anchor.set(.5);
      glyph.x = x + widths[index] / 2;
      glyph.y = numeric ? 0 : 50;
      group.addChild(glyph);
      x += widths[index];
    });
    group.scale.set(scale);
    return group;
  }

  let baseStatic = sprite('mainGameStaticBG');
  backdrop.addChild(baseStatic);
  const baseBackground = native('maingameBackground', backdrop, { animation: 'idle_landscape' });
  const fsStatic = textures.has('fsStaticBG') ? sprite('fsStaticBG') : null;
  if (fsStatic) backdrop.addChild(fsStatic);
  const fsBackground = native('freeSpinBackground', backdrop, { animation: 'idle_landscape' });
  const frame = new Container();
  const leftFrame = sprite('frame');
  leftFrame.anchor.set(1, .5);
  const rightFrame = sprite('frame');
  rightFrame.anchor.set(1, .5);
  rightFrame.scale.x = -1;
  frame.addChild(leftFrame, rightFrame);
  const backgrounds = new Container();
  backgrounds.zIndex = -1;
  const fsBackplates = [];
  for (let column = 0; column < 5; column++) {
    const plate = sprite('reelBackground', { width: 272, height: 1034 });
    plate.x = (column - 2) * CELL_WIDTH;
    backgrounds.addChild(plate);
    const animated = native('fsReelBgAnimation', backgrounds, { x: plate.x, animation: 'fs_level1_idle' });
    if (animated) fsBackplates.push(animated);
  }
  const glow = native('frameGlow', reelArea, { animation: 'x1' });
  if (glow) glow.zIndex = -1.1;
  reelArea.addChild(backgrounds, frame);
  const boardLayer = new Container();
  boardLayer.zIndex = 5;
  const effects = new Container();
  effects.zIndex = 15;
  reelArea.addChild(boardLayer, effects);
  const columns = [];
  const columnMasks = [];
  const cellViews = [];
  for (let column = 0; column < 5; column++) {
    const holder = new Container();
    holder.x = (column - 2) * CELL_WIDTH;
    const mask = new Graphics().beginFill(0xffffff).drawRect(-CELL_WIDTH / 2, -CELL_HEIGHT * 1.5 - 57,
      CELL_WIDTH, CELL_HEIGHT * 3 + 57).endFill();
    mask.x = holder.x;
    boardLayer.addChild(holder, mask);
    holder.mask = mask;
    columns.push(holder);
    columnMasks.push(mask);
    cellViews.push([]);
  }
  const ad = new Container();
  ad.zIndex = 13;
  const adSlices = native('wheelAdSlices', ad, { animation: 'idle' });
  const adFrame = native('wheelAdFrame', ad, { animation: 'idle_lvl_1' });
  const adTokens = native('wheelAdTokenCollect', ad);
  if (adTokens) adTokens.visible = false;
  world.addChild(ad);
  const panel = new Container();
  panel.zIndex = 13;
  const panelSpine = native('jackpotPrizePanel', panel, { animation: 'idle' });
  const panelValues = new Container();
  panel.addChild(panelValues);
  world.addChild(panel);
  const meter = new Container();
  meter.zIndex = 14;
  const meterLevels = native('freeSpinMeterLevels', meter);
  const meterCollect = native('freeSpinMeterCollect', meter, { animation: '00_loop' });
  const meterCounter = label('', 45);
  meterCounter.y = 550;
  meter.addChild(meterCounter);
  world.addChild(meter);
  const spinButton = native('uiSpinButton', ui, { animation: 'idle', skin: 'spin_button' });
  spinButton.eventMode = 'static';
  spinButton.cursor = 'pointer';
  spinButton.hitArea = new Rectangle(-95, -95, 190, 190);
  spinButton.on('pointerdown', () => {
    if (uiState.busy) { hurry(); onQuickStop(); animate(spinButton, 'pressQuickStop'); }
    else if (uiState.canSpin) { animate(spinButton, 'pressSpin'); onSpin(); }
  });
  spinButton.on('pointerup', () => animate(spinButton, uiState.busy ? 'idleSpin' : 'idle', true));
  spinButton.on('pointerupoutside', () => animate(spinButton, uiState.busy ? 'idleSpin' : 'idle', true));

  function makeCell(cell, { sharp = true, dynamic = false } = {}) {
    const group = new Container();
    let id = cell.symbol;
    if (id === SYMBOLS.CASH) id = cell.cashUnits / 2 > 10.99 ? '11_bar3'
      : cell.cashUnits / 2 > 4.99 ? '11_bar2' : 11;
    const nativeId = `sym_${String(id).padStart(2, '0')}${sharp ? '_sharp' : ''}`;
    const image = sprite(textures.has(nativeId) ? nativeId : `sym_${String(id).padStart(2, '0')}_sharp`);
    // Scatter images are 57 pixels taller above the ordinary cell.
    if (cell.symbol === 0) image.y = -28.5;
    group.addChild(image);
    if (cell.token) {
      const token = sprite('symbolToken');
      token.position.set(60, 60);
      group.addChild(token);
      group.tokenSprite = token;
    }
    if (cell.symbol === 11) {
      const value = cell.cashUnits / 2;
      const number = digits(value >= 100 ? String(value) : value.toFixed(2), {
        sheet: value > 10.99 && textures.has('countupsSmallAlt') ? 'countupsSmallAlt' : 'countupsSmall',
        punctuation: value > 10.99 && textures.has('dotandcommaSmallAlt') ? 'dotandcommaSmallAlt' : 'dotandcommaSmall' });
      number.y = 111;
      group.addChild(number);
      group.valueLabel = number;
    }
    group.cell = cell;
    group.image = image;
    group.dynamic = dynamic;
    return group;
  }
  function renderBoard(board) {
    validateBoard(board);
    for (let column = 0; column < 5; column++) {
      clear(columns[column]);
      columns[column].y = 0;
      columnMasks[column].clear().beginFill(0xffffff).drawRect(-136, -558, 272, 1059).endFill();
      cellViews[column] = board[column].map((cell, row) => {
        const view = makeCell(cell);
        view.y = (row - 1) * CELL_HEIGHT;
        columns[column].addChild(view);
        return view;
      });
    }
  }
  async function cellAnimation(column, row, kind = 'land') {
    const view = cellViews[column][row];
    if (!view || view.destroyed) return;
    const config = ANIMATED_SYMBOL[view.cell.symbol];
    if (!config) return;
    const [id, basicSkin, idle, land, win] = config;
    const skin = view.cell.symbol === 11 ? view.cell.cashUnits / 2 > 10.99 ? 'gold_bar_3'
      : view.cell.cashUnits / 2 > 4.99 ? 'gold_bar_2' : 'gold_bar_1' : basicSkin;
    const animated = native(id, view, { skin });
    if (!animated) return;
    view.image.visible = false;
    if (view.valueLabel) view.setChildIndex(view.valueLabel, view.children.length - 1);
    if (view.tokenSprite) view.setChildIndex(view.tokenSprite, view.children.length - 1);
    await animate(animated, kind === 'land' ? land : kind === 'win' ? win : kind);
    if (view.destroyed) return;
    dispose(animated);
    view.image.visible = true;
  }
  function updatePanel(wager = 100) {
    clear(panelValues);
    [20, 50, 250, 5000].forEach((value, index) => {
      const number = digits(value * wager / 100, { sheet: 'moneySymNumbers', punctuation: 'moneySymDotComma',
        advance: 80, punctuationAdvance: 55,
        scale: index === 3 ? 1.3 : index === 2 ? .6 : .55 });
      number.y = [20, -120, -260, -460][index];
      panelValues.addChild(number);
    });
  }
  function updateFeature(feature) {
    featureVisible = !!feature;
    baseStatic.visible = !featureVisible;
    baseBackground.visible = !featureVisible;
    if (fsStatic) fsStatic.visible = featureVisible;
    if (fsBackground) fsBackground.visible = featureVisible;
    frame.visible = !featureVisible;
    if (glow) { glow.visible = featureVisible; if (feature) animate(glow, `x${MULTIPLIERS[feature.level]}`, true); }
    backgrounds.children.forEach(child => { child.visible = fsBackplates.includes(child) === featureVisible; });
    if (feature) fsBackplates.forEach(child => animate(child, `fs_level${feature.level + 1}_idle`, true));
    ad.visible = !featureVisible;
    panel.visible = !featureVisible;
    meter.visible = featureVisible;
    if (feature) {
      meterCounter.text = `FREE SPINS ${feature.remaining}\n×${MULTIPLIERS[feature.level]}`;
      const prefixes = ['x1', 'x2', 'x3', 'x5', 'x25'];
      prefixes.forEach((prefix, index) => animate(meterLevels,
        `${prefix}_${index === feature.level ? '03_active' : index <= feature.unlockedLevel ? '01_ready' : '00_inactive'}`, true, index));
      if (feature.lures > 0) animate(meterCollect, `0${Math.min(16, feature.lures)}_loop`, true);
      else animate(meterCollect, 'onboarding_loop', true);
    }
    resize();
  }
  function resize() {
    if (destroyed) return;
    const width = Math.max(1, element.clientWidth);
    const height = Math.max(1, element.clientHeight);
    app.renderer.resize(width, height);
    currentProjection = projection(width, height);
    const { portrait, scale, fit } = currentProjection;
    world.position.set(width / 2, height / 2);
    world.scale.set(scale);
    ui.position.set(width / 2, height / 2);
    ui.scale.set(fit);
    reelArea.position.set(portrait ? 0 : featureVisible ? 310 : 125,
      portrait ? featureVisible ? 300 : 100 : -100);
    backdrop.position.set(0, height / (2 * scale) - 1600);
    backdrop.scale.set(!portrait && width / height > 2.1 ? 2.5 : 2);
    const backgroundAnimation = portrait ? 'idle_portrait' : 'idle_landscape';
    for (const background of [baseBackground, fsBackground]) {
      if (background && background.state.getCurrent(0)?.animation.name !== backgroundAnimation)
        animate(background, backgroundAnimation, true);
    }
    ad.position.set(portrait ? -370 : -900, portrait ? -800 : 170);
    ad.scale.set(portrait ? .95 : .7);
    panel.position.set(portrait ? 360 : -900, portrait ? -500 : -160);
    panel.scale.set(portrait ? 1 : .75);
    meter.position.set(portrait ? 0 : -800, portrait ? -880 : -300);
    meter.scale.set(portrait ? .9 : .7);
    const landscapeUiMatch = .54;
    spinButton.position.set(portrait ? 0 : width / (2 * fit) - 200 * landscapeUiMatch,
      portrait ? height / (2 * fit) - 390 : 0);
    spinButton.scale.set(portrait ? 1.5 : 1.3 * landscapeUiMatch);
  }

  function setSession(next) {
    cancelGeneration++;
    for (const waiter of [...waiters]) { waiters.delete(waiter); waiter.resolve(); }
    spin = null;
    for (const cue of ['reelSpin', 'reelSpinFs', 'countUpLoop', 'jackpotWheelLoop']) onCue(cue, { stop: true });
    hurryRequested = false;
    clear(effects);
    clear(overlay);
    session = next;
    updateFeature(next.feature);
    updatePanel(next.feature?.wagerCents ?? next.wagerCents ?? next.bets?.[0] ?? 100);
    renderBoard(next.board);
  }
  function setUiState(next) {
    if (next.wagerCents !== undefined && next.wagerCents !== uiState.wagerCents) updatePanel(next.wagerCents);
    uiState = { ...uiState, ...next };
    spinButton.alpha = uiState.canSpin || uiState.busy ? 1 : .55;
    animate(spinButton, uiState.busy ? 'idleSpin' : 'idle', true);
  }
  function startSpin(options = {}) {
    if (!session) throw new Error('Cannot spin before an authoritative session is loaded.');
    hurryRequested = false;
    clear(effects);
    clear(overlay);
    const profile = spinProfile(options);
    spin = { started: performance.now(), profile, generation: cancelGeneration, landed: new Set(),
      previousFeature: session.feature, visualCounter: 0 };
    // Decorative sequence only: paid landing cells are supplied exclusively by settle().
    for (let column = 0; column < 5; column++) {
      clear(columns[column]);
      columns[column].y = 0;
      columnMasks[column].clear().beginFill(0xffffff).drawRect(-136, -501, 272, 1002).endFill();
      for (let row = -3; row <= 3; row++) {
        const view = makeCell({ symbol: 3 + ((row + 3 + column * 3) % 8), cashUnits: 0, token: false }, { sharp: false });
        view.y = row * CELL_HEIGHT;
        columns[column].addChild(view);
      }
    }
    onCue('spinButton');
    onCue(options.freeSpin ? 'reelSpinFs' : 'reelSpin', { loop: true });
  }
  function hurry() { hurryRequested = true; }

  async function landColumn(column, board, activeSpin) {
    if (destroyed || activeSpin.generation !== cancelGeneration) return;
    activeSpin.landed.add(column);
    const holder = columns[column];
    clear(holder);
    const padding = hurryRequested ? 2 : 3;
    const moving = new Container();
    holder.addChild(moving);
    cellViews[column] = [];
    for (let index = -1; index <= padding + 3; index++) {
      const target = index >= -1 && index <= 1;
      const cell = target ? board[column][index + 1]
        : { symbol: 3 + ((index + column) % 8), cashUnits: 0, token: false };
      const view = makeCell(cell);
      view.y = index * CELL_HEIGHT;
      moving.addChild(view);
      if (target) cellViews[column].push(view);
    }
    const distance = padding * CELL_HEIGHT;
    const travel = 1000 * padding / activeSpin.profile.speed;
    await tween(travel, progress => { moving.y = -distance * (1 - progress); });
    onCue(activeSpin.previousFeature ? 'reelStopFs' : 'reelStop');
    await tween(bounceDuration(activeSpin.profile), progress => {
      moving.y = landingBounce(progress * bounceDuration(activeSpin.profile) / 1000, activeSpin.profile);
    });
    moving.y = 0;
    columnMasks[column].clear().beginFill(0xffffff).drawRect(-136, -558, 272, 1059).endFill();
    for (const extra of [...moving.children].slice(3)) dispose(extra);
    await Promise.all(cellViews[column].map((view, row) => cellAnimation(column, row)));
  }
  async function flying(object, from, to, ms = 500, parent = effects) {
    parent.addChild(object);
    await tween(ms, progress => {
      const eased = easeOut(progress);
      object.position.set(from.x + (to.x - from.x) * eased,
        from.y + (to.y - from.y) * eased - Math.sin(progress * Math.PI) * 90);
      object.alpha = 1 - Math.max(0, progress - .8) * 4;
    });
    dispose(object);
  }
  async function showCollectedCash(round) {
    if (!round.cashWinCents) return;
    const collectColumn = round.board.findIndex(column => column.some(cell => cell.symbol === 2));
    if (collectColumn < 0) return;
    const collectRow = round.board[collectColumn].findIndex(cell => cell.symbol === 2);
    const transition = Math.min(2, collectRow);
    await cellAnimation(collectColumn, collectRow, `text_transition_${transition}`);
    onCue('collectSymCollect');
    const destination = positionOf(collectColumn, collectRow);
    const transfers = [];
    for (let column = 0; column < 5; column++) for (let row = 0; row < 3; row++) {
      const cell = round.board[column][row];
      if (cell.symbol !== 11) continue;
      const amount = cell.cashUnits * round.wagerCents / 200;
      transfers.push(flying(digits(amount), positionOf(column, row), destination, 230));
    }
    await Promise.all(transfers);
    const total = digits(round.cashWinCents / 100 / round.multiplier, { scale: 1, advance: 65, punctuationAdvance: 45 });
    total.position.set(destination.x, destination.y - 45);
    effects.addChild(total);
    await cellAnimation(collectColumn, collectRow, 'number_burst');
    onCue('collectSymPay');
    await delay(800);
  }
  async function collectLures(round, previousFeature) {
    if (!previousFeature) return;
    const targetFeature = round.feature;
    const gained = Math.min(16 - previousFeature.lures,
      Math.max(0, (targetFeature?.lures ?? previousFeature.lures) - previousFeature.lures));
    if (!gained) return;
    const target = new Container();
    target.position.copyFrom(meter.position);
    target.x -= reelArea.x;
    target.y -= reelArea.y;
    let collected = 0;
    for (let column = 0; column < 5; column++) for (let row = 0; row < 3; row++) {
      if (round.board[column][row].symbol !== 20 || collected >= gained) continue;
      await delay(200);
      onCue('freeSpinGemDetach');
      const gem = sprite(textures.has('freeSpinFlyingGem') ? 'freeSpinFlyingGem' : 'sym_20_sharp');
      await flying(gem, positionOf(column, row), target.position, 500);
      await cellAnimation(column, row, 'transition_to_empty');
      collected++;
      const count = previousFeature.lures + collected;
      await animate(meterCollect, `0${count}_collect`);
      animate(meterCollect, `0${count}_loop`, true);
      onCue(count % 4 === 0 ? 'freespinProgressUnlock' : 'freespinProgressUpdate');
    }
  }
  async function collectTokens(round) {
    const tokens = [];
    for (let column = 0; column < 5; column++) for (let row = 0; row < 3; row++) {
      if (!round.board[column][row].token) continue;
      const view = cellViews[column][row];
      const from = positionOf(column, row);
      from.x += reelArea.x + 60;
      from.y += reelArea.y + 60;
      if (view.tokenSprite) view.tokenSprite.visible = false;
      tokens.push(flying(sprite('symbolToken'), from, ad.position, 500, overlay));
    }
    if (!tokens.length) return;
    onCue('jackpotTokenDetach');
    await Promise.all(tokens);
    tokenCount += tokens.length;
    onCue('jackpotToken');
    if (adTokens) { adTokens.visible = true; await animate(adTokens, 'token_collect'); adTokens.visible = false; }
    animate(adFrame, `idle_lvl_${tokenCount >= 15 ? 4 : tokenCount >= 10 ? 3 : tokenCount >= 5 ? 2 : 1}`, true);
  }
  async function countWin(amount, { large = false, duration = 800, title } = {}) {
    const group = new Container();
    group.position.set(currentProjection.portrait ? 0 : featureVisible ? -50 : 0, 100);
    overlay.addChild(group);
    const tier = title === 'JUST FOR THE WIN' ? '04_jftwin' : title === 'EPIC WIN' ? '03_epicwin'
      : title === 'MEGA WIN' ? '02_megawin' : title === 'BIG WIN' ? '01_bigwin' : null;
    const titleAnimation = tier ? native('bigWinSpine', group, { animation: `${tier}_appearing` }) : null;
    if (titleAnimation) {
      animate(titleAnimation, `${tier}_appearing`).then(() => {
        if (!titleAnimation.destroyed) animate(titleAnimation, `${tier}_idle`, true);
      });
    }
    const heading = title && !titleAnimation ? label(title, 75) : null;
    if (heading) { heading.y = -180; group.addChild(heading); }
    let number;
    let previous = -1;
    await tween(duration, progress => {
      const cents = Math.round(amount * progress);
      if (cents === previous) return;
      previous = cents;
      if (number) dispose(number);
      number = digits((cents / 100).toFixed(2), { sheet: large ? 'countupBigWin' : 'countups',
        sheetColumns: large ? 15 : 10, punctuation: 'dotandcomma',
        advance: 130, punctuationAdvance: 100, scale: large ? 1.3 : 1 });
      group.addChild(number);
      const factor = .8 + .2 * easeOut(progress);
      number.scale.x *= factor;
      number.scale.y *= factor;
    });
    await delay(hurryRequested ? 120 : large ? 1400 : 600);
    await tween(420, progress => { group.alpha = 1 - progress; });
    dispose(group);
  }
  async function featureModal(round) {
    const entered = round.featureEvents.entered;
    const activated = round.featureEvents.levelActivated;
    const completed = round.featureEvents.completed;
    if (!entered && !activated && !completed) return;
    const layer = new Container();
    overlay.addChild(layer);
    const shade = new Graphics().beginFill(0x001834, .82).drawRect(-2400, -2400, 4800, 4800).endFill();
    layer.addChild(shade);
    if (entered) {
      onCue('freespinIntro');
      const intro = native('FSS', layer, { animation: 'free spins_intro', scale: .75 });
      const text = label('10 FREE SPINS\nCOLLECT GOLDEN LURES\nTO UNLOCK HIGHER MULTIPLIERS', 58);
      text.y = 350;
      layer.addChild(text);
      await delay(intro ? 2500 : 1800);
      updateFeature(round.feature);
      onCue('freespinStart');
    } else if (activated) {
      const value = MULTIPLIERS[round.feature.level];
      const priorValue = MULTIPLIERS[session.feature.level];
      onCue('freespinProgressActivation');
      await Promise.all([
        animate(meterLevels, `x${priorValue}_04_deactivation`, false, session.feature.level),
        animate(meterLevels, `x${value}_02_activation`, false, round.feature.level),
        ...fsBackplates.map(background => animate(background, `fs_level${round.feature.level + 1}_transition`)),
      ]);
      onCue('newLevelPopup');
      const popup = native('freeSpinLevelPopups', layer, { animation: 'popup_appear' });
      const text = label(`×${value} LEVEL STARTS\n5 FREE SPINS`, 80);
      layer.addChild(text);
      await delay(popup ? 2400 : 1800);
      updateFeature(round.feature);
    } else {
      onCue('freespinOutro');
      const total = label('FREE SPINS TOTAL WIN', 72);
      total.y = -260;
      layer.addChild(total);
      await countWin(round.featureEvents.totalWinCents, { duration: 5550, large: true });
      updateFeature(null);
    }
    await tween(400, progress => { layer.alpha = 1 - progress; });
    dispose(layer);
  }
  async function showWheel(round) {
    if (!round.wheel) return;
    onCue('jackpotTrigger');
    const layer = new Container();
    overlay.addChild(layer);
    layer.addChild(new Graphics().beginFill(0x001834, .85).drawRect(-2500, -2500, 5000, 5000).endFill());
    const wheelContainer = new Container();
    wheelContainer.position.set(currentProjection.portrait ? 0 : 350, currentProjection.portrait ? 400 : 40);
    wheelContainer.scale.set(currentProjection.portrait ? 1.1 : .96);
    layer.addChild(wheelContainer);
    const wheel = sprite('jackpotWheel', { width: 1100, height: 1100 });
    wheelContainer.addChild(wheel);
    const wheelAnimation = native('jackpotWheelAnimations', wheelContainer, { scale: .8, animation: 'active_start' });
    await animate(wheelAnimation, 'active_start');
    animate(wheelAnimation, 'active_loop', true);
    onCue('jackpotWheelLoop');
    await tween(2200, progress => { wheel.rotation = -progress * Math.PI * 8; });
    onCue('jackpotWheelSlowdown');
    const pattern = ['SUPER', 'BIG', 'MAJOR', 'BIG', 'MEGA', 'BIG', 'MAJOR', 'BIG', 'MEGA', 'MAJOR', 'BIG', 'MAJOR'];
    const index = pattern.indexOf(round.wheel.prize);
    const startRotation = wheel.rotation;
    const finalRotation = -Math.PI * (12 + index / 6);
    await tween(1800, progress => { wheel.rotation = startRotation + (finalRotation - startRotation) * easeOut(progress); });
    onCue('jackpotWheelLoop', { stop: true });
    onCue('jackpotWheelStop');
    await animate(wheelAnimation, 'active_end');
    const target = `win_${round.wheel.prize === 'SUPER' ? 'diamond' : round.wheel.prize.toLowerCase()}`;
    animate(wheelAnimation, round.wheel.prize === 'SUPER' ? 'diamond_win' : 'win');
    animate(panelSpine, target);
    onCue(round.wheel.prize === 'SUPER' ? 'jackpotWinSuper' : 'jackpotWinRegular');
    await countWin(round.wheelWinCents ?? Math.max(0, round.winCents - round.waysWinCents - round.cashWinCents),
      { large: true, duration: 3200,
      title: round.wheel.prize });
    dispose(layer);
    animate(panelSpine, 'idle', true);
  }
  async function settle(round) {
    validateBoard(round.board);
    const active = spin;
    if (!active) { renderBoard(round.board); session = round; updateFeature(round.feature); return; }
    const generation = active.generation;
    while (!destroyed && cancelGeneration === generation && !hurryRequested
      && performance.now() - active.started < active.profile.minimum) await delay(16);
    if (destroyed || cancelGeneration !== generation) return;
    const landings = [];
    for (let column = 0; column < 5; column++) {
      const offset = active.profile.stops[column] * 1000 / active.profile.speed;
      landings.push((async () => {
        await delay(hurryRequested ? column * 20 : offset);
        if (cancelGeneration !== generation) return;
        await landColumn(column, round.board, active);
      })());
    }
    await Promise.all(landings);
    if (destroyed || cancelGeneration !== generation) return;
    spin = null;
    onCue(active.previousFeature ? 'reelSpinFs' : 'reelSpin', { stop: true });
    await collectLures(round, active.previousFeature);
    if (cancelGeneration !== generation || destroyed) return;
    await collectTokens(round);
    if (cancelGeneration !== generation || destroyed) return;
    await showCollectedCash(round);
    if (cancelGeneration !== generation || destroyed) return;
    if (round.winningCells.length) {
      onCue(round.winCents < round.wagerCents * 1.01 ? 'microWin' : 'countUpLoop');
      const keys = new Set(round.winningCells.map(([column, row]) => `${column},${row}`));
      for (let column = 0; column < 5; column++) for (let row = 0; row < 3; row++)
        cellViews[column][row].alpha = keys.has(`${column},${row}`) ? 1 : .6;
      await Promise.all(round.winningCells.map(([column, row]) => cellAnimation(column, row, 'win')));
    }
    const baseWin = round.waysWinCents + round.cashWinCents;
    if (baseWin) {
      const ratio = baseWin / round.wagerCents;
      const large = ratio >= 15;
      const title = ratio >= 90 ? 'JUST FOR THE WIN' : ratio >= 60 ? 'EPIC WIN' : ratio >= 30 ? 'MEGA WIN' : large ? 'BIG WIN' : undefined;
      if (active.previousFeature && round.multiplier > 1) {
        await countWin(baseWin / round.multiplier, { duration: 1000 });
        onCue('freespinMultiplierBeam');
        const beam = native('freeSpinMultiplierEffect', meter);
        await animate(beam, `x${round.multiplier}_multiplier_${currentProjection.portrait ? 'portrait' : 'landscape'}`);
        dispose(beam);
      }
      if (large) onCue('preBigWin');
      await countWin(baseWin, { large, title, duration: large ? 4000 : ratio >= 8 ? 1000 : ratio >= 3 ? 800 : ratio >= 1.01 ? 500 : 100 });
      onCue(large ? 'bigWinEnd' : 'countUpEnd');
    }
    await showWheel(round);
    if (cancelGeneration !== generation || destroyed) return;
    await featureModal(round);
    if (cancelGeneration !== generation || destroyed) return;
    session = round;
    renderBoard(round.board);
    for (const column of cellViews) for (const view of column) if (view.tokenSprite) view.tokenSprite.visible = false;
    updateFeature(round.feature);
    updatePanel(round.wagerCents);
    clear(effects);
  }

  app.ticker.add(() => {
    if (destroyed) return;
    const now = performance.now();
    for (const waiter of [...waiters]) {
      if (waiter.generation !== cancelGeneration || now >= waiter.until
        || hurryRequested && waiter.until - now > 150) { waiters.delete(waiter); waiter.resolve(); }
    }
    for (const object of animations) if (!object.destroyed) object.update(Math.min(app.ticker.deltaMS, 100) / 1000);
    if (spin) for (let column = 0; column < 5; column++) {
      if (spin.landed.has(column)) continue;
      const distance = rollingDistance(now - spin.started, spin.profile, column);
      columns[column].y = ((distance % CELL_HEIGHT) + CELL_HEIGHT) % CELL_HEIGHT;
    }
  });
  const observer = new ResizeObserver(resize);
  observer.observe(element);
  resize();
  return { setSession, setUiState, startSpin, settle, resize, hurry,
    destroy() {
      if (destroyed) return;
      destroyed = true;
      cancelGeneration++;
      observer.disconnect();
      for (const waiter of waiters) waiter.resolve();
      waiters.clear();
      animations.clear();
      app.destroy(true, { children: true, texture: false, baseTexture: false });
    } };
}
