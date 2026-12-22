/* Play Series • one shared clock, one-shot, aligned renders. */
(() => {
  'use strict';

  let clock;
  const players = new Set();
  const channel = window.BroadcastChannel && new BroadcastChannel('fca-audition');

  function silence(except) {
    for (const player of players) if (player !== except) player.pause();
    for (const media of document.querySelectorAll('audio, video')) {
      if (media !== except && !media.paused) media.pause();
    }
  }
  function takeFocus(target) {
    silence(target);
    channel?.postMessage('pause');
  }
  if (channel) channel.onmessage = () => silence();
  document.addEventListener('play', ({ target }) => {
    if (target instanceof HTMLMediaElement && !target.paused) takeFocus(target);
  }, true);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) silence();
  });
  window.addEventListener('pagehide', () => silence());

  const svg = d => '<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" fill="currentColor"><path d="' + d + '"/></svg>';
  const icons = {
    Play: svg('M6 3 21 12 6 21Z'),
    Pause: svg('M5 4H10V20H5ZM14 4H19V20H14Z'),
    Cancel: svg('M5 5H19V19H5Z'),
    Replay: svg('M5 5.9V2H3v8h8V8H5.94a7 7 0 1 1-.79 5H3.13A9 9 0 1 0 5 5.9Z'),
    Retry: svg('M5 5.9V2H3v8h8V8H5.94a7 7 0 1 1-.79 5H3.13A9 9 0 1 0 5 5.9Z')
  };
  function timecode(seconds) {
    // Resampling a whole second can round down by one sample.
    const s = Math.floor(Math.round(seconds * 1000) / 1000);
    return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
  }

  // A constant-sum crossfade avoids the +3 dB centre lift of equal-power
  // curves with correlated material. Carry the current ramp through rapid edits.
  function ramp(track, target, at, seconds = 0.015) {
    const { gain, from, to, start, end } = track;
    const value = at >= end ? to : from + (to - from) * Math.max(0, (at - start) / (end - start));
    gain.cancelScheduledValues(at);
    // A replacement exactly on the previous end still needs that ramp:
    // cancelScheduledValues removes an event at an equal timestamp too.
    if (at <= end) gain.linearRampToValueAtTime(value, at);
    else gain.setValueAtTime(value, at);
    gain.linearRampToValueAtTime(target, at + seconds);
    Object.assign(track, { from: value, to: target, start: at, end: at + seconds });
  }

  // decodeAudioData resamples to the output device. Compare the original
  // WAV or FLAC dimensions first so it cannot hide a source-rate mismatch.
  function dimensions(bytes) {
    const view = new DataView(bytes);
    const tag = at => String.fromCharCode(...new Uint8Array(bytes, at, 4));
    if (tag(0) === 'fLaC' && (view.getUint8(4) & 127) === 0) {
      // FLAC STREAMINFO packs rate, channels and the high four frame bits.
      const header = view.getUint32(18);
      return {
        rate: header >>> 12,
        channels: ((header >>> 9) & 7) + 1,
        frames: (header & 15) * 2 ** 32 + view.getUint32(22)
      };
    }
    if (tag(0) !== 'RIFF' || tag(8) !== 'WAVE') return null;
    let rate, channels, stride, size;
    for (let p = 12; p + 8 <= bytes.byteLength;) {
      const length = view.getUint32(p + 4, true);
      if (p + 8 + length > bytes.byteLength) throw new Error('Incomplete WAV');
      if (tag(p) === 'fmt ' && length >= 16) {
        channels = view.getUint16(p + 10, true);
        rate = view.getUint32(p + 12, true);
        stride = view.getUint16(p + 20, true);
      }
      if (tag(p) === 'data') size = length;
      p += 8 + length + (length & 1);
    }
    if (!rate || !channels || !stride || !size || size % stride) throw new Error('Invalid WAV');
    return { rate, channels, frames: size / stride };
  }

  function mount(root, { name, type, files, duration = 0, peaks = [] }) {
    const collection = type === 'collection';
    const labels = collection ? ['Original', 'The Play Series'] : ['Dry', 'Wet'];
    if (!['collection', 'texture', 'afterparty'].includes(type) ||
        !Array.isArray(files) || files.length !== 2 || !files[0] || !files[1]) {
      throw new Error('Invalid comparison configuration');
    }
    const buttons = list => list.map(label => '<button type="button">' + label + '</button>').join('');
    root.classList.add('ps-player');
    root.setAttribute('role', 'group');
    root.setAttribute('aria-label', name + ' audio preview');
    root.innerHTML = `
      <div class="ps-transport">
        <button class="ps-play" type="button"></button>
        <div class="ps-timeline">
          ${collection ? '' : '<canvas aria-hidden="true"></canvas>'}
          <input class="ps-seek" type="range" min="0" step="0.01" value="0" aria-label="Playback position">
        </div>
        <span class="ps-time" aria-hidden="true"></span>
        ${collection ? '' : `<button class="ps-replay" type="button" aria-label="Replay from the start">${icons.Replay}</button>`}
      </div>
      <div class="ps-switch">${buttons(labels)}</div>
      <span class="ps-status" role="status"></span>`;
    const find = selector => root.querySelector(selector);
    const playButton = find('.ps-play');
    const replayButton = find('.ps-replay');
    const seek = find('.ps-seek');
    const elapsed = find('.ps-time');
    const status = find('.ps-status');
    const options = root.querySelectorAll('.ps-switch button');
    const canvas = find('canvas');
    const ctx = canvas?.getContext('2d');
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    let state = 'idle', selected = 0;
    let cursor = 0, run = null, frame, lastDraw = 0;
    let buffers, pending;
    let path, colour, rest;

    function setState(next, message = '') {
      state = root.dataset.state = next;
      status.textContent = message;
      const action = { playing: 'Pause', loading: 'Cancel', ended: 'Replay', error: 'Retry' }[next] || 'Play';
      playButton.innerHTML = icons[action];
      playButton.setAttribute('aria-label', action + (next === 'loading' ? ' loading ' : ' ') + name);
      playButton.title = playButton.getAttribute('aria-label');
    }

    function buildWave() {
      if (!ctx) return;
      const scale = Math.min(2, window.devicePixelRatio || 1);
      const width = canvas.clientWidth, height = canvas.clientHeight;
      if (!width || !height) return;
      canvas.width = Math.round(width * scale);
      canvas.height = Math.round(height * scale);
      const style = getComputedStyle(canvas);
      colour = style.color;
      rest = style.getPropertyValue('--ps-rest').trim();
      path = new Path2D();
      const bins = Math.min(peaks.length, Math.floor(width / 3));
      const step = bins ? canvas.width / bins : 0;
      for (let i = 0; i < bins; i++) {
        const a = Math.floor(i * peaks.length / bins), b = Math.floor((i + 1) * peaks.length / bins);
        const level = Math.min(1, Math.max(...peaks.slice(a, b)));
        const h = Math.max(scale, level * canvas.height);
        path.rect(Math.floor(i * step), (canvas.height - h) / 2, Math.max(1, Math.floor(step - scale)), h);
      }
      draw();
    }

    function draw() {
      const ratio = duration ? cursor / duration : 0;
      root.style.setProperty('--progress', ratio * 100 + '%');
      seek.disabled = !duration;
      if (Number(seek.max) !== Math.round(duration * 100) / 100) seek.max = duration.toFixed(2);
      seek.value = cursor;
      const now = timecode(cursor), total = duration ? timecode(duration) : '-:--';
      if (elapsed.textContent !== now + ' / ' + total) {
        elapsed.textContent = now + ' / ' + total;
        seek.setAttribute('aria-valuetext', now + ' of ' + total);
      }
      if (!path) return;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = rest || colour;
      ctx.globalAlpha = rest ? 1 : 0.38;
      ctx.fill(path);
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, ratio * canvas.width, canvas.height);
      ctx.clip();
      ctx.globalAlpha = 1;
      ctx.fillStyle = colour;
      ctx.fill(path);
      ctx.restore();
    }

    function updateChoice() {
      options.forEach((button, i) => button.setAttribute('aria-pressed', String(selected === i)));
    }

    function tick(timestamp) {
      if (!run) return;
      if (timestamp - lastDraw >= (reduced.matches ? 250 : 30)) {
        cursor = Math.max(run.offset, Math.min(duration, clock.currentTime - run.origin));
        lastDraw = timestamp;
        draw();
      }
      frame = requestAnimationFrame(tick);
    }

    function cancelLoad() {
      pending?.abort();
      pending = null;
    }

    async function load(signal) {
      if (buffers) return;
      const encoded = await Promise.all(files.map(async file => {
        const response = await fetch(file, { signal });
        if (!response.ok) throw new Error('Audio unavailable');
        return response.arrayBuffer();
      }));
      if (signal.aborted) return;
      const [a, b] = encoded.map(dimensions);
      if (a && b && (a.rate !== b.rate || a.channels !== b.channels || a.frames !== b.frames)) {
        throw new Error('Comparison sources do not match');
      }
      const decoded = await Promise.all(encoded.map(bytes => clock.decodeAudioData(bytes)));
      // Decoding can finish after cancellation. Cache only a complete aligned set.
      if (signal.aborted) return;
      const [first, second] = decoded;
      if (!first.length || first.length !== second.length || first.sampleRate !== second.sampleRate ||
          first.numberOfChannels !== second.numberOfChannels) {
        throw new Error('Comparison files are not aligned');
      }
      buffers = decoded;
    }

    // Schedule both renders on the same sample grid.
    const nextStart = () => Math.ceil((clock.currentTime + 0.008) * clock.sampleRate) / clock.sampleRate;
    function attach(buffer, i) {
      const source = clock.createBufferSource(), node = clock.createGain();
      const value = Number(selected === i);
      source.buffer = buffer;
      node.gain.value = value;
      source.connect(node).connect(run.bus);
      run.tracks[i] = { source, gain: node.gain, from: value, to: value, start: 0, end: 0 };
      source.start(run.start, run.offset);
    }
    function disconnect() {
      cancelAnimationFrame(frame);
      if (!run) return;
      const now = clock.currentTime;
      run.bus.gain.cancelScheduledValues(now);
      run.bus.gain.setValueAtTime(Math.max(0, Math.min(1, (now - run.start) / 0.004)), now);
      run.bus.gain.linearRampToValueAtTime(0, now + 0.004);
      run.tracks.forEach(({ source }) => {
        source.onended = null;
        source.stop(now + 0.004);
      });
      run = null;
    }

    function start() {
      const at = nextStart();
      const bus = clock.createGain();
      bus.connect(clock.destination);
      bus.gain.setValueAtTime(0, at);
      bus.gain.linearRampToValueAtTime(1, at + 0.004);
      const offset = Math.round(cursor * clock.sampleRate) / clock.sampleRate;
      run = { bus, tracks: [], start: at, offset, origin: at - offset };
      buffers.forEach(attach);
      const current = run;
      run.tracks[0].source.onended = () => {
        if (run !== current) return;
        cancelAnimationFrame(frame);
        run = null;
        cursor = duration;
        setState('ended');
        draw();
      };
      setState('playing');
      frame = requestAnimationFrame(tick);
    }

    function select(index) {
      if (selected === index) return;
      selected = index;
      if (run) {
        const at = nextStart();
        run.tracks.forEach((track, i) => ramp(track, Number(selected === i), at));
      }
      updateChoice();
    }

    async function play() {
      if (run || pending) return;
      takeFocus(api);
      pending = new AbortController();
      const { signal } = pending;
      if (cursor >= duration) cursor = 0;
      draw();
      setState('loading', 'Loading audio…');
      try {
        if (!clock || clock.state === 'closed') {
          clock = new AudioContext();
          clock.onstatechange = () => {
            if (clock.state !== 'running') silence();
          };
        }
        await Promise.all([clock.resume(), load(signal)]);
        if (signal.aborted) return;
        pending = null;
        duration = buffers[0].duration;
        if (cursor >= duration) cursor = 0;
        if (ctx && !peaks.length) {
          peaks = Array(260).fill(0);
          for (let channel = 0; channel < buffers[0].numberOfChannels; channel++) {
            const samples = buffers[0].getChannelData(channel);
            for (let i = 0; i < samples.length; i++) {
              const bin = Math.floor(i * peaks.length / samples.length);
              peaks[bin] = Math.max(peaks[bin], Math.abs(samples[i]));
            }
          }
          buildWave();
        }
        draw();
        start();
      } catch {
        if (signal.aborted) return;
        cancelLoad();
        disconnect();
        setState('error', 'Audio unavailable. Select retry to reload.');
      }
    }

    function pause() {
      if (!run && state !== 'loading') return;
      cancelLoad();
      if (run) cursor = Math.max(run.offset, Math.min(duration, clock.currentTime - run.origin));
      disconnect();
      setState('paused');
      draw();
    }
    function move(next) {
      const playing = Boolean(run);
      if (playing || next >= duration) pause();
      cursor = Math.max(0, Math.min(next, duration));
      if (cursor >= duration) setState('ended');
      else if (playing) start();
      else if (state === 'ended') setState('paused');
      draw();
    }

    playButton.onclick = () => run || state === 'loading' ? pause() : play();
    if (replayButton) replayButton.onclick = () => {
      if (run) move(0);
      else {
        cursor = 0;
        play();
      }
    };
    seek.oninput = () => move(seek.valueAsNumber);
    seek.onkeydown = event => {
      const direction = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[event.key];
      if (!direction) return;
      event.preventDefault();
      move(cursor + direction * (event.shiftKey ? 5 : 1));
    };
    options.forEach((button, i) => { button.onclick = () => select(i); });

    const observer = canvas && new ResizeObserver(buildWave);
    observer?.observe(canvas);
    const api = { play, pause, destroy() {
      pause();
      players.delete(api);
      observer?.disconnect();
      root.replaceChildren();
      root.classList.remove('ps-player');
      root.removeAttribute('role');
      root.removeAttribute('aria-label');
      delete root.dataset.state;
    } };
    players.add(api);
    setState('idle');
    updateChoice();
    buildWave();
    draw();
    return api;
  }

  window.PlaySeriesPlayer = { mount };
})();
