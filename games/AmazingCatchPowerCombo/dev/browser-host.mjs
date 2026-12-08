import { mountPowerCombo } from '../client/src/entry.mjs';

const container = document.getElementById('game');
try {
  const response = await fetch('/local/session', { credentials: 'same-origin', cache: 'no-store' });
  if (!response.ok) throw new Error('The local session could not be opened.');
  const { csrfToken } = await response.json();
  const transport = (url, options = {}) => fetch(url, {
    ...options, credentials: 'same-origin', cache: 'no-store',
    headers: { ...options.headers, 'X-CSRF-Token': csrfToken },
  });
  const game = await mountPowerCombo({ element: container, transport });
  window.addEventListener('pagehide', () => game.destroy(), { once: true });
} catch (error) {
  container.replaceChildren();
  const message = document.createElement('p');
  message.className = 'acpc-bootstrap-error'; message.textContent = error.message;
  container.append(message);
  const reload = document.createElement('button'); reload.type = 'button'; reload.textContent = 'RELOAD';
  reload.addEventListener('click', () => location.reload()); container.append(reload);
}
