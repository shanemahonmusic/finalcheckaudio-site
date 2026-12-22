import {drawAfterparty} from './draw.js';

// Use only the native snapshots for this release. The Web Audio playhead,
// including its pause and loop offset, is the only time source.
const movement = {low:'movement0', medium:'movement50', movement:'movement100'};
const gestures = new Set(['lift','throw','freeze','roll','brake','combo']);
const divisions = new Set(['straight','dotted','triplet']);
const dry = {hit:'dryHit', held:'dryHeld', stab:'dryStab'};
const keyFor = (key, phrase) => key === 'dry' ? dry[phrase] : (movement[key] || key);

export function mountAfterparty(editor, controls) {
  const layer = document.createElement('canvas');
  layer.width = 1120;
  layer.height = 760;
  layer.className = 'capture-layer';
  layer.setAttribute('aria-hidden','true');
  const ctx = layer.getContext('2d');
  if (!ctx) return () => {};
  const sprite = new Image();
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const previews = new Map();
  let player, phrase, animation, previous;
  const visible = new Set();
  // A thumbnail depicts its own take, independent of the other examples.
  // Rhythm buttons are unlit until their own division is selected.
  function setupDetails() {
    for (const c of controls) {
      const [x,y,w,h] = c.panel.dataset.area.split(' ').map(Number);
      const crop = c.button.querySelector('.detailcrop');
      const detail = document.createElement('canvas');
      detail.width = w;
      detail.height = h;
      const pen = detail.getContext('2d');
      const stamp = (key, seconds=null) => {
        if (gestures.has(c.key) && layer.isConnected) {
          pen.setTransform(1,0,0,1,0,0);
          pen.drawImage(layer,x-w/2,y-h/2,w,h,0,0,w,h);
          return;
        }
        pen.setTransform(1,0,0,1,Math.round(w/2-x),Math.round(h/2-y));
        drawAfterparty(pen,sprite,key,seconds,null,reduced.matches);
      };
      stamp(keyFor(c.key,c.panel.dataset.source));
      crop.replaceChildren(detail);
      crop.classList.add('native');
      previews.set(c.key,stamp);
      if (divisions.has(c.key)) {
        const highlight = () => stamp(c.key);
        const restore = () => showDivision(c.key,layer.dataset.take);
        c.button.addEventListener('mouseenter',highlight);
        c.button.addEventListener('mouseleave',restore);
        c.button.addEventListener('focus',highlight);
        c.button.addEventListener('blur',restore);
      }
    }
  }
  function showDivision(division,key) {
    // A different native division supplies this key's unlit state.
    const unlit = division==='straight' ? 'dotted' : 'straight';
    previews.get(division)(key===division ? key : unlit);
  }
  function updateGesture(key,seconds) {
    // Show the whole performance row in sync, including Throw during Roll.
    for (const pad of gestures) {
      const preview = previews.get(pad);
      if (preview) preview(key,seconds);
    }
  }
  function draw() {
    if (!player || !layer.isConnected) return;
    const key = keyFor(player.take,phrase);
    const timed = gestures.has(key);
    const playing = player.state==='playing' && !document.hidden;
    const position = timed && (playing || player.position > 0) ? player.position : null;
    const next = drawAfterparty(ctx,sprite,key,position,previous,reduced.matches);
    if (next !== previous) {
      if (key !== layer.dataset.take) {
        for (const division of divisions) showDivision(division,key);
        if (Object.values(movement).includes(key)) previews.get('movement')(key);
        layer.dataset.take = key;
      }
      if (timed || gestures.has(previous?.split('/')[0])) updateGesture(key,position);
      previous = next;
      layer.dispatchEvent(new Event('captureupdate'));
    }
    if (playing && timed && (visible.size || document.querySelector('.viewer[open]'))) {
      animation = requestAnimationFrame(draw);
    }
  }
  function refresh() {
    cancelAnimationFrame(animation);
    draw();
  }
  const observer = new IntersectionObserver(entries => {
    for (const entry of entries) {
      if (entry.isIntersecting) visible.add(entry.target);
      else visible.delete(entry.target);
    }
    refresh();
  });
  sprite.onload = () => {
    if (sprite.naturalWidth !== 816 || sprite.naturalHeight !== 3220) return;
    setupDetails();
    editor.querySelector('img').after(layer);
    observer.observe(editor.closest('.instrument'));
    observer.observe(document.querySelector('.explore'));
    refresh();
  };
  sprite.src = '/media/afterparty/panel.webp';
  reduced.addEventListener('change',refresh);
  document.addEventListener('visibilitychange',refresh);
  return (active, source) => {player=active; phrase=source; refresh();};
}
