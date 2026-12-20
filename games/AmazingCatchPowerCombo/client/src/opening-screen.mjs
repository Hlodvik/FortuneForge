import { MAX_WIN_MULTIPLIER } from '../../shared/contract.mjs';
import { CATCH_FEATURES, ENGLISH } from './language.mjs';
import { formatMultiplier } from './typography.mjs';
import './opening-screen.css';

function node(tag, className, text) {
  const el = document.createElement(tag);
  el.className = className;
  if (text) el.textContent = text;
  return el;
}

/** The scene owns the backdrop and the controller's existing Continue gate owns all input. */
export function createOpeningScreen(mount, manifest) {
  const copy = ENGLISH.opening;
  function image(id, alt = '') {
    const el = node('img', 'rr-opening-art');
    el.src = (manifest.textures[id] ?? manifest.images[id]).url;
    el.alt = alt;
    el.draggable = false;
    return el;
  }
  const root = node('section', 'rr-opening');
  const dimmer = node('div', 'rr-opening-dimmer');
  const content = node('div', 'rr-opening-content');
  const header = node('header', 'rr-opening-header');
  const title = node('h1', 'rr-opening-title');
  const logo = image('logo_us', ENGLISH.gameName);
  title.append(logo);
  const cap = node('div', 'rr-opening-rule rr-opening-cap', copy.win);
  cap.append(node('strong', '', `${formatMultiplier(MAX_WIN_MULTIPLIER)}×`));
  header.append(title, cap);

  function lesson(heading, title, description, ...symbols) {
    const article = node('div', 'rr-opening-lesson');
    const art = node('div', 'rr-opening-example');
    art.setAttribute('aria-hidden', 'true');
    art.append(...symbols);
    const text = node('div', 'rr-opening-text');
    text.append(node(heading, '', title), node('p', '', description));
    article.append(art, text);
    return article;
  }
  const basics = node('div', 'rr-opening-basics');
  const prize = node('span', 'rr-opening-prize');
  prize.append(image('originalGoldFish'), node('b', '', 'BIG'));
  basics.append(
    lesson('h2', copy.waysTitle, copy.ways, image('sym_04'), image('originalWild'), image('sym_04')),
    lesson('h2', copy.rodTitle, copy.rod, prize, node('span', 'rr-opening-plus', '+'), image('originalFishingRod')),
  );

  const bonus = node('div', 'rr-opening-bonus');
  bonus.append(node('h2', 'rr-opening-rule', copy.freeSpins), node('p', '', copy.trigger));
  const fish = node('div', 'rr-opening-fish');
  for (const [id, feature] of Object.entries(CATCH_FEATURES)) {
    const item = lesson('h3', feature.title, feature.summary, image(feature.art));
    item.dataset.material = id;
    fish.append(item);
  }
  const footer = node('footer', 'rr-opening-footer');
  const prompt = node('span', 'rr-opening-prompt', copy.continue);
  prompt.setAttribute('aria-hidden', 'true');
  footer.append(node('p', 'rr-opening-extra', copy.extra), prompt, node('p', 'rr-opening-spin', copy.spin));
  content.append(header, basics, bonus, fish, footer);
  root.append(dimmer, content);
  mount.append(root);

  function bounds(el) {
    const parent = mount.getBoundingClientRect(), rect = el.getBoundingClientRect();
    return {x: rect.left - parent.left, y: rect.top - parent.top, width: rect.width, height: rect.height};
  }
  return {
    fade(progress) { root.style.opacity = String(1 - progress); },
    destroy() { root.remove(); },
    get diagnostics() {
      return { visible: root.isConnected, alpha: Number(getComputedStyle(dimmer).opacity), bounds: bounds(dimmer),
        logoBounds: bounds(logo), cardsAlpha: Number(getComputedStyle(content).opacity),
        behindCards: dimmer.nextElementSibling === content };
    },
  };
}
