(() => {
  const key = document.body.dataset.product;
  const media = window.playMedia?.[key] || {};
  const title = document.querySelector('h1').textContent;
  if (key === 'collection') return;

  const hasURL = value => typeof value === 'string' && value.trim().length > 0;
  const stage = document.querySelector('.stage');
  const map = stage.querySelector('.editor-map');
  const image = map.querySelector('img');
  const hint = stage.querySelector('.guide-hint');
  const watch = stage.querySelector('.watch');
  const [start, back] = watch.children;
  const movie = stage.querySelector('.tour');
  const canWatch = (key === 'groove' ? media.performanceApproved : media.tourApproved) === true &&
    [media.video, media.poster, media.captions].every(hasURL);
  const topics = document.querySelector('.topics');
  const notes = document.querySelector('#guide-notes');
  const panels = Array.from(notes.children);

  let illustrated = image.hasAttribute('src') && hasURL(media.editor);
  function showGuide() {
    movie.pause();
    movie.hidden = back.hidden = true;
    map.hidden = hint.hidden = start.hidden = false;
  }

  function textOnly() {
    illustrated = false;
    map.hidden = hint.hidden = true;
    topics.classList.remove('illustrated');
    if (!canWatch) {
      stage.hidden = true;
    } else if (!movie.src) {
      movie.controls = false;
      movie.hidden = false;
    }
  }

  const channel = canWatch && window.BroadcastChannel && new BroadcastChannel('fca-audition');
  const guideState = window.installGuideTransport(movie, () => {
    if (pending || !movie.paused) pauseMovie();
    else playMovie();
  });
  const status = stage.querySelector('.video-status');
  let pending = false, generation = 0;
  function pauseMovie() {
    ++generation;
    pending = false;
    movie.pause();
    guideState('paused');
  }
  function unavailable() {
    pauseMovie();
    status.textContent = 'Couldn’t start playback. Press Retry or use the video controls.';
    guideState('failed');
  }
  function playMovie() {
    if (!canWatch || pending || !movie.paused) return;
    status.textContent = '';
    map.hidden = hint.hidden = true;
    movie.controls = true;
    movie.hidden = false;
    if (!movie.src) {
      const track = document.createElement('track');
      track.kind = 'captions';
      track.srclang = 'en';
      track.label = 'English';
      track.default = true;
      track.src = media.captions;
      track.addEventListener('error', () => {status.textContent = 'Captions are unavailable.';});
      movie.append(track);
      movie.src = media.video;
    } else if (movie.error) movie.load();
    start.hidden = true;
    back.hidden = !illustrated;
    watch.hidden = !illustrated;
    const attempt = ++generation;
    pending = true;
    guideState('loading');
    movie.play().catch(() => { if (generation === attempt) unavailable(); });
  }
  if (canWatch) {
    movie.poster = media.poster;
    watch.hidden = false;
    movie.addEventListener('play', () => {
      if (!movie.paused) channel?.postMessage('pause');
    });
    movie.addEventListener('playing', () => {
      if (movie.paused) return;
      pending = false;
      guideState('playing');
    });
    movie.addEventListener('pause', () => {
      if (movie.paused && !movie.error && !status.textContent) {
        pending = false;
        guideState('paused');
      }
    });
    movie.addEventListener('error', unavailable);
    watch.addEventListener('click', () => {
      if (!back.hidden) {
        pauseMovie();
        showGuide();
        status.textContent = '';
      } else {
        playMovie();
        movie.focus({preventScroll:true});
      }
    });
    if (channel) channel.onmessage = pauseMovie;
    document.addEventListener('visibilitychange', () => { if (document.hidden) pauseMovie(); });
    window.addEventListener('pagehide', e => {
      pauseMovie();
      if (!e.persisted) channel?.close();
    });
  }

  // Coordinates use the centre, width and height in the native editor image.
  // A separate crop can show a smaller detail of a wide control group.
  const width = Number(image.getAttribute('width'));
  const height = Number(image.getAttribute('height'));
  const buttons = [];
  const spots = [];

  function select(index) {
    panels.forEach((panel, i) => {
      panel.setAttribute('aria-hidden', i !== index);
      buttons[i].setAttribute('aria-pressed', i === index);
      spots[i]?.setAttribute('aria-pressed', i === index);
    });
  }

  function guideButton(parent, group, index) {
    const button = document.createElement('button');
    button.type = 'button';
    button.setAttribute('aria-controls', notes.id);
    button.addEventListener('click', () => {
      select(index);
      if (canWatch) {
        playMovie();
        if (group === spots) movie.focus({preventScroll:true});
        return;
      }
      const bounds = notes.getBoundingClientRect();
      if (bounds.top < 84 || bounds.bottom > innerHeight) {
        notes.scrollIntoView({block:'center'});
      }
    });
    button.addEventListener('keydown', event => {
      const destinations = {
        ArrowLeft: (index + group.length - 1) % group.length,
        ArrowRight: (index + 1) % group.length, Home: 0, End: group.length - 1
      };
      if (!Object.hasOwn(destinations, event.key)) return;
      event.preventDefault();
      const next = group[destinations[event.key]];
      next.focus();

    });
    group.push(button);
    parent.append(button);
    return button;
  }

  panels.forEach((panel, index) => {
    const name = panel.querySelector('h2').textContent;
    const choice = guideButton(topics, buttons, index);
    choice.className = 'topic';
    choice.textContent = name;
    if (!illustrated) return;

    const [x, y, w, h] = panel.dataset.area.split(' ').map(Number);
    const spot = guideButton(map, spots, index);
    spot.className = 'spot';
    spot.setAttribute('aria-label', 'Explore ' + name);
    Object.assign(spot.style, {
      left: x / width * 100 + '%', top: y / height * 100 + '%',
      width: w / width * 100 + '%', height: h / height * 100 + '%'
    });

    const [cx, cy, cw, ch] = (panel.dataset.crop || panel.dataset.area).split(' ').map(Number);
    const crop = document.createElement('span');
    crop.className = 'detailcrop';
    crop.setAttribute('aria-hidden', 'true');
    const left = (cx - cw / 2) / (width - cw) * 100;
    const top = (cy - ch / 2) / (height - ch) * 100;
    Object.assign(crop.style, {
      aspectRatio: cw + ' / ' + ch,
      backgroundPosition: left + '% ' + top + '%',
      backgroundSize: width / cw * 100 + '% auto'
    });
    choice.prepend(crop);
  });

  notes.classList.add('interactive');
  select(panels.findIndex(panel => panel.hasAttribute('data-initial')));
  topics.hidden = false;
  if (illustrated) {
    hint.hidden = false;
    topics.style.setProperty('--capture', 'url(' + JSON.stringify(media.editor) + ')');
    topics.classList.add('illustrated');
    image.addEventListener('error', textOnly);
  }
  if (!illustrated || (image.complete && !image.naturalWidth)) textOnly();
})();
