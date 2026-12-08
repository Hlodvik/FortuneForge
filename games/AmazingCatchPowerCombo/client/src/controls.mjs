import { TOKEN_FEATURES } from '../../shared/contract.mjs';

const PHASE_BUSY = new Set(['requesting', 'presenting', 'recovering']);
const SYMBOL_NAMES = { 3: 'Red fish', 4: 'Orange fish', 5: 'Rainbow trout', 6: 'Green fish',
  7: 'Blue fish', 8: 'Ace', 9: 'King', 10: 'Queen', 11: 'Jack', 12: 'Ten' };

/** Accessible intent controls; outcomes and settlement are owned by the controller/server. */
export function createControls(element, { mediaManifest, english = {}, onAction = () => {} } = {}) {
  if (!element || !mediaManifest) throw new TypeError('Controls require a mount and original media manifest.');
  const abort = new AbortController();
  const signal = abort.signal;
  let destroyed = false, state = { phase: 'loading', session: null, wagerMinor: 20, winMinor: 0,
    autoRemaining: 0, turbo: false, sound: true, music: true, effects: true, paused: false };
  let modalKind = null, returnFocus = null, continueVisible = false;
  const word = (key, fallback = '') => english[key] ?? fallback;
  const emit = (type, payload) => { if (!destroyed) onAction(type, payload); };
  const node = (tag, className, text) => {
    const item = document.createElement(tag);
    if (className) item.className = className;
    if (text !== undefined) item.textContent = text;
    return item;
  };
  const listen = (target, event, callback) => target.addEventListener(event, callback, { signal });
  const money = minor => {
    const value = Number.isFinite(minor) ? minor / 100 : 0;
    try { return new Intl.NumberFormat('en-US', { style: 'currency', currency: state.session?.currency ?? 'USD',
      minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value); }
    catch { return value.toFixed(2); }
  };
  const image = (id, alt, className = '') => {
    const descriptor = mediaManifest.byGroup?.paytableResources?.textures?.[id]
      ?? mediaManifest.textures?.[id] ?? mediaManifest.images?.[id];
    if (!descriptor?.url) throw new Error(`Required original control/help media is missing: ${id}`);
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
  element.appendChild(ui);
  ui.addEventListener('click', event => {
    const control = event.target instanceof Element ? event.target.closest('button,input,select') : null;
    if (!control || control.matches(':disabled,.acpc-continue-hit,[data-action="spin"]')) return;
    emit('menu-sound');
  }, { capture: true, signal });
  const toolbar = node('div', 'acpc-hit-areas');
  const hits = {};
  const hitLabels = { spin: 'Spin', auto: word('ui_autoplayHeader', 'Autoplay'), bet: word('ui_betHeader', 'Bet'),
    turbo: word('ui_advSetQuickSpin', 'Quick Spin'), menu: word('ui_settingsHeader', 'Settings'),
    sound: word('ui_settingsAllSounds', 'All sounds') };
  for (const [id, label] of Object.entries(hitLabels)) {
    const hit = button('', () => activate(id), 'acpc-hit');
    hit.dataset.action = id; hit.setAttribute('aria-label', label); hit.title = label;
    hit.hidden = true;
    toolbar.appendChild(hit); hits[id] = hit;
  }
  ui.appendChild(toolbar);
  const values = {};
  for (const [id, key] of [['balance', 'ui_balanceField'], ['wager', 'ui_betField'], ['win', 'ui_winField']]) {
    const holder = node('div', `acpc-value acpc-value-${id}`);
    const label = node('span', 'acpc-value-label', word(key, id.toUpperCase()));
    const amount = node('strong', 'acpc-value-amount', money(0));
    holder.hidden = true; holder.append(label, amount); ui.appendChild(holder);
    values[id] = { holder, amount };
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
  loading.appendChild(image('logo_us', word('gameName', 'Amazing Catch Power Combo'), 'acpc-loading-logo'));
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
  const close = button('', () => closeModal(), 'acpc-dialog-close'); close.setAttribute('aria-label', 'Close');
  close.appendChild(image('uiMenuBarIconCloseTexture', '', 'acpc-close-image'));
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
    if (hits[id].disabled || continueVisible || destroyed) return;
    if (id === 'spin') emit('spin');
    else if (id === 'auto' && state.autoRemaining > 0) emit('stop-autoplay');
    else if (id === 'auto') openModal('auto');
    else if (id === 'bet') openModal('bet');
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
    content.replaceChildren();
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
    content.replaceChildren();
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
    for (const [kind, key, icon] of [['help', 'ui_paytableHeader', 'uiMenuBarIconPaytableTexture'],
      ['settings', 'ui_settingsHeader', 'uiMenuBarIconSettingsTexture'], ['auto', 'ui_autoplayHeader', 'uiMenuBarIconAutoPlayTexture'],
      ['bet', 'ui_betHeader', 'uiMenuBarIconBetTexture']]) {
      const item = button('', () => openModal(kind), 'acpc-menu-item');
      item.dataset.menuKind = kind;
      item.append(image(icon, '', 'acpc-menu-icon'), node('span', '', word(key)));
      list.appendChild(item);
    }
    content.appendChild(list);
  }
  function betDialog() {
    showModal('bet', word('ui_betHeader', 'BET'));
    const grid = node('div', 'acpc-bet-grid');
    for (const wagerMinor of state.session?.wagerOptions ?? []) {
      const item = button(money(wagerMinor), () => { emit('wager', { wagerMinor }); closeModal(); });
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
    const submit = node('button', 'acpc-dialog-button acpc-primary', 'START AUTOPLAY');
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
    const caption = node('caption', '', `${word('common_valCurrency', 'All pay values shown in ')}${state.session?.currency ?? ''}`);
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
    section('moneySymbolSectionHeader', Array.from({ length: 7 }, (_, i) => `moneySymbolRule${i + 1}`), [['sym30', word('moneySymbolImageLabel')]]);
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
    }
    for (const item of dialog.querySelectorAll('[data-start-auto]')) item.disabled = state.phase !== 'ready';
    for (const item of dialog.querySelectorAll('[data-menu-kind]')) {
      item.disabled = item.dataset.menuKind === 'bet' && lockedWager;
      if (item.dataset.menuKind === 'auto') item.disabled = PHASE_BUSY.has(state.phase) && !state.autoRemaining;
    }
    for (const item of dialog.querySelectorAll('[data-setting]')) item.checked = Boolean(state[item.dataset.setting]);
    for (const item of dialog.querySelectorAll('[data-recover]')) item.disabled = state.phase === 'recovering';
    for (const item of dialog.querySelectorAll('[data-pay-multiplier]')) item.textContent = money(Math.round(Number(item.dataset.payMultiplier) * state.wagerMinor));
    for (const item of dialog.querySelectorAll('[data-auto-remaining]')) item.textContent = `${state.autoRemaining} SPINS REMAINING`;
  }
  function update(next) {
    if (destroyed) return;
    state = { ...state, ...next };
    const busy = PHASE_BUSY.has(state.phase), inactive = ['loading', 'destroyed', 'error'].includes(state.phase);
    hits.spin.disabled = inactive || state.phase === 'recovering' || !state.session;
    hits.spin.setAttribute('aria-label', busy ? 'Stop reels or skip win count' : 'Spin');
    hits.bet.disabled = inactive || busy || Boolean(state.session?.feature) || state.autoRemaining > 0 || !state.session;
    hits.auto.disabled = inactive || busy && !state.autoRemaining || !state.session;
    hits.auto.setAttribute('aria-label', state.autoRemaining > 0 ? word('ui_autoAdvStop', 'Stop Autoplay') : word('ui_autoplayHeader', 'Autoplay'));
    hits.menu.disabled = inactive;
    hits.sound.disabled = state.phase === 'destroyed'; hits.turbo.disabled = inactive;
    hits.turbo.setAttribute('aria-pressed', String(Boolean(state.turbo)));
    hits.sound.setAttribute('aria-pressed', String(Boolean(state.sound)));
    values.balance.amount.textContent = money(state.session?.balanceMinor ?? 0);
    values.wager.amount.textContent = money(state.wagerMinor);
    values.win.amount.textContent = money(state.winMinor);
    autoBadge.textContent = state.autoRemaining > 0 ? String(state.autoRemaining) : '';
    autoBadge.hidden = !state.autoRemaining;
    if (state.phase === 'error' && modalKind !== 'error') openModal('error');
    else if (state.phase === 'ready' && modalKind === 'error') closeModal();
    syncModalControls();
    status.textContent = state.phase === 'error' ? word('common_msgLostConnection')
      : state.autoRemaining > 0 ? `${state.autoRemaining} autoplay spins remaining` : '';
  }
  function setLayout(layout) {
    if (destroyed || !layout) return;
    for (const [id, item] of Object.entries(hits)) {
      const rect = layout.rects?.[id]; item.hidden = !rect;
      if (rect) Object.assign(item.style, { left: `${rect.x}px`, top: `${rect.y}px`, width: `${rect.width}px`, height: `${rect.height}px` });
    }
    for (const [id, value] of Object.entries(values)) {
      const anchor = layout.anchors?.[id]; value.holder.hidden = !anchor;
      if (anchor) Object.assign(value.holder.style, { left: `${anchor.x}px`, top: `${anchor.y}px`,
        fontSize: `${Math.max(8, anchor.fontSize)}px`, width: `${anchor.width ?? 180}px` });
    }
    const auto = layout.rects?.auto;
    if (auto) Object.assign(autoBadge.style, { left: `${auto.x + auto.width * .8}px`, top: `${auto.y + auto.height * .04}px`,
      fontSize: `${Math.max(10, auto.width * .22)}px` });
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
      if (dialog.open) dialog.close();
      ui.remove();
    } };
}
