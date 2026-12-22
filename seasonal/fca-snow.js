/* Cosmetic date gate only. Defer this file once per document. */
(() => {
  'use strict';
  const root = document.documentElement;
  const key = Symbol.for('audio.finalcheck.snow2026');
  if (root[key]) return;
  const start = Date.parse('2026-12-22T00:00:00Z');
  const end   = Date.parse('2026-12-31T00:00:00Z');
  const header = document.querySelector('header.topbar');
  const content = document.querySelector('main.container, main .container');
  if (!header || !content) return;
  let timer, veil;
  function fit() {
    if (!veil) return;
    const bounds = content.getBoundingClientRect();
    const gutter = Math.min(bounds.left, root.clientWidth - bounds.right);
    veil.style.setProperty('--fca-snow-top', Math.ceil(header.getBoundingClientRect().height) + 'px');
    veil.style.setProperty('--fca-snow-width', Math.max(0, Math.min(106, Math.floor(gutter) - 16)) + 'px');
  }
  const observer = new ResizeObserver(fit);
  observer.observe(header);
  observer.observe(content);
  observer.observe(root);
  function dispose() {
    clearTimeout(timer);
    veil?.remove();
    veil = null;
    window.removeEventListener('pageshow', sync);
    document.removeEventListener('visibilitychange', sync);
    observer.disconnect();
    delete root[key];
  }
  function sync() {
    clearTimeout(timer);
    const now = Date.now();
    if (now >= end || root.hasAttribute('data-fca-no-snow')) return dispose();
    if (now >= start) {
      if (!veil?.isConnected) {
        veil = document.createElement('div');
        veil.className = 'fca-snow-2026';
        veil.setAttribute('aria-hidden','true');
        for (const edge of ['top','bottom']) {
          const strip = document.createElement('span');
          strip.className = 'snow-' + edge;
          veil.append(strip);
        }
        fit();
        // The company cover paints its own opaque backdrop. Paint the frame
        // before its content. Other pages have negative-layer backgrounds.
        if (document.body.classList.contains('company')) document.body.prepend(veil);
        else document.body.append(veil);
      }
    } else {
      veil?.remove();
      veil = null;
    }
    const next = now < start ? start : end;
    timer = setTimeout(sync, Math.min(next - now, 2147483647));
  }
  root[key] = dispose;
  window.addEventListener('pageshow', sync);
  document.addEventListener('visibilitychange', sync);
  sync();
})();
