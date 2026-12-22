/*
 * Web Audio player for short, matched, pre-rendered performances.
 * Call play() in a user gesture. One instance per active comparison.
 * State names are manifest keys. No plug-in emulation or server processing.
 */
const fadeSeconds = 0.016;
const edgeSeconds = 0.006;

function makeSource(ctx, bus, key, buffer, value) {
  const source = ctx.createBufferSource();
  const level = ctx.createGain();
  source.buffer = buffer;
  source.loop = true;
  level.gain.value = value;
  source.connect(level);
  level.connect(bus);
  return {key, source, level, from:value, to:value};
}

export class Audition {
  constructor(files, { first = 'dry', groups, edge = edgeSeconds, onChange = () => {} } = {}) {
    this.files = new Map(Object.entries(files));
    if (!this.files.has(first) || this.files.size < 2 ||
        [...this.files.values()].some(url => typeof url !== 'string' || !url.trim()) ||
        new Set(this.files.values()).size !== this.files.size) {
      throw new TypeError('Supply a separate URL for each take, including the initial take.');
    }
    this.take = first;
    this.groups = groups;
    this.edge = edge;
    this.section = groups?.get(first);
    this.pending = null;
    this.onChange = onChange;
    this.context = null;
    this.data = null;
    this.duration = 0;
    this.offset = 0;
    this.run = null;
    this.loading = null;
    this.closed = false;
    this.silentAt = 0;
  }

  get state() {
    return this.closed ? 'closed' : this.run ? 'playing' : this.loading ? 'loading' : 'paused';
  }

  get position() {
    if (!this.run) return this.offset;
    const elapsed = Math.max(0, this.context.currentTime - this.run.start);
    return (this.offset + elapsed) % this.duration;
  }

  notify() {
    this.onChange({state: this.state, take: this.take, duration: this.duration});
  }

  async load(signal, section = this.section) {
    if (signal.aborted) return;
    const files = [...this.files].filter(([key]) =>
      !this.data?.has(key) && (!section || key === 'dry' || this.groups.get(key) === section));
    const results = await Promise.all(files.map(async ([name, url]) => {
      const response = await fetch(url, {signal});
      if (!response.ok) throw new Error('Could not load ' + name);
      const bytes = await response.arrayBuffer();
      if (signal.aborted) return;
      const buffer = await this.context.decodeAudioData(bytes);
      return [name, buffer];
    }));
    if (signal.aborted || !results.length) return;
    const ref = this.data?.get('dry') || results[0][1];
    if (!ref.length || !(ref.duration > 0 && ref.duration <= 20) ||
        !(ref.numberOfChannels === 1 || ref.numberOfChannels === 2) ||
        results.some(([, b]) => b.length !== ref.length ||
          b.sampleRate !== ref.sampleRate || b.numberOfChannels !== ref.numberOfChannels)) {
      throw new Error('Check the decoded take lengths, sample rates and channels.');
    }
    this.duration = ref.duration;
    this.offset %= this.duration;
    this.data ??= new Map();
    for (const [name, buffer] of results) this.data.set(name, buffer);
  }

  attach(ctx) {
    this.context = ctx;
    ctx.onstatechange = () => {
      if (this.context === ctx && this.run && ctx.state !== 'running') this.pause();
    };
  }

  // Matched phrases retain their own positions and decoded buffers.
  // Reuse the device clock, cancelling any pending decode on the way out.
  handOver(next) {
    const playing = Boolean(this.run || this.loading);
    this.pause();
    if (this.context) {
      next.attach(this.context);
      this.context = null;
      this.silentAt = 0;
    }
    return playing;
  }

  cue() {
    this.pause();
    this.offset = 0;
  }

  async play() {
    if (this.closed) throw new Error('This player has been destroyed.');
    if (this.run || this.loading) return false;
    const request = this.loading = new AbortController();
    const {signal} = request;
    // An interrupted context or an in-flight decoder need not settle promptly.
    // Cancel the transport immediately and discard any late decoding result.
    const cancelled = new Promise(resolve => signal.addEventListener('abort', resolve, {once: true}));
    try {
      const Context = globalThis.AudioContext || globalThis.webkitAudioContext;
      if (!Context) throw new Error('Web Audio is unavailable.');
      // Start fetching the selected takes before opening the audio device.
      // Both happen on this gesture. Decoding waits for the response, by
      // which time attach() has run or this request has been cancelled.
      const resume = async () => {
        if (!this.context || this.context.state === 'closed') this.attach(new Context());
        await this.context.resume();
      };
      this.notify();
      // Some browsers leave resume() pending when playback is disallowed.
      let timer;
      const blocked = new Promise((_,reject) => {
        timer = setTimeout(() => reject(new Error('Press Play to enable audio.')), 4000);
      });
      const ready = Promise.all([this.load(signal),
        Promise.race([resume(), blocked]).finally(() => clearTimeout(timer))]);
      try { await Promise.race([ready, cancelled]); }
      finally { clearTimeout(timer); }
      // A selection can change during the first download.
      while (!signal.aborted && !this.data.has(this.take)) {
        await Promise.race([this.load(signal), cancelled]);
      }
      if (signal.aborted) return false;
      const ctx = this.context;
      if (ctx.state !== 'running') throw new Error('Tap Play to resume audio.');
      this.start(ctx);
    } catch (err) {
      if (signal.aborted) return false;
      request.abort();
      this.loading = null;
      this.notify();
      throw err;
    }
    this.loading = null;
    this.notify();
    return true;
  }

  start(ctx) {
    const bus = ctx.createGain();
    bus.gain.value = 0;
    bus.connect(ctx.destination);
    const nodes = [];
    try {
      for (const [key, buffer] of this.data) {
        nodes.push(makeSource(ctx, bus, key, buffer, Number(key === this.take)));
      }
      const start = ctx.currentTime + 0.025;
      for (const {source} of nodes) source.start(start, this.offset);
      bus.gain.setValueAtTime(0, start);
      bus.gain.linearRampToValueAtTime(1, start + this.edge);
      this.run = {nodes, start, bus, last: start};
    } catch (err) {
      for (const {source, level} of nodes) {
        try { source.stop(); } catch {}
        source.disconnect();
        level.disconnect();
      }
      bus.disconnect();
      throw err;
    }
  }

  // Delay examples share a timeline. Fetch just the newly requested family
  // and join its silent sources to the running clock before changing gains.
  async prepare(key) {
    const run = this.run;
    const ctx = this.context;
    const section = this.groups.get(key);
    const request = this.pending = new AbortController();
    request.key = key;
    this.notify();
    try {
      await this.load(request.signal, section);
      if (request.signal.aborted) return;
      const additions = [];
      for (const [name, buffer] of this.data) {
        if (run.nodes.some(node => node.key === name)) continue;
        additions.push(makeSource(ctx, run.bus, name, buffer, 0));
      }
      const when = Math.max(run.start, ctx.currentTime + 0.015);
      const offset = (this.offset + when - run.start) % this.duration;
      for (const node of additions) node.source.start(when, offset);
      run.nodes.push(...additions);
      while (!request.signal.aborted && ctx.currentTime < when) {
        await new Promise(resolve => setTimeout(resolve, 5));
      }
      if (!request.signal.aborted) {
        this.pending = null;
        this.select(key);
      }
    } catch (error) {
      if (request.signal.aborted) return;
      request.abort();
      this.pending = null;
      this.pause();
      this.select(key);
      throw error;
    }
  }

  select(key) {
    if (this.closed || !this.files.has(key)) throw new RangeError('Unknown or inactive take.');
    this.pending?.abort();
    this.pending = null;
    if (this.take === key) return this.notify();
    if (this.run && !this.data.has(key)) return this.prepare(key);
    if (key !== 'dry') this.section = this.groups?.get(key);
    this.take = key;
    const run = this.run;
    if (run) {
      const now = this.context.currentTime;
      const elapsed = Math.max(0, Math.min(1, (now - run.last) / fadeSeconds));
      for (const node of run.nodes) {
        const param = node.level.gain;
        const next = Number(node.key === key);
        // Changing direction mid-fade must start from the actual mix at this instant.
        const current = now < run.start ? next : node.from + (node.to - node.from) * elapsed;
        param.cancelScheduledValues(now);
        param.setValueAtTime(current, now);
        param.linearRampToValueAtTime(next, now + fadeSeconds);
        node.from = current;
        node.to = next;
      }
      run.last = now;
    }
    this.notify();
  }

  stop() {
    if (this.pending) {
      // Keep the requested choice on Pause. Resume can fetch that family
      // again without losing the offset or playing the previous selection.
      this.take = this.pending.key;
      this.section = this.groups.get(this.take);
      this.pending.abort();
      this.pending = null;
    }
    this.loading?.abort();
    this.loading = null;
    const run = this.run;
    if (run) {
      const now = this.context.currentTime;
      this.offset = this.position;
      this.run = null;
      this.silentAt = now + this.edge;
      const volume = run.bus.gain;
      const value = Math.max(0, Math.min(1, (now - run.start) / this.edge));
      volume.cancelScheduledValues(now);
      volume.setValueAtTime(value, now);
      volume.linearRampToValueAtTime(0, this.silentAt);
      let left = run.nodes.length;
      for (const {source, level} of run.nodes) {
        source.onended = () => {
          source.disconnect();
          level.disconnect();
          if (--left === 0) run.bus.disconnect();
        };
        source.stop(this.silentAt + 0.003);
      }
    }
  }

  pause() {
    if (this.closed || (!this.run && !this.loading)) return;
    this.stop();
    this.notify();
  }

  // release() is reversible for the back/forward cache. Detach synchronously
  // so a new user gesture can resume even if the previous clock is closing.
  async release() {
    if (this.closed) return;
    this.stop();
    const ctx = this.context;
    this.context = this.data = null;
    const remaining = ctx?.state === 'running' ? this.silentAt - ctx.currentTime : 0;
    this.silentAt = 0;
    if (ctx) ctx.onstatechange = null;
    this.notify();
    if (!ctx || ctx.state === 'closed') return;
    // Finish the short master fade before closing a live audio device.
    if (remaining > 0) await new Promise(resolve => setTimeout(resolve, Math.ceil(remaining * 1000) + 3));
    await ctx.close();
  }

  async destroy() {
    if (this.closed) return;
    const closing = this.release();
    this.closed = true;
    this.notify();
    await closing;
  }
}

// Map a listening choice to ONE genuine render, never a sum of bass tracks.
// Dry bypass remembers the last selection. Toggling a colour returns to Wet.
export function bassSelector(player) {
  let warmth = false, grit = false, bypass = true;
  const wetKey = () => warmth && grit ? 'both' : warmth ? 'warmth' : grit ? 'grit' : 'dry';
  const state = () => ({warmth, grit, dry: bypass || wetKey() === 'dry', canCompare: wetKey() !== 'dry'});
  const sync = () => { player.select(state().dry ? 'dry' : wetKey()); return state(); };
  return {
    state,
    toggle(name) {
      if (name === 'warmth') warmth = !warmth;
      else if (name === 'grit') grit = !grit;
      else throw new RangeError('Unknown bass colour.');
      bypass = false;
      return sync();
    },
    dry() { bypass = true; return sync(); },
    wet() { bypass = false; return sync(); }
  };
}
