/** Safe native continuation: never use Spin to skip a presentation because it
 * may finish before the pointer arrives and turn the input into a paid wager. */
export async function waitForReady(page, { timeout = 180_000 } = {}) {
  const deadline = Date.now() + timeout;
  let stableSince = 0;
  while (Date.now() < deadline) {
    const state = await page.evaluate(() => {
      const root = document.querySelector('.acpc-root');
      const gate = document.querySelector('.acpc-continue-hit');
      return { phase: root?.dataset.phase, bonus: root?.dataset.bonus,
        gateVisible: !!gate && !gate.hidden, gateClickable: !!gate && !gate.hidden && !gate.disabled,
        error: document.querySelector('.acpc-dialog[data-kind="error"][open]')?.textContent };
    });
    if (state.phase === 'error') throw new Error(`Game entered an error while waiting: ${state.error ?? state.phase}`);
    if (state.gateVisible) {
      stableSince = 0;
      if (state.gateClickable) await page.locator('.acpc-continue-hit').click();
    } else if (state.phase === 'ready' && state.bonus === 'false') {
      stableSince ||= Date.now();
      if (Date.now() - stableSince > 400) return;
    } else stableSince = 0;
    await new Promise(resolve => setTimeout(resolve, 80));
  }
  throw new Error('The real game/legitimate bonus continuation did not finish within three minutes');
}
