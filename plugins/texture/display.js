// TEXTURE 0.4.7. Only verified render states exist in this atlas.
// Columns 0–4 are the five zero positions. Columns 5–10 are 96% Warmth,
// 82% Grit, 97% Dust, 64% Wobble, 100% Mix, and 32% Mix respectively.
const centres = [[596,288],[767,288],[939,288],[682,500],[853,500]];
// The key is part of the local delivery digest. Never show measurements
// from a different recording if an example gets replaced.
const captures = new Map([
  ['dry.2043262d20ac.flac',    [0,    0, [0,1,2,3,4]]],
  ['warmth.0cf55b2c99fc.flac', [0,  600, [5,1,2,3,9]]],
  ['grit.4cfa7cd9eb8d.flac',   [0, 1200, [0,6,2,3,9]]],
  ['both.a3dfbe8a85a7.flac',   [0, 1800, [5,6,2,3,9]]],
  ['dry.feb2420a1180.mp3',     [2400,2400,[0,1,2,3,4]]],
  ['dust.8cad208f886b.mp3',    [2400,3016,[0,1,7,3,9]]],
  ['wobble.966d3d3359b7.mp3',  [2400,3632,[0,1,2,8,9]]],
  ['mix.6a83c7eba86e.mp3',     [2400,4248,[0,1,7,8,10]]],
  ['full.6cc1f40c3892.mp3',    [2400,4864,[0,1,7,8,9]]]
]);

export function mountTexture(editor) {
  if (!editor?.querySelector('img[data-editor="texture"]')) return () => {};
  const canvas = document.createElement('canvas');
  canvas.width = 1080;
  canvas.height = 800;
  canvas.className = 'capture-layer';
  canvas.setAttribute('aria-hidden','true');
  canvas.style.cssText='position:absolute;inset:0;width:100%;height:100%;pointer-events:none';
  const ctx = canvas.getContext('2d');
  if (!ctx) return () => {};
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const atlas = new Image();
  let player, frame, levels, shown, ready = false, running = false, lastTime = 0, lastSample = -1;
  const lanes = [[540,669,143],[540,673,143],[888,669,129],[888,673,129]]
    .map(([x,y,width])=>({x,y,width,level:-60,hold:-60,until:0}));
  const gradient = ctx.createLinearGradient(0,0,1,0);
  gradient.addColorStop(0,'#29bac6');
  gradient.addColorStop(.75,'#e6a323');
  gradient.addColorStop(1,'#f04a23');
  const signal = () => canvas.dispatchEvent(new Event('captureupdate'));
  function controls(capture) {
    if (shown===capture) return false;
    shown=capture;
    ctx.clearRect(0,0,1080,660);
    if (capture) {
      // The VST3 reports Custom for all nine of these settings.
      ctx.drawImage(atlas,0,100,131,15,795,92,131,15);
      centres.forEach(([x,y],i)=>{
        const tile=capture[2][i]*76;
        ctx.save();
        ctx.beginPath();
        ctx.arc(x,y,35,0,2*Math.PI);
        ctx.clip();
        ctx.drawImage(atlas,tile,0,76,76,x-38,y-38,76,76);
        ctx.restore();
        ctx.drawImage(atlas,tile,76,48,18,x-24,y+66,48,18);
      });
    }
    return true;
  }
  function silent() {
    if (!running) return false;
    running=false;
    ctx.clearRect(539,668,480,9);
    for (const lane of lanes) { lane.level=lane.hold=-60; lane.until=0; }
    lastTime=0;
    lastSample=-1;
    return true;
  }
  function meters(capture,now,sample) {
    // Untrimmed native PCM, latency compensated, 40 stereo peak snapshots per
    // second at the actual transport position. Dry is the verified input.
    lastSample=sample;
    const elapsed=Math.min(.1,Math.max(0,now-lastTime));
    running=true;
    lastTime=now;
    lanes.forEach((lane,i)=>{
      const {x,y,width}=lane;
      const db=levels[capture[i>>1]+sample+(i&1)]*(60/255)-60;
      lane.level=Math.max(db,lane.level-22*elapsed);
      if(db>=lane.hold) lane.until=now+.700;
      lane.hold=Math.max(lane.level,lane.hold-(now>lane.until?34*elapsed:0));
      const fill=width*(1+lane.level/60);
      ctx.clearRect(x,y,width,3);
      if(fill>0) {
        ctx.save();
        ctx.translate(x,y);
        ctx.scale(fill,1);
        ctx.fillStyle=gradient;
        ctx.fillRect(0,0,1,3);
        ctx.restore();
      }
      if(lane.hold>-59.88) {
        ctx.fillStyle='#f6e8ca';
        ctx.fillRect(x+Math.min(width-1,Math.floor(width*(1+lane.hold/60))),y,1,3);
      }
    });
  }
  function draw() {
    frame=0;
    if(!ready) return;
    const play=player?.state==='playing' && player.context?.state==='running' && !document.hidden;
    const now=player?.context?.currentTime;
    let key=player?.take;
    // During a crossfade use the louder recorded state, never an interpolated preset.
    if(play && now>=player.run.start && !motion.matches) {
      let max=0;
      for(const node of player.run.nodes) {
        const gain=node.level.gain.value;
        if(gain>max) {max=gain;key=node.key;}
      }
    }
    const file=player?.files?.get(key)?.split('/').pop();
    const capture=captures.get(file);
    let changed=controls(capture);
    if(play && capture && levels && !motion.matches) {
      const sample=Math.min(capture[0]===0?299:307,Math.floor(player.position*40))*2;
      if(now>=player.run.start && (changed || sample!==lastSample)) {
        meters(capture,now,sample);
        changed=true;
      }
      frame=requestAnimationFrame(draw);
    } else if(silent()) changed=true;
    if(changed) signal();
  }
  function refresh() {
    if(frame) cancelAnimationFrame(frame);
    draw();
  }
  atlas.onload=()=>{
    if(atlas.naturalWidth!==836 || atlas.naturalHeight!==116)return;
    editor.querySelector('img').after(canvas);
    ready=true;
    refresh();
  };
  atlas.src='/media/texture/controls.webp';
  fetch('/media/texture/levels.bin',{mode:'same-origin'}).then(res=>res.ok?res.arrayBuffer():null).then(bytes=>{
    if(bytes?.byteLength===5480) { levels=new Uint8Array(bytes); refresh(); }
  }).catch(()=>{ /* The unchanged still remains available if media is missing. */ });
  motion.addEventListener('change',refresh);
  document.addEventListener('visibilitychange',refresh);
  return active=>{player=active;refresh();};
}
