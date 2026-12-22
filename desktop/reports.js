// Two-page lossless previews of the original PDFs. Load only on request.
(() => {
  const link = document.querySelector('.report-link');
  const viewer = document.createElement('dialog');
  if (typeof viewer.showModal !== 'function') return;
  link.setAttribute('aria-haspopup', 'dialog');
  viewer.className = 'viewer report-viewer';
  viewer.setAttribute('aria-labelledby','report-title');
  viewer.innerHTML = `
    <div class="report-toolbar">
      <div class="report-caption">
        <strong id="report-title"></strong>
        <span class="page-count" aria-live="polite"></span>
      </div>
      <div class="report-scale" role="group" aria-label="Zoom">
        <button aria-label="Zoom out" title="Zoom out (−)">−</button>
        <button aria-label="Fit to width" title="Fit to width (0)"></button>
        <button aria-label="Zoom in" title="Zoom in (+)">+</button>
      </div>
      <a class="report-download" download aria-label="Download PDF" title="Download PDF">
        <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5"/></svg>
        <span>Download PDF</span>
      </a>
      <button class="report-close" aria-label="Close report" title="Close report (Esc)" autofocus>×</button>
    </div>
    <div class="report-scroll" tabindex="0" role="region" aria-label="Report pages" aria-keyshortcuts="ArrowUp ArrowDown PageUp PageDown Home End">
      <div class="report-pages"></div>
      <p role="alert" hidden>Preview unavailable. Use Download PDF to read the report.</p>
    </div>`;
  const scroll = viewer.querySelector('.report-scroll');
  const pages = viewer.querySelector('.report-pages');
  const error = scroll.querySelector('[role=alert]');
  const download = viewer.querySelector('.report-download');
  const counter = viewer.querySelector('.page-count');
  const [minus, fit, plus, close] = viewer.querySelectorAll('button');
  const levels = [0.75, 1, 1.25, 1.5, 2, 2.5, 3, 4];
  let index = 1, origin, page;
  function updatePage() {
    if (!pages.lastElementChild) return;
    const next = pages.lastElementChild.getBoundingClientRect().top <
      scroll.getBoundingClientRect().top + scroll.clientHeight / 2 ? 2 : 1;
    if (page !== next) counter.textContent = next + ' / 2';
    page = next;
  }
  function zoom(to, event) {
    index = Math.max(0, Math.min(levels.length - 1, to));
    const box = scroll.getBoundingClientRect();
    const x = event ? event.clientX - box.left : box.width / 2;
    const y = event ? event.clientY - box.top : box.height / 2;
    const before = pages.getBoundingClientRect();
    const across = (x + box.left - before.left) / before.width;
    const down = (y + box.top - before.top) / before.height;
    const scale = levels[index];
    pages.style.width = Math.round(Math.min(856, scroll.clientWidth - 24) * scale) + 'px';
    const after = pages.getBoundingClientRect();
    scroll.scrollLeft += after.left + across * after.width - box.left - x;
    scroll.scrollTop += after.top + down * after.height - box.top - y;
    fit.textContent = Math.round(scale * 100) + '%';
    minus.disabled = index === 0;
    plus.disabled = index === levels.length - 1;
    pages.classList.toggle('enlarged', index > 1);
    updatePage();
  }
  minus.onclick = () => zoom(index - 1);
  plus.onclick = () => zoom(index + 1);
  fit.onclick = () => zoom(1);
  close.onclick = () => viewer.close();
  scroll.addEventListener('scroll',updatePage,{passive:true});
  scroll.onclick = event => {
    if (event.target === scroll) viewer.close();
    else if (event.target.tagName === 'IMG') zoom(index > 1 ? 1 : 4, event);
  };
  viewer.addEventListener('keydown', event => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const step = Math.round(scroll.clientHeight * 0.87);
    const move = {
      ArrowDown: [0,60], ArrowUp: [0,-60], ArrowLeft: [-60,0], ArrowRight: [60,0],
      PageDown: [0,step], PageUp: [0,-step]
    }[event.key];
    if (event.key === '+' || event.key === '=') zoom(index + 1);
    else if (event.key === '-') zoom(index - 1);
    else if (event.key === '0') zoom(1);
    else if (event.key === 'Home') scroll.scrollTop = 0;
    else if (event.key === 'End') scroll.scrollTop = scroll.scrollHeight;
    else if (move) scroll.scrollBy(...move);
    else return;
    event.preventDefault();
  });
  window.addEventListener('resize', () => { if (viewer.open) zoom(index); });
  viewer.addEventListener('close', () => {
    pages.replaceChildren();
    link.focus({preventScroll:true});
    window.scrollTo({top:origin,behavior:'instant'});
  });
  link.addEventListener('click', event => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const match = link.pathname.match(/^\/assets\/premaster-(pass|caution|fail)\.pdf$/);
    if (!match) return;
    event.preventDefault();
    origin = window.scrollY;
    const verdict = match[1], title = verdict[0].toUpperCase() + verdict.slice(1) + ' report';
    viewer.querySelector('#report-title').textContent = title;
    download.href = link.href;
    error.hidden = true;
    pages.hidden = false;
    for (const n of [1,2]) {
      const img = new Image(1786,2526);
      img.alt = title + ', page ' + n + ' of 2';
      img.onerror = () => {
        if (!pages.contains(img)) return;
        pages.hidden = true;
        error.hidden = false;
      };
      img.src = '/assets/reports/' + verdict + '-' + n + '.webp';
      pages.append(img);
    }
    if (!viewer.isConnected) document.body.append(viewer);
    viewer.showModal();
    zoom(1);
    scroll.scrollTo(0,0);
    updatePage();
  });
})();
