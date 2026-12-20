import { TOKEN_FEATURES } from '../../shared/contract.mjs';
import { PRIZE_IDS, prizeLabel } from './prize-panel.mjs';
import { FISH_SYMBOLS } from './fish-symbols.mjs';
import { ENGLISH } from './language.mjs';
import { createDomNumberRenderer, formatAmount, formatMultiplier } from './typography.mjs';

const PHASE_BUSY = new Set(['requesting', 'presenting', 'recovering']);
const SYMBOL_NAMES = { ...Object.fromEntries(FISH_SYMBOLS.map(({ id, name }) => [id, name])),
  8: 'Ace', 9: 'King', 10: 'Queen', 11: 'Jack', 12: 'Ten' };

/** Accessible intent controls; outcomes and settlement are owned by the controller/server. */
export function createControls(element, { mediaManifest, english = ENGLISH, onAction = () => {} } = {}) {
  if (!element || !mediaManifest) throw new TypeError('Controls require a mount and original media manifest.');
  const abort = new AbortController();
  const signal = abort.signal;
  const numbers = createDomNumberRenderer(mediaManifest);
  let destroyed = false, state = { phase: 'loading', session: null, wagerMinor: 20, winMinor: 0,
    autoRemaining: 0, turbo: false, sound: true, music: true, effects: true, paused: false };
  let modalKind = null, returnFocus = null, continueVisible = false;
  const word = (key, fallback = '') => english[key] ?? ENGLISH[key] ?? fallback;
  const emit = (type, payload) => { if (!destroyed) onAction(type, payload); };
  const node = (tag, className, text) => {
    const item = document.createElement(tag);
    if (className) item.className = className;
    if (text !== undefined) item.textContent = text;
    return item;
  };
  const icon = id => {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('fill', 'none'); svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '1.8'); svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    const paths = {
      menu: ['M5 12h.01M12 12h.01M19 12h.01'],
      help: ['M4 4h6l2 2 2-2h6v15h-6l-2 2-2-2H4z', 'M12 6v15'],
      settings: ['M4 6h16M4 12h16M4 18h16', 'M8 3v6M16 9v6M10 15v6'],
      auto: ['M19 8a8 8 0 1 0 1 7', 'M19 3v5h-5'],
      bet: ['M4 5h16v14H4z', 'M4 9h16M8 14h3'],
      turbo: ['M14 2 5 14h6l-1 8 9-12h-6z'],
      sound: ['M4 9h4l5-4v14l-5-4H4z'],
    };
    for (const d of paths[id] ?? paths.menu) {
      const path = document.createElementNS(svg.namespaceURI, 'path'); path.setAttribute('d', d); svg.appendChild(path);
    }
    if (id === 'sound') {
      for (const [d, className] of [['M17 8a6 6 0 0 1 0 8M20 5a10 10 0 0 1 0 14', 'acpc-sound-waves'],
        ['M17 9l5 6M22 9l-5 6', 'acpc-sound-muted']]) {
        const path = document.createElementNS(svg.namespaceURI, 'path');
        path.setAttribute('d', d); path.setAttribute('class', className); svg.appendChild(path);
      }
    }
    return svg;
  };
  const listen = (target, event, callback) => target.addEventListener(event, callback, { signal });
  const money = formatAmount;
  const image = (id, alt, className = '') => {
    const descriptor = mediaManifest.byGroup?.paytableResources?.textures?.[id]
      ?? mediaManifest.textures?.[id] ?? mediaManifest.images?.[id];
    if (!descriptor?.url) throw new Error(`Required control/help media is missing: ${id}`);
    const item = node('img', className);
    item.src = descriptor.url; item.alt = alt; item.draggable = false;
    return item;
  };
  const button = (text, action, className = 'acpc-dialog-button') => {
    const item = node('button', className, text);
    item.type = 'button';
    listen(item, 'click', action);
    return item;
  };
  const ui = node('div', 'acpc-interface');
  const dialogFrame = mediaManifest.textures?.originalMenuFrame ?? mediaManifest.textures?.originalInformationFrame;
  if (dialogFrame?.url) ui.style.setProperty('--rr-dialog-frame', `url(${JSON.stringify(dialogFrame.url)})`);
  if (dialogFrame?.cssSlices) ui.style.setProperty('--rr-dialog-slices', Array.isArray(dialogFrame.cssSlices)
    ? dialogFrame.cssSlices.join(' ') : String(dialogFrame.cssSlices));
  element.appendChild(ui);
  ui.addEventListener('click', event => {
    const control = event.target instanceof Element ? event.target.closest('button,input,select') : null;
    if (!control || control.matches(':disabled,.acpc-continue-hit,[data-action="spin"]')) return;
    emit('menu-sound');
  }, { capture: true, signal });
  const toolbar = node('div', 'acpc-hit-areas');
  const hits = {};
  const hitLabels = { spin: word('ui_spin'), auto: word('ui_autoplayHeader', 'Autoplay'), bet: 'Choose wager',
    betMinus: 'Decrease wager', betPlus: 'Increase wager',
    turbo: word('ui_advSetQuickSpin', 'Quick Spin'), menu: word('ui_settingsHeader', 'Settings'),
    sound: word('ui_settingsAllSounds', 'All sounds') };
  for (const [id, label] of Object.entries(hitLabels)) {
    const hit = button('', () => activate(id), 'acpc-hit');
    hit.dataset.action = id; hit.setAttribute('aria-label', label); hit.title = label;
    hit.hidden = true;
    toolbar.appendChild(hit); hits[id] = hit;
    if (['menu', 'sound'].includes(id)) { hit.classList.add('acpc-system-hit'); hit.appendChild(icon(id)); }
    if (id === 'turbo') hit.setAttribute('role', 'switch');
  }
  ui.appendChild(toolbar);
  const cabinetWager = node('span', 'acpc-cabinet-wager');
  cabinetWager.setAttribute('aria-hidden', 'true'); cabinetWager.hidden = true; ui.appendChild(cabinetWager);
  const values = {};
  for (const [id, key] of [['balance', 'ui_balanceField'], ['wager', 'ui_betField'], ['win', 'ui_winField']]) {
    const holder = node('div', `acpc-value acpc-value-${id}`);
    const label = node('span', 'acpc-value-label', word(key, id.toUpperCase()));
    const amount = node('strong', 'acpc-value-amount', money(0));
    holder.hidden = true; holder.append(label, amount); ui.appendChild(holder);
    values[id] = { holder, amount };
    numbers.render(amount, money(0));
  }
  const status = node('div', 'acpc-sr-only');
  status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite'); ui.appendChild(status);
  const autoBadge = node('span', 'acpc-auto-count');
  autoBadge.setAttribute('aria-hidden', 'true'); ui.appendChild(autoBadge);
  const continueHit = button('', () => {
    if (!continueVisible || continueHit.disabled) return;
    continueHit.disabled = true; emit('continue');
  }, 'acpc-continue-hit');
  continueHit.hidden = true;
  continueHit.setAttribute('aria-label', word('common_pressAnywhereToContinue', 'Press anywhere to continue'));
  ui.appendChild(continueHit);

  const loading = node('div', 'acpc-loading');
  loading.appendChild(image('logo_us', word('gameName', 'REEL RICHES'), 'acpc-loading-logo'));
  const loadingText = node('div', 'acpc-loading-text', word('common_loading', 'LOADING'));
  const progress = node('div', 'acpc-loading-track');
  progress.setAttribute('role', 'progressbar'); progress.setAttribute('aria-label', word('common_loading', 'Loading'));
  progress.setAttribute('aria-valuemin', '0'); progress.setAttribute('aria-valuemax', '100');
  const fill = node('div', 'acpc-loading-fill'); progress.appendChild(fill);
  loading.append(loadingText, progress); ui.appendChild(loading);

  const dialog = node('dialog', 'acpc-dialog');
  dialog.setAttribute('aria-modal', 'true'); dialog.setAttribute('aria-labelledby', 'acpc-dialog-title');
  const header = node('header', 'acpc-dialog-header');
  const heading = node('h1', 'acpc-dialog-title'); heading.id = 'acpc-dialog-title';
  const close = button('×', () => closeModal(), 'acpc-dialog-close'); close.setAttribute('aria-label', 'Close');
  header.append(heading, close);
  const content = node('div', 'acpc-dialog-content');
  dialog.append(header, content); ui.appendChild(dialog);
  listen(dialog, 'cancel', event => { event.preventDefault(); if (modalKind !== 'error') closeModal(); });
  listen(dialog, 'click', event => {
    if (event.target !== dialog || modalKind === 'error') return;
    const rect = dialog.getBoundingClientRect();
    if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) closeModal();
  });
  listen(dialog, 'close', () => {
    if (!destroyed && modalKind) closeModal();
  });

  function activate(id) {
    if (hits[id].disabled || continueVisible || destroyed || modalKind) return;
    if (id === 'spin') emit('spin');
    else if (id === 'auto' && state.autoRemaining > 0) emit('stop-autoplay');
    else if (id === 'auto') openModal('auto');
    else if (id === 'bet') openModal('bet');
    else if (id === 'betMinus' || id === 'betPlus') {
      if (state.phase !== 'ready' || state.session?.feature || state.autoRemaining > 0) return;
      const options = state.session?.wagerOptions ?? [], index = options.indexOf(state.wagerMinor);
      const wagerMinor = index < 0 ? undefined : options[index + (id === 'betPlus' ? 1 : -1)];
      if (Number.isSafeInteger(wagerMinor) && wagerMinor > 0) emit('wager', { wagerMinor });
    }
    else if (id === 'menu') openModal('menu');
    else if (id === 'sound') emit('sound', { value: !state.sound });
    else if (id === 'turbo') emit('turbo', { value: !state.turbo });
  }
  function showModal(kind, title) {
    const wasOpen = Boolean(modalKind);
    if (!wasOpen) returnFocus = document.activeElement;
    modalKind = kind;
    dialog.dataset.kind = kind;
    heading.textContent = title;
    numbers.forgetWithin(content); content.replaceChildren();
    close.hidden = kind === 'error';
    if (!dialog.open) {
      if (typeof dialog.showModal === 'function') dialog.showModal();
      else dialog.setAttribute('open', '');
    }
    if (!wasOpen) emit('pause', { value: true });
  }
  function closeModal() {
    if (!modalKind || destroyed) return;
    modalKind = null;
    if (dialog.open) dialog.close();
    numbers.forgetWithin(content); content.replaceChildren();
    emit('pause', { value: false });
    if (returnFocus?.isConnected && !returnFocus.disabled) returnFocus.focus({ preventScroll: true });
    returnFocus = null;
  }
  function openModal(kind) {
    if (destroyed || state.phase === 'loading' || state.phase === 'destroyed') return;
    if (modalKind === 'error' && kind !== 'error') return;
    if (kind === 'bet' && (PHASE_BUSY.has(state.phase) || state.session?.feature)) return;
    if (kind === 'menu') menuDialog();
    else if (kind === 'bet') betDialog();
    else if (kind === 'auto') autoplayDialog();
    else if (kind === 'settings') settingsDialog();
    else if (kind === 'help') helpDialog();
    else if (kind === 'error') errorDialog();
    syncModalControls();
    queueMicrotask(() => {
      if (!destroyed && modalKind === kind) dialog.querySelector('button:not([hidden]):not(:disabled),input:not(:disabled)')?.focus({ preventScroll: true });
    });
  }
  function menuDialog() {
    showModal('menu', word('ui_settingsHeader', 'SETTINGS'));
    const list = node('nav', 'acpc-menu');
    for (const [kind, key] of [['help', 'ui_paytableHeader'], ['settings', 'ui_settingsHeader'],
      ['auto', 'ui_autoplayHeader'], ['bet', 'ui_betHeader']]) {
      const item = button('', () => openModal(kind), 'acpc-menu-item');
      item.dataset.menuKind = kind;
      const mark = icon(kind); mark.classList.add('acpc-menu-icon');
      item.append(mark, node('span', '', word(key)));
      list.appendChild(item);
    }
    content.appendChild(list);
  }
  function betDialog() {
    showModal('bet', word('ui_betHeader', 'BET'));
    const grid = node('div', 'acpc-bet-grid');
    for (const wagerMinor of state.session?.wagerOptions ?? []) {
      const item = button(money(wagerMinor), () => { emit('wager', { wagerMinor }); closeModal(); });
      numbers.render(item, money(wagerMinor));
      item.dataset.wagerMinor = String(wagerMinor);
      item.setAttribute('aria-pressed', String(wagerMinor === state.wagerMinor));
      grid.appendChild(item);
    }
    content.appendChild(grid);
  }
  function autoplayDialog() {
    showModal('auto', word('ui_autoplayHeader', 'AUTOPLAY'));
    if (state.autoRemaining > 0) {
      const remaining = node('p', 'acpc-autoplay-status');
      remaining.dataset.autoRemaining = '';
      content.append(remaining, button(word('ui_autoAdvStop', 'Stop Autoplay'), () => { emit('stop-autoplay'); closeModal(); }));
      return;
    }
    const form = node('form', 'acpc-autoplay-form');
    const countLabel = node('label', 'acpc-field-label', 'Number of spins');
    const count = node('select'); count.name = 'count';
    for (const number of [10, 25, 50, 100]) { const option = node('option', '', String(number)); option.value = String(number); count.appendChild(option); }
    countLabel.appendChild(count); form.appendChild(countLabel);
    const limits = [ ['lossLimitMinor', 'ui_autoAdvCondition1'], ['winLimitMinor', 'ui_autoAdvCondition2'],
      ['singleWinLimitMinor', 'ui_autoAdvCondition3'] ];
    for (const [name, key] of limits) {
      const label = node('label', 'acpc-field-label', word(key));
      const input = node('input'); input.type = 'number'; input.name = name; input.min = '0'; input.step = '.01';
      input.inputMode = 'decimal'; input.placeholder = word('ui_autoLimit3', 'NO LIMIT');
      listen(input, 'input', () => input.setCustomValidity(''));
      label.appendChild(input); form.appendChild(label);
    }
    const submit = node('button', 'acpc-dialog-button acpc-primary', 'START AUTOSPIN');
    submit.type = 'submit'; submit.dataset.startAuto = ''; form.appendChild(submit);
    listen(form, 'submit', event => {
      event.preventDefault();
      if (state.phase !== 'ready' || !form.reportValidity()) return;
      const request = { count: Number(count.value) };
      for (const [name] of limits) {
        const input = form.elements.namedItem(name);
        const raw = input.value.trim();
        const minor = raw === '' ? 0 : Math.round(Number(raw) * 100);
        if (raw !== '' && (!/^\d+(?:\.\d{1,2})?$/.test(raw) || !Number.isSafeInteger(minor) || minor < 0)) {
          input.setCustomValidity('Enter an amount with up to two decimal places.'); input.reportValidity(); return;
        }
        request[name] = minor;
      }
      emit('autoplay', request); closeModal();
    });
    content.appendChild(form);
  }
  function settingsDialog() {
    showModal('settings', word('ui_settingsHeader', 'SETTINGS'));
    const group = node('div', 'acpc-settings');
    for (const [id, key] of [['sound', 'ui_settingsAllSounds'], ['music', 'ui_settingsMusic'],
      ['effects', 'ui_settingsSoundEffects'], ['turbo', 'ui_advSetQuickSpin']]) {
      const label = node('label', 'acpc-setting');
      const input = node('input'); input.type = 'checkbox'; input.checked = Boolean(state[id]); input.dataset.setting = id;
      listen(input, 'change', () => emit(id, { value: input.checked }));
      label.append(node('span', '', word(key)), input); group.appendChild(label);
    }
    group.appendChild(button(document.fullscreenElement ? 'EXIT FULL SCREEN' : 'FULL SCREEN', () => emit('fullscreen')));
    content.appendChild(group);
    if (mediaManifest.music) {
      const music = mediaManifest.music;
      const credit = node('p', 'acpc-music-credit', 'Music: ');
      for (const [text, href, suffix] of [[music.title, music.sourceUrl, ' by '],
        [music.composer, music.composerUrl, ' · '], [music.license, music.licenseUrl, '']]) {
        const link = node('a', '', text); link.href = href; link.target = '_blank'; link.rel = 'noopener noreferrer';
        credit.append(link, document.createTextNode(suffix));
      }
      content.appendChild(credit);
    }
  }
  function section(titleKey, paragraphs, images = []) {
    const item = node('section', 'acpc-help-section');
    item.appendChild(node('h2', '', word(titleKey)));
    if (images.length) {
      const strip = node('div', 'acpc-help-images');
      for (const [id, alt] of images) strip.appendChild(image(id, alt, 'acpc-help-image'));
      item.appendChild(strip);
    }
    for (const key of paragraphs) if (word(key)) item.appendChild(node('p', '', word(key)));
    content.appendChild(item);
    return item;
  }
  function helpDialog() {
    showModal('help', word('ui_paytableHeader', 'PAYTABLE'));
    section('generalTitle', ['general1', 'general2']);
    const pay = node('section', 'acpc-help-section');
    pay.appendChild(node('h2', '', word('common_symbolPayout', 'SYMBOL PAYOUT')));
    const table = node('table', 'acpc-paytable');
    const caption = node('caption', '', word('common_valCurrency', 'Amounts at the current wager'));
    table.appendChild(caption);
    const head = node('thead'); const row = node('tr');
    row.appendChild(node('th', '', 'Symbol'));
    for (const count of [6, 5, 4, 3]) { const th = node('th', '', String(count)); th.scope = 'col'; row.appendChild(th); }
    head.appendChild(row); table.appendChild(head);
    const body = node('tbody');
    for (const [symbol, pays] of Object.entries(state.session?.paytable ?? {})) {
      const tr = node('tr');
      const name = node('th'); name.scope = 'row'; name.appendChild(image(`sym${symbol}`,
        mediaManifest.symbolNames?.[symbol] ?? SYMBOL_NAMES[symbol] ?? 'Paying symbol', 'acpc-pay-symbol'));
      tr.appendChild(name);
      for (const count of [6, 5, 4, 3]) { const td = node('td'); td.dataset.payMultiplier = String(pays[count]); tr.appendChild(td); }
      body.appendChild(tr);
    }
    table.appendChild(body); pay.append(table, node('p', '', word('common_waysWin'))); content.appendChild(pay);
    section('wildSectionHeader', ['wildSubstitution1', 'wildSubstitution2'], [['wildPaytable', word('wildImageLabel')]]);
    const prizes = section('moneySymbolSectionHeader', ['moneySymbolRule1', 'moneySymbolRule2', 'moneySymbolRule3'], [['sym30', word('moneySymbolImageLabel')]]);
    const prizeList = node('dl', 'acpc-prize-list');
    for (const id of PRIZE_IDS) {
      const name = node('dt', '', prizeLabel(id)), value = node('dd'); value.dataset.namedPrize = id;
      const multiplier = node('span'); multiplier.dataset.prizeMultiplier = '';
      const amount = node('span'); amount.dataset.prizeAmount = '';
      value.append(multiplier, document.createTextNode(' wager · '), amount);
      prizeList.append(name, value);
    }
    prizes.appendChild(prizeList);
    section('collectSymbolSectionHeader', ['collectSymbolRule1', 'collectSymbolRule2', 'collectSymbolRule3'], [['sym2', word('collectSymbolImageLabel')]]);
    const tokenLabels = { giantReels: 'tokensymbolImageLabel1', multiCollect: 'tokensymbolImageLabel2', cashReel: 'tokensymbolImageLabel3' };
    section('tokenSymbolsSectionHeader', ['tokenSymbolsRule1', 'tokenSymbolsRule2'],
      Object.entries(TOKEN_FEATURES).map(([id, feature]) => [`sym${id}`, word(tokenLabels[feature])]));
    section('freespinsTriggerSectionHeader', ['freespinsTriggerRule1', 'freespinsTriggerRule2', 'freespinsTriggerRule3']);
    section('freespinsSectionHeader', Array.from({ length: 5 }, (_, i) => `freespinsRule${i + 1}`));
    section('freespinsGiantReelFeatureSectionHeader', ['freespinsGiantReelFeatureRule1'], [['giantReel', word('tokensymbolImageLabel1')]]);
    section('freespinsMultiCollectSectionHeader', ['freespinsMulticollectRule1'], [['multiCollect', word('tokensymbolImageLabel2')]]);
    section('freespinsCashreelFeatureSectionHeader', ['freespinsCashreelFeatureRule1'], [['cashReel', word('tokensymbolImageLabel3')]]);
    section('waysSectionHeader', [], [['paytebleWays', word('waysSectionHeader')]]);
    content.appendChild(node('p', 'acpc-help-footnote', word('common_malfunction')));
  }
  function errorDialog() {
    const technical = state.error?.mode === 'technical' || state.mode === 'technical'
      || ['load-failed', 'invalid-reply', 'invalid-response', 'protocol', 'state-version', 'client-error'].includes(state.error?.code);
    showModal('error', word(technical ? 'common_msgTechnicalError' : 'common_msgLostConnection', 'Lost Connection'));
    content.appendChild(node('p', 'acpc-error-caption', word('common_msgReload', 'RELOAD')));
    const reload = button(word('common_msgReload', 'RELOAD'), () => emit('recover'), 'acpc-dialog-button acpc-primary');
    reload.dataset.recover = ''; content.appendChild(reload);
  }
  function syncModalControls() {
    const lockedWager = state.phase !== 'ready' || Boolean(state.session?.feature) || state.autoRemaining > 0;
    for (const item of dialog.querySelectorAll('[data-wager-minor]')) {
      item.disabled = lockedWager;
      item.setAttribute('aria-pressed', String(Number(item.dataset.wagerMinor) === state.wagerMinor));
      numbers.refresh(item);
    }
    for (const item of dialog.querySelectorAll('[data-start-auto]')) item.disabled = state.phase !== 'ready';
    for (const item of dialog.querySelectorAll('[data-menu-kind]')) {
      item.disabled = item.dataset.menuKind === 'bet' && lockedWager;
      if (item.dataset.menuKind === 'auto') item.disabled = PHASE_BUSY.has(state.phase) && !state.autoRemaining;
    }
    for (const item of dialog.querySelectorAll('[data-setting]')) item.checked = Boolean(state[item.dataset.setting]);
    for (const item of dialog.querySelectorAll('[data-recover]')) item.disabled = state.phase === 'recovering';
    for (const item of dialog.querySelectorAll('[data-pay-multiplier]')) numbers.render(item, money(Math.round(Number(item.dataset.payMultiplier) * state.wagerMinor)));
    for (const item of dialog.querySelectorAll('[data-auto-remaining]')) item.textContent = `${state.autoRemaining} SPINS REMAINING`;
    for (const item of dialog.querySelectorAll('[data-named-prize]')) {
      const multiplier = state.session?.moneyPrizes?.[item.dataset.namedPrize];
      if (Number.isFinite(multiplier)) {
        numbers.render(item.querySelector('[data-prize-multiplier]'), `${formatMultiplier(multiplier)}×`);
        numbers.render(item.querySelector('[data-prize-amount]'), money(Math.round(multiplier * state.wagerMinor)));
      }
    }
  }
  function update(next) {
    if (destroyed) return;
    state = { ...state, ...next };
    const busy = PHASE_BUSY.has(state.phase), inactive = ['loading', 'destroyed', 'error'].includes(state.phase);
    hits.spin.disabled = inactive || state.phase === 'recovering' || !state.session;
    hits.spin.setAttribute('aria-label', busy ? 'Stop reels or skip win count' : hitLabels.spin);
    hits.bet.disabled = inactive || busy || Boolean(state.session?.feature) || state.autoRemaining > 0 || !state.session;
    const wagerIndex = state.session?.wagerOptions?.indexOf(state.wagerMinor) ?? -1;
    hits.betMinus.disabled = hits.bet.disabled || state.phase !== 'ready' || wagerIndex <= 0;
    hits.betPlus.disabled = hits.bet.disabled || state.phase !== 'ready' || wagerIndex < 0 || wagerIndex >= state.session.wagerOptions.length - 1;
    hits.bet.setAttribute('aria-label', `Choose wager: ${money(state.wagerMinor)}`);
    hits.auto.disabled = inactive || busy && !state.autoRemaining || !state.session;
    hits.auto.setAttribute('aria-label', state.autoRemaining > 0 ? word('ui_autoAdvStop', 'Stop Autoplay') : word('ui_autoplayHeader', 'Autoplay'));
    hits.auto.dataset.running = String(state.autoRemaining > 0);
    hits.menu.disabled = inactive;
    hits.sound.disabled = state.phase === 'destroyed'; hits.turbo.disabled = inactive;
    hits.turbo.setAttribute('aria-checked', String(Boolean(state.turbo)));
    hits.turbo.setAttribute('aria-label', state.turbo ? 'Fast speed; switch to normal' : 'Normal speed; switch to fast');
    hits.sound.setAttribute('aria-pressed', String(Boolean(state.sound)));
    numbers.render(values.balance.amount, money(state.session?.balanceMinor ?? 0));
    numbers.render(values.wager.amount, money(state.wagerMinor));
    numbers.render(cabinetWager, money(state.wagerMinor), { maxWidth: cabinetWager.clientWidth || Infinity });
    numbers.render(values.win.amount, money(state.winMinor));
    numbers.render(autoBadge, state.autoRemaining > 0 ? String(state.autoRemaining) : '');
    autoBadge.hidden = !state.autoRemaining;
    if (state.phase === 'error' && modalKind !== 'error') openModal('error');
    else if (state.phase === 'ready' && modalKind === 'error') closeModal();
    syncModalControls();
    status.textContent = state.phase === 'error' ? word('common_msgLostConnection')
      : state.autoRemaining > 0 ? `${state.autoRemaining} autospins remaining` : '';
  }
  function setLayout(layout) {
    if (destroyed || !layout) return;
    for (const [id, item] of Object.entries(hits)) {
      const rect = layout.rects?.[id]; item.hidden = !rect;
      if (rect) Object.assign(item.style, { left: `${rect.x}px`, top: `${rect.y}px`, width: `${rect.width}px`, height: `${rect.height}px` });
    }
    for (const [id, value] of Object.entries(values)) {
      const anchor = layout.anchors?.[id]; value.holder.hidden = !anchor || id === 'wager' && Boolean(layout.cabinetControls);
      if (anchor) Object.assign(value.holder.style, { left: `${anchor.x}px`, top: `${anchor.y}px`,
        fontSize: `${Math.max(8, anchor.fontSize)}px`, width: `${anchor.width ?? 180}px` });
      if (anchor) numbers.refresh(value.amount, { maxWidth: (anchor.width ?? 180) * .96 });
    }
    if (layout.portrait && layout.anchors?.balance && layout.anchors?.win) {
      const rootBounds = element.getBoundingClientRect(), scaleX = rootBounds.width / (element.clientWidth || rootBounds.width || 1);
      const buttonRight = Math.max(...['menu', 'sound'].filter(id => !hits[id].hidden)
        .map(id => (hits[id].getBoundingClientRect().right - rootBounds.left) / (scaleX || 1)), 0);
      const winBounds = values.win.holder.getBoundingClientRect();
      const winLeft = (winBounds.left - rootBounds.left) / (scaleX || 1);
      const left = buttonRight + 10, right = winLeft - 10;
      if (right > left) {
        const anchor = layout.anchors.balance, width = Math.min(anchor.width ?? 180, right - left);
        const center = Math.max(left + width / 2, Math.min(anchor.x, right - width / 2));
        Object.assign(values.balance.holder.style, { left: `${center}px`, width: `${width}px` });
        numbers.refresh(values.balance.amount, { maxWidth: width * .96 });
      }
    }
    const wagerRect = layout.cabinetControls?.wagerAmount; cabinetWager.hidden = !wagerRect;
    if (wagerRect) Object.assign(cabinetWager.style, { left: `${wagerRect.x}px`, top: `${wagerRect.y}px`,
      width: `${wagerRect.width}px`, height: `${wagerRect.height}px`,
      fontSize: `${Math.max(8, Math.min(wagerRect.fontSize ?? wagerRect.height * .58, wagerRect.height * .75))}px` });
    if (wagerRect) numbers.refresh(cabinetWager, { maxWidth: wagerRect.width - 4 });
    ui.dataset.cabinet = String(Boolean(layout.cabinetControls));
    const auto = layout.rects?.auto;
    if (auto) Object.assign(autoBadge.style, { left: `${auto.x + auto.width * .8}px`, top: `${auto.y + auto.height * .04}px`,
      fontSize: `${Math.max(10, auto.width * .22)}px` });
    if (auto) numbers.refresh(autoBadge);
    ui.dataset.orientation = layout.orientation ?? (layout.portrait ? 'portrait' : 'landscape');
  }
  function showLoading(value = 0) {
    if (destroyed) return;
    const ratio = typeof value === 'number' ? value : value.ratio ?? value.progress ?? 0;
    const percent = Math.round(Math.max(0, Math.min(1, ratio)) * 100);
    loading.hidden = false; fill.style.width = `${percent}%`; progress.setAttribute('aria-valuenow', String(percent));
  }
  function hideLoading() { if (!destroyed) loading.hidden = true; }
  function setContinue(visible, kind = '') {
    if (destroyed) return;
    continueVisible = Boolean(visible); continueHit.hidden = !continueVisible; continueHit.disabled = false;
    continueHit.dataset.kind = kind;
    ui.toggleAttribute('data-startup', continueVisible && kind === 'startup');
    toolbar.inert = continueVisible;
    if (continueVisible && !modalKind) continueHit.focus({ preventScroll: true });
  }
  listen(document, 'keydown', event => {
    if (destroyed) return;
    if (modalKind && event.key === 'Tab') {
      const focusable = [...dialog.querySelectorAll('button,input,select,a[href],[tabindex]')]
        .filter(item => !item.disabled && !item.hidden && item.getClientRects().length && item.tabIndex >= 0);
      const first = focusable[0], last = focusable.at(-1);
      if (!first) { event.preventDefault(); return; }
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
      return;
    }
    if (modalKind || event.repeat || ![' ', 'Spacebar'].includes(event.key)
        || /^(INPUT|TEXTAREA|SELECT|BUTTON)$/.test(event.target.tagName) || event.target.isContentEditable) return;
    if (continueVisible) { event.preventDefault(); continueHit.click(); }
    else if (!hits.spin.disabled) { event.preventDefault(); emit('spin'); }
  });
  update(state); showLoading(0);
  return { update, setLayout, showLoading, hideLoading, setContinue,
    get modalOpen() { return Boolean(modalKind); },
    destroy() {
      if (destroyed) return;
      destroyed = true; abort.abort();
      numbers.destroy();
      if (dialog.open) dialog.close();
      ui.remove();
    } };
}
