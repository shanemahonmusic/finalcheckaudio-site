(() => {
  const menu = document.querySelector('.menu-toggle');
  const nav = menu.closest('nav');
  const open = () => menu.getAttribute('aria-expanded') === 'true';
  function collapse(returnFocus) {
    menu.setAttribute('aria-expanded', 'false');
    if (returnFocus) menu.focus();
  }
  menu.hidden = false;
  menu.addEventListener('click', () => menu.setAttribute('aria-expanded', !open()));
  document.addEventListener('click', event => {
    if (open() && !menu.contains(event.target)) collapse(false);
  });
  document.addEventListener('focusin', event => {
    if (open() && !nav.contains(event.target)) collapse(false);
  });
  document.addEventListener('keydown', event => {
    if (open() && event.key === 'Escape') collapse(true);
  });
  matchMedia('(max-width: 1000px)').addEventListener('change', () => collapse(false));
  window.addEventListener('pageshow', () => collapse(false));
  document.querySelector('#y').textContent = new Date().getFullYear();

  // Preserve incoming campaign tags across the catalogue, without storing them,
  // forwarding personal parameters, or changing the app's Stripe destination.
  for (const link of document.querySelectorAll('a[href^="/"]')) {
    if (!['/', '/desktop/', '/final-check/', '/plugins/'].includes(link.pathname) && !link.pathname.startsWith('/plugins/')) continue;
    const url = new URL(link.href);
    for (const [key, value] of new URLSearchParams(location.search)) {
      if (/^utm_[a-z_]+$/i.test(key)) url.searchParams.set(key, value);
    }
    if (url.search) link.href = url.pathname + url.search + url.hash;
  }

  const media = window.playMedia || {};
  for (const img of document.querySelectorAll('img[data-editor]')) {
    const item = media[img.dataset.editor];
    if (!item?.editor) continue;
    const home = img.closest('.range-editors');
    if (!home && item.small) {
      img.sizes = img.closest('.catalogue') ? '(max-width:736px) 90vw, 31vw' : '(max-width:760px) 90vw, 56vw';
      img.srcset = item.small + ' 648w, ' + item.editor + ' ' + img.getAttribute('width') + 'w';
    }
    img.src = home && item.small ? item.small : item.editor;
    const trigger = img.closest('.editor');
    if (trigger) trigger.hidden = false;
  }
  // A partial or unapproved recording must never advertise listening.
  const mix = media.collection;
  const files = mix?.audio?.files;
  const approved = mix?.approved === true && Array.isArray(files) &&
    files.length === 2 && files.every(url => typeof url === 'string' && url.trim()) &&
    files[0].trim() !== files[1].trim();
  const link = document.querySelector('.collection-hero .listen-link');
  if (approved && link && window.PlaySeriesPlayer) {
    const station = document.querySelector('#listen');
    const player = station.querySelector('#comparison');
    link.hidden = station.hidden = false;
    station.querySelector('h2').textContent = mix.title || '';
    window.PlaySeriesPlayer.mount(player, { ...mix.audio, type:'collection', name:'The Play Series' });
    player.querySelector('.ps-play').after(station.querySelector('.mix-title'));
    const focusPlayer = () => {
      if (location.hash === '#listen') {
        station.scrollIntoView({block:'center'});
        player.querySelector('.ps-play').focus({preventScroll:true});
      }
    };
    window.addEventListener('hashchange', focusPlayer);
    link.addEventListener('click', event => {
      if (location.hash === '#listen' && !event.metaKey && !event.ctrlKey && !event.shiftKey) {
        event.preventDefault();
        focusPlayer();
      }
    });
    window.addEventListener('load', focusPlayer, {once:true});
  }
  // The desktop catalogue uses the same real screenshots as the app page.
  const report = document.querySelector('#verdict-preview');
  if (report) {
    const choices = document.querySelector('.verdict-options');
    const pdf = document.querySelector('.report-link');
    choices.hidden = false;
    for (const option of choices.querySelectorAll('button')) {
      option.addEventListener('click', () => {
        for (const button of choices.querySelectorAll('button')) {
          button.setAttribute('aria-pressed', button === option);
        }
        const verdict = option.textContent.toUpperCase();
        report.alt = 'Premaster ' + verdict + ' verdict';
        report.src = option.dataset.image;
        pdf.hidden = !option.dataset.report;
        if (!pdf.hidden) {
          pdf.href = option.dataset.report;
          pdf.setAttribute('aria-label', 'View example report for ' + option.textContent);
        }
        report.closest('button').setAttribute('aria-label', 'Enlarge ' + report.alt);
      });
    }
  }

  const viewer = document.createElement('dialog');
  viewer.className = 'viewer';
  viewer.setAttribute('aria-label','Image viewer');
  viewer.innerHTML = `<div class="viewer-bar">
    <button aria-label="Previous image">‹</button><button aria-label="Next image">›</button>
    <button aria-label="Zoom in">+</button><button aria-label="Close" autofocus>×</button>
  </div><div class="viewer-view" tabindex="0" role="region" aria-label="Image detail"><img alt=""></div>`;
  document.body.append(viewer);
  const [prev, next, zoom, close] = viewer.querySelectorAll('button');
  const frame = viewer.querySelector('.viewer-view');
  const display = viewer.querySelector('img');
  let group, current, launcher;
  function changeZoom(enlarge) {
    frame.classList.toggle('zoom', enlarge);
    zoom.textContent = enlarge ? '−' : '+';
    zoom.setAttribute('aria-label', enlarge ? 'Zoom out' : 'Zoom in');
    frame.scrollLeft = (frame.scrollWidth - frame.clientWidth) / 2;
    frame.scrollTop = (frame.scrollHeight - frame.clientHeight) / 2;
  }
  function show(index) {
    current = (index + group.length) % group.length;
    const target = group[current];
    display.src = media[target.dataset.editor]?.editor || target.src;
    display.alt = target.alt;
    next.hidden = prev.hidden = group.length === 1;
    changeZoom(false);
  }
  const images = [...document.querySelectorAll('img[data-lightbox]')];
  for (const img of images) {
    const trigger = img.closest('button') || img;
    if (trigger === img) {
      img.tabIndex = 0;
      img.setAttribute('role','button');
      img.setAttribute('aria-label','Enlarge ' + img.alt);
      img.addEventListener('keydown', event => {
        if (['Enter',' '].includes(event.key)) {
          event.preventDefault();
          img.click();
        }
      });
    }
    trigger.setAttribute('aria-haspopup','dialog');
    trigger.addEventListener('click', () => {
      launcher = trigger;
      group = images.filter(el => el.dataset.lightbox === img.dataset.lightbox && el.hasAttribute('src'));
      show(group.indexOf(img));
      viewer.showModal();
    });
  }
  prev.onclick = () => show(current - 1);
  next.onclick = () => show(current + 1);
  zoom.onclick = display.onclick = () => changeZoom(!frame.classList.contains('zoom'));
  close.onclick = () => viewer.close();
  viewer.addEventListener('click', event => {
    if (event.target === frame || event.target === viewer) viewer.close();
  });
  viewer.addEventListener('close', () => {
    // The native dialog restores keyboard focus synchronously. Its close event
    // may arrive after the next control has already received focus.
    if (viewer.open) return;
    display.removeAttribute('src');
    if (document.activeElement === document.body) launcher.focus({preventScroll:true});
  });
  viewer.addEventListener('keydown', event => {
    if (frame.classList.contains('zoom') && event.key.startsWith('Arrow')) {
      event.preventDefault();
      frame.scrollBy({
        left: ({ArrowLeft:-80, ArrowRight:80})[event.key] || 0,
        top: ({ArrowUp:-80, ArrowDown:80})[event.key] || 0
      });
      return;
    }
    if (group.length === 1) return;
    if (event.key === 'ArrowLeft') show(current - 1);
    if (event.key === 'ArrowRight') show(current + 1);
  });

  const demo = document.querySelector('.demo-video');
  if (demo) {
    const start = document.querySelector('.demo-start');
    start.hidden = false;
    start.onclick = () => {
      demo.focus({preventScroll:true});
      demo.play().catch(() => { start.hidden = true; });
    };
    demo.addEventListener('play', () => { start.hidden = true; });
    demo.addEventListener('ended', () => { start.hidden = false; });
    const videos = [...document.querySelectorAll('video')];
    const channel = window.BroadcastChannel && new BroadcastChannel('fca-audition');
    function pauseOthers(active) {
      videos.forEach(video => { if (video !== active) video.pause(); });
    }
    if (channel) channel.onmessage = () => pauseOthers();
    for (const video of videos) video.addEventListener('play', () => {
      pauseOthers(video);
      channel?.postMessage('pause');
    });
    document.addEventListener('visibilitychange', () => { if (document.hidden) pauseOthers(); });
  }
})();
