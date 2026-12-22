import { Audition, bassSelector } from './audition.js';

const product = document.body.dataset.product;
const delay = product === 'afterparty';
const media = window.playMedia?.[product] || {};

const notes = document.querySelector('#guide-notes');
const topics = document.querySelector('.topics');
const families = document.querySelector('.families');
const stage = document.querySelector('.stage');
const map = stage.querySelector('.editor-map');
const image = map.querySelector('img');
const controls = [...notes.querySelectorAll(':scope > [data-take]')].map(panel => ({
  panel, key:panel.dataset.take, group:panel.dataset.group, name:panel.querySelector('h2').textContent
}));
const selection = new Map();
const listening = document.querySelector('.listening');
const play = listening.querySelector('[data-play]');
const status = listening.querySelector('[data-status]');
const dry = listening.querySelector('[data-take=dry]');
const wet = listening.querySelector('[data-take=wet]');
const blend = notes.querySelector('.mix-settings .bypass');
const levels = notes.querySelector('.movement-levels');
const combo = document.querySelector('[data-combo]');
const comboNotes = notes.querySelector('.combo-notes');
let movement = 'movement';
let syncEditor;
const channel = window.BroadcastChannel && new BroadcastChannel('fca-audition');
const guideState = window.installGuideTransport(play, togglePlayback);
let current;
let active;

// Only approved, independently rendered takes may enable playback. A control
// can still be explored visually without a matching recording.
const recordings = new Map();
const available = Array.isArray(media.banks) ? media.banks : [];
const mapped = delay ? (await import('./afterparty/sources.js')).mappedBanks(available) : available;
for (const item of mapped) {
  const version = product === 'texture' ? '0.4.7' : '0.4.0';
  if (item?.approved !== true || item.version !== version ||
      !item.files?.dry || typeof item.phrase !== 'string' || !item.phrase.trim()) continue;
  const takes = controls.filter(c => Object.hasOwn(item.files, c.key));
  if (delay) for (const c of takes) c.panel.dataset.source = item.phrase;
  const bass = product === 'texture' && takes.some(c => ['warmth','grit'].includes(c.key));
  const mix = blend && item.files.mix && item.files.full;
  const combined = combo && item.files.combo && item.files.roll && item.files.brake;
  const steps = levels && item.files.movement && item.files.medium && item.files.low;
  const urls = Object.values(item.files);
  const rhythm = takes.filter(c => c.group === 'Rhythm');
  if (!takes.length || takes.some(c => recordings.has(c.key)) ||
      urls.some(url => typeof url !== 'string' || !url.trim()) ||
      new Set(urls.map(url => url.trim())).size !== urls.length ||
      urls.length !== takes.length + (combined ? 1 : 0) + (steps ? 3 : (bass || mix) ? 2 : 1) ||
      (bass && !(item.files.warmth && item.files.grit && item.files.both))) continue;
  if (Number.isFinite(item.bpm) && item.bpm > 0) {
    for (const c of rhythm) {
      const multiplier = {straight:1, dotted:0.75, triplet:1/3}[c.key];
      const gap = Math.round(60000 / item.bpm * multiplier);
      c.panel.querySelector('p:last-child').textContent =
        'At ' + item.bpm + ' BPM, the repeats are about ' + gap + ' ms apart.';
    }
  }
  const initial = takes.find(c => c.panel.hasAttribute('data-initial') && delay) ||
    takes.find(c => c.key === item.first);
  // Request a single wet vocal and its dry reference on first activation.
  // Only timing and Movement comparisons need their alternatives together.
  const groups = delay ? new Map(takes.map(c => [c.key, c.group === 'Rhythm' ? 'rhythm' : c.key])) : undefined;
  if (steps) {
    for (const key of ['low','medium']) groups.set(key, groups.get('movement'));
  }
  if (combined) groups.set('combo', 'combo');
  const player = new Audition(item.files, {
    first:initial?.key, groups, edge:delay ? 0.018 : undefined, onChange:paint
  });
  const bank = {player, phrase:item.phrase.trim(), last:initial?.key || takes[0].key,
    noun:item.noun || item.phrase.trim(), label:item.label,
    colours:bass ? bassSelector(player) : null, failed:false};
  if (combined) {
    combo.hidden = comboNotes.hidden = false;
    combo.addEventListener('click', () => {
      const brake = takes.find(c => c.key === 'brake');
      choose(brake, {take:'combo'});
    });
  }
  if (steps) {
    levels.hidden = false;
    for (const button of levels.children) {
      button.addEventListener('click', () => {
        movement = button.dataset.level;
        choose(controls.find(c => c.key === 'movement'), {compare:true});
      });
    }
  }
  if (mix) {
    blend.hidden = false;
    blend.closest('[data-take]').querySelector('p:last-child').textContent =
      'Compare Dust and Wobble at two Mix settings.';
    for (const button of blend.children) {
      button.addEventListener('click', () => {
        select(bank, button.dataset.mix);
        audition(bank);
      });
    }
  }
  for (const c of takes) recordings.set(c.key, bank);
}

function pressed(el, value) {
  if (el) el.setAttribute('aria-pressed', String(value));
}

function paint() {
  if (!current) return;
  const player = active?.player;
  const take = player?.take;
  const colours = active?.colours;
  const bass = colours && ['warmth','grit'].includes(current.key);
  const bypassed = take === 'dry';
  syncEditor?.(player,active?.phrase);
  const showCombo = current.key === 'brake' && active?.last === 'combo';
  if (combo) {
    combo.style.visibility = current.group === 'Performance' ? 'visible' : 'hidden';
    comboNotes.setAttribute('aria-hidden', String(!showCombo));
    pressed(combo, take === 'combo');
  }
  if (levels) for (const button of levels.children) pressed(button, button.dataset.level === take);
  for (const c of controls) {
    const selected = !player ? c === current :
      c.key === take || (take === 'combo' && c.key === 'brake') || (c.key === 'movement' && ['low','medium'].includes(take)) ||
      (c.key === 'mix' && take === 'full') ||
      (take === 'both' && ['warmth','grit'].includes(c.key));
    c.panel.setAttribute('aria-hidden', String(c !== current || showCombo));
    c.button.toggleAttribute('data-featured', c === current);
    c.button.hidden = c.group !== current.group;
    pressed(c.button, selected);
    pressed(c.spot, selected);
  }
  if (families) {
    for (const tab of families.children) pressed(tab, tab.textContent === current.group);
    topics.dataset.group = current.group;
  }
  listening.hidden = !player;
  if (!player) return;
  guideState(active.failed ? 'failed' : player.state);
  if (blend) for (const button of blend.children) pressed(button, button.dataset.mix === take);
  pressed(dry, bypassed);
  pressed(wet, !bypassed);
  wet.disabled = Boolean(bass && !colours.state().canCompare);
  const busy = player.state === 'loading';
  const playing = player.state === 'playing';
  play.dataset.state = player.state;
  play.textContent = busy ? 'Cancel' : playing ? (delay ? 'Pause ' + active.noun : 'Pause') :
    active.failed ? 'Retry' : player.position > 0 && !delay ? 'Resume' : 'Play ' + active.noun;
  const name = key => {
    if (delay && ['low','medium','movement'].includes(key))
      return 'Movement ' + ({low:0,medium:50,movement:100})[key] + '%';
    if (key === 'combo') return 'Throw → Roll → Brake';
    if (key === 'both') return 'Warmth + Grit';
    if (key === 'full') return 'Mix 100%';
    if (key === 'mix' && blend && !blend.hidden) return 'Mix 32%';
    return controls.find(c => c.key === key)?.name;
  };
  const label = bypassed ? 'Dry' : 'Wet · ' + name(take);
  const cue = wet.disabled ? 'Add Warmth, Grit or both.' : 'Wet recalls ' + name(active.last) + '.';
  const source = delay ? active.label : 'Recorded ' + active.phrase;
  status.textContent = active.failed ? 'Couldn’t start audio. Press Retry to play.' :
    busy ? 'Loading ' + active.noun + '…' : player.pending ? label + ' · Loading ' + name(player.pending.key) + '…' :
    bypassed ? 'Dry ' + active.noun + '. ' + cue : source + ' · ' + name(take);
}

function select(bank, key) {
  bank.failed = false;
  if (key !== 'dry') bank.last = key;
  bank.player.select(key)?.catch(() => {
    bank.failed = true;
    paint();
  });
}

function audition(bank) {
  if (bank && bank.player.state === 'paused') start(bank);
  else paint();
}

function choose(c, {engage = true, listen = true, compare = false, take = c.key} = {}) {
  const bank = recordings.get(c.key);
  const changed = bank !== active;

  if (changed) {
    const previous = active;
    active = undefined;
    if (previous && bank) previous.player.handOver(bank.player);
    else previous?.player.release();
    active = bank;
  }
  // Tapping a vocal card replays its attack, even in a long, quiet tail.
  // Pause/Resume, Dry/Wet, Movement percentages and divisions keep time.
  const replay = listen && engage && !compare && bank?.noun === 'vocal';
  if (delay && bank && (changed || replay || bank.player.section !== bank.player.groups.get(c.key))) {
    bank.player.cue();
  }
  current = c;
  selection.set(c.group, c);
  if (bank && !engage) bank.last = c.key;
  if (bank && engage) {
    if (bank.colours && ['warmth','grit'].includes(c.key)) {
      const state = bank.colours.state();
      // Returning from another phrase restores the previous combination.
      if (state[c.key] && (changed || bank.player.state === 'paused' || state.dry || !['warmth','grit','both'].includes(bank.player.take))) {
        bank.colours.wet();
      } else {
        bank.colours.toggle(c.key);
      }
    } else {
      select(bank, c.key === 'movement' ? movement : take);
    }
    if (bank.colours && bank.player.take !== 'dry') {
      bank.last = bank.player.take;
      if (bank.last !== 'both') current = controls.find(control => control.key === bank.last);
    }
  }
  if (engage && listen) audition(bank);
  else paint();
}

dry.addEventListener('click', () => {
  if (!active) return;
  if (active.colours && ['warmth','grit'].includes(current.key)) active.colours.dry();
  else select(active, 'dry');
  audition(active);
});
wet.addEventListener('click', () => {
  if (!active) return;
  if (active.colours && ['warmth','grit'].includes(current.key)) active.colours.wet();
  else select(active, active.last);
  audition(active);
});
async function start(bank) {
  bank.failed = false;
  channel?.postMessage('pause');
  try {
    await bank.player.play();
  } catch {
    bank.failed = true;
    paint();
  }
}
function togglePlayback() {
  if (!active) return;
  if (active.player.state === 'paused') start(active);
  else active.player.pause();
}
play.addEventListener('click', togglePlayback);
const banks = new Set(recordings.values());
if (channel) channel.onmessage = () => active?.player.pause();
document.addEventListener('visibilitychange', () => {
  if (document.hidden) for (const bank of banks) bank.player.release();
});
window.addEventListener('pagehide', e => {
  if (!e.persisted) channel?.close();
  for (const bank of banks) e.persisted ? bank.player.release() : bank.player.destroy();
});

function makeButton(parent, className, label, action) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = className;
  button.setAttribute('aria-controls', 'guide-notes');
  if (className === 'spot') button.setAttribute('aria-label', 'Explore ' + label);
  else button.textContent = label;
  button.addEventListener('click', () => {
    action();
    // Keep the editor and transport in view during in-place auditioning.
    // Selecting a lower control should never move the next button away.
    if (className === 'topic' && notes.getBoundingClientRect().top < 78) {
      notes.scrollIntoView({block:'nearest'});
    }
  });
  button.addEventListener('keydown', e => {
    const peers = [...parent.querySelectorAll('.' + className + ':not([hidden])')];
    const i = peers.indexOf(button);
    const index = {ArrowLeft:(i + peers.length - 1) % peers.length,
      ArrowRight:(i + 1) % peers.length,Home:0,End:peers.length-1}[e.key];
    if (!Number.isInteger(index)) return;
    e.preventDefault();
    peers[index].focus({preventScroll:true});
    if (className === 'family') peers[index].click();
  });
  parent.append(button);
  return button;
}

if (families) {
  for (const group of new Set(controls.map(c => c.group))) {
    const tab = makeButton(families, 'family', group, () => {
      const next = selection.get(group) || controls.find(c => c.group === group);
      if (current.group === group) return;
      // Browsing tabs never starts audio or changes a running comparison.
      // When stopped, cue the visible take for the next manual Play.
      if (active?.player.state === 'playing') {
        current = next;
        paint();
      } else {
        active?.player.pause();
        choose(next, {listen:false});
      }
    });
    tab.setAttribute('aria-controls','guide-choices guide-notes');
  }
  topics.id = 'guide-choices';
  families.hidden = false;
}

// The touch targets and close-ups share the native editor coordinates.
const illustrated = image.hasAttribute('src') && Boolean(media.editor);
const width = Number(image.getAttribute('width'));
const height = Number(image.getAttribute('height'));
for (const c of controls) {
  const { area, crop } = c.panel.dataset;
  c.button = makeButton(topics, 'topic', c.panel.dataset.label || c.name, () => choose(c));
  c.button.dataset.key = c.key;
  if (c.panel.dataset.label) c.button.setAttribute('aria-label',c.name);
  if (!illustrated) continue;
  const [x,y,w,h] = area.split(' ').map(Number);
  c.spot = makeButton(map, 'spot', c.name, () => choose(c));
  c.spot.dataset.family = c.group || 'Controls';
  Object.assign(c.spot.style, {
    left:x / width * 100 + '%',top:y / height * 100 + '%',
    width:w / width * 100 + '%',height:h / height * 100 + '%'
  });
  const [cx,cy,cw,ch] = (crop || area).split(' ').map(Number);
  const detail = document.createElement('span');
  detail.className = 'detailcrop';
  detail.setAttribute('aria-hidden','true');
  Object.assign(detail.style, {
    aspectRatio:cw + ' / ' + ch,
    backgroundPosition:(cx - cw/2)/(width - cw)*100 + '% ' + (cy - ch/2)/(height - ch)*100 + '%',
    backgroundSize:width/cw*100 + '% auto'
  });
  c.button.prepend(detail);
}
function textOnly() {
  topics.classList.remove('illustrated');
  stage.hidden = true;
}
if (illustrated) {
  stage.querySelector('.guide-hint').hidden = false;
  topics.style.setProperty('--capture', 'url(' + JSON.stringify(media.editor) + ')');
  topics.classList.add('illustrated');
  image.addEventListener('error', textOnly);
}
if (!illustrated || (image.complete && !image.naturalWidth)) textOnly();
notes.classList.add('interactive');
topics.hidden = false;
const initial = controls.find(c => c.panel.hasAttribute('data-initial'));
choose(recordings.has(initial.key) || !recordings.size ? initial : controls.find(c => recordings.has(c.key)), {engage:false});
if (illustrated && active && notes.closest('.explore')) {
  // Mirror the active native controls over the original full-size image.
  // The existing viewer continues to handle keyboard, scroll and zoom.
  const viewer = document.querySelector('.viewer');
  const original = viewer.querySelector('img');
  const enlarged = document.createElement('canvas');
  enlarged.className = 'enlarged-editor';
  enlarged.width = width;
  enlarged.height = height;
  enlarged.setAttribute('aria-hidden','true');
  const pen = enlarged.getContext('2d');
  const mirror = () => {
    const layer = map.querySelector('.capture-layer');
    if (!viewer.open || !layer || !pen) return;
    pen.clearRect(0,0,width,height);
    pen.drawImage(layer,0,0);
    if (!enlarged.isConnected) original.after(enlarged);
  };
  map.addEventListener('captureupdate',mirror,true);
  new MutationObserver(mirror).observe(viewer,{attributes:true,attributeFilter:['open']});
  const module = delay ? import('./afterparty/display.js') : import('./texture/display.js');
  module.then(display => {
    const editor = map.querySelector('.editor');
    syncEditor = delay ? display.mountAfterparty(editor, controls) : display.mountTexture(editor);
    syncEditor(active?.player,active?.phrase);
  }).catch(() => { /* Playback is independent of the optional editor captures. */ });
}
