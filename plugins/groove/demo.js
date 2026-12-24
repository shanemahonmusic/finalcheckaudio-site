// Interactive GROOVE audition. Only the existing walkthrough is played.
// Each aligned stereo layer runs for a full bar. Changes are mix automation.
(() => {
  'use strict';
  const $ = s => document.querySelector(s), $$ = s => Array.from(document.querySelectorAll(s));
  const root=$('.instrument');
  if(!root || document.body.dataset.product!=='groove')return;
  const recording = '/plugins/groove/kit-parts.b64';
  const Audio=window.AudioContext || window.webkitAudioContext;
  if(!Audio || window.playMedia?.groove?.performanceApproved===false)return;
  const play=$('.gw-play'), tempo=$('#gw-tempo'), status=$('#gw-live');
  const face=$('.gw-face'), panel=$('.gw-explore'), map=$('.editor-map'), dial=$('.gw-clock');
  const state={take:0,selected:-1,saved:null,locks:Array(8).fill(null),edits:Array(8).fill(null),
    bpm:120,playing:false,loading:false,mode:'paused',generation:0,cue:null};
  const code=i=>'ABCDEFGH'[i];
  // Name, source recording, eight fader levels. A null override follows the mix.
  const mixes=[
 ["Original",0,[1,1,1,1,1,1,1,1]],
 ["Conga",1,[0.91,0,1.42,0,1.4,2.2,1.9,1.92]],
 ["Hat break",0,[0,1.12,2.15,1.85,0,1.85,0,0]],
 ["Stripped",1,[1,1,0,0,0,0,1.28,0]],
 ["Rim & hats",0,[0.98,0,1.8,1.55,2.6,1.75,1.5,0]],
 ["Percussion",1,[0,0.85,0,1.6,1.3,2.5,2.5,1.9]],
 ["Low end",0,[1,0.85,0,0,2,0,0,2.3]],
 ["Full kit",1,[1,1,1.5,1.22,1.3,2.5,2,1.4]]
  ];
  const mixParts=(mix=state.take,edits=state.edits)=>mixes[mix][2].map((level,i)=>
    state.locks[i] ?? edits[i] ?? {layer:8*mixes[mix][1]+i,level});
  const title=i=>code(i)+' · '+mixes[i][0];
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const guide = typeof window.installGuideTransport==='function' && 'IntersectionObserver' in window
    ? window.installGuideTransport(play, toggle) : () => {};
  const channel = (() => {
    try { return new BroadcastChannel('fca-audition'); } catch { return null; }
  })();
  const show = value => {status.textContent = value;};
  const labels = ['Kick','Clap','Closed hat','Open hat','Rim','Shaker','Glass tick','Conga'];
  const colors = ['#d7f865','#6ee3db','#fd7b5b','#f5ebd9','#c89bff','#76aafa','#ffca64','#ff85bf'];
  const heading=document.createElement('div');
  heading.className='gw-heading';heading.innerHTML='GROOVE<span></span>';face.append(heading);
  function button(parent,cls,html){
    const b=document.createElement('button');
    b.type='button';b.className=cls;b.innerHTML=html;$(parent).append(b);return b;
  }
  const lockIcon='<svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2.2"><rect x="3" y="8" width="14" height="10" rx="2"/><path d="M6 8V6a4 4 0 0 1 8 0v2"/></svg>';
  const pads=labels.map((label,i)=>{
    const b=button('.gw-kit','gw-pad','<b>0'+(i+1)+'</b><span>'+label+'</span>'+lockIcon);
    b.dataset.pad=i;b.style.setProperty('--slot',colors[i]);
    b.addEventListener('click',()=>selectPad(i));
    return b;
  });
  const choices=mixes.map((mix,i)=>{
    const b=button('.gw-bank','gw-choice',code(i));b.dataset.mix=i;
    b.title=title(i);b.setAttribute('aria-label','Mix '+title(i));
    b.addEventListener('click',()=>change(i));
    return b;
  });
  const actionBtns = $$('.gw-map-button[data-act]');
  function focus(open) {
    map.classList.toggle('gw-focused',open);
    $('.gw-focus').setAttribute('aria-pressed',open);
    $('.gw-focus span').textContent = open ? 'Show full plug-in' : 'Focus on the dial';
    dial.setAttribute('aria-pressed',open);
    const tip = open ? 'Show full plug-in' : 'Focus on the drum pattern';
    dial.title = tip;
    dial.setAttribute('aria-label',tip);
    actionBtns.forEach(b => {b.textContent=open ? b.title : ''});
  }
  function changeView(){focus(!map.classList.contains('gw-focused'))}
  $('.gw-focus').addEventListener('click',changeView);
  dial.addEventListener('click',changeView);
  document.addEventListener('keydown',e=>{
    if (e.key==='Escape' && map.classList.contains('gw-focused') && !$('dialog[open]')) focus(false);
  });
  // The meter reads the audio already present in each layer. It never triggers audio.
  const canvas=dial.querySelector('canvas'), c=canvas.getContext('2d'), tau=2*Math.PI;
  const bg=c.createRadialGradient(439,157,6,439,157,450);
  bg.addColorStop(0,'#16302c');bg.addColorStop(.51,'#151b19');bg.addColorStop(1,'#101312');
  let ctx, audio, transport=null, held=0, raf=0, lastPaint=-1, sample=null, sampleId=0;
  let parts=mixParts(),marks=[];
  const ellipse=(x,y,rx,ry,fill,line,width=1)=>{
    c.beginPath();c.ellipse(x,y,rx,ry,0,0,tau);
    if(fill){c.fillStyle=fill;c.fill()}
    if(line){c.strokeStyle=line;c.lineWidth=width;c.stroke()}
  };
  function meterData(buffer){
    const n=buffer.length/16,d=buffer.getChannelData(0);
    const energy=Array.from({length:16},(_,i)=>{
      let power=0;
      for(let j=Math.round(i*n);j<Math.round((i+1)*n);j++)power+=d[j]*d[j];
      return power;
    });
    const peak=Math.max(...energy);
    const active=energy.map(v=>v>peak*.19);
    const first=active.indexOf(true);
    return {buffer,active,first:Math.max(0,first)/8};
  }
  function refreshMeter(){
    parts=mixParts();
    marks=Array.from({length:16},(_,k)=>parts.map(({layer,level},i)=>
      level && audio?.[layer]?.active[k] ? i : -1).filter(i=>i>=0));
  }
  function paint(pos){
    if(!audio)return;
    const phase=pos/2, active=state.playing && !motion.matches;
    const step=active ? Math.floor(phase*16)%16 : -1;
    c.fillStyle=bg;c.fillRect(0,0,878,312);
    ellipse(439,157,392,131,null,'#8baf4f47',1.5);
    ellipse(439,157,271,87,null,'#2675656b',1.5);
    if(active){
      const a=tau*phase;
      c.beginPath();c.moveTo(439,157);c.lineTo(439+392*Math.sin(a),157-131*Math.cos(a));
      c.strokeStyle='#d6fdd0ac';c.lineWidth=2;c.stroke();
    }
    ellipse(439,157,81,66,'#080f0f','#253a36');
    c.textBaseline='middle';c.textAlign='center';
    c.fillStyle='#e4e8df';c.font='bold 15px Inter, sans-serif';c.fillText('MIX '+code(state.take),439,131);
    c.fillStyle='#d1f768';c.font='bold 20px Inter, sans-serif';c.fillText(mixes[state.take][0],439,156,137);
    const count=parts.filter(p=>p.level).length;
    c.fillStyle='#e4e8df';c.font='14px Inter, sans-serif';c.fillText(count+' / 8 sounds',439,182);
    marks.forEach((hits,k)=>{
      const a=k*tau/16,x=439+392*Math.sin(a),y=157-131*Math.cos(a);
      if(!hits.length)ellipse(x,y,14,14,'#101615','#41524a',1.2);
      hits.forEach((i,j)=>{
        const r=hits.length>1?15.8:18.7;
        const offset=j*36;
        const xx=x-offset*Math.sin(a),yy=y+offset*Math.cos(a);
        const chosen=state.selected===i;
        c.shadowColor=colors[i];c.shadowBlur=step===k?21:8;
        ellipse(xx,yy,r,r,colors[i],chosen?'#fff':null,3);
        c.shadowBlur=0;
        if(state.locks[i])ellipse(xx,yy,r+4,r+4,null,colors[i],2);
        c.fillStyle='#0a1212';c.font='bold 18px Inter, sans-serif';c.fillText(i+1,xx,yy+1);
      });
      if(k===step)ellipse(x,y,23,23,null,'#fbffee',2.6);
    });
    pads.forEach((b,i)=>b.classList.toggle('sounding',step>=0 && marks[step].includes(i)));
  }
  function ui(){
    const {playing,loading,take,bpm,cue,selected:s,locks}=state;
    root.dataset.playing=String(playing);root.dataset.pattern=code(take);
    const mode=loading?'loading':playing?'playing':state.mode;
    play.querySelector('span').textContent=({loading:'Cancel',playing:'Pause',failed:'Retry',paused:'Play GROOVE'})[mode];
    guide(mode);
    refreshMeter();
    $('.gw-pattern').textContent=title(take);
    $('.gw-move span').textContent=cue?'Next bar · '+code(cue.take):'Make It Move';
    $('.gw-move').setAttribute('aria-label',cue?'Make It Move. Cancel mix '+code(cue.take):'Make It Move');
    $('.gw-readout').textContent=heading.querySelector('span').textContent='Mix '+code(take)+' · '+bpm+' BPM';
    tempo.value=bpm;tempo.style.setProperty('--pos',((bpm-100)/40*100)+'%');
    $('#gw-bpm').textContent=bpm+' BPM';tempo.setAttribute('aria-valuetext',bpm+' beats per minute');
    $$('[data-act="move"]').forEach(el=>el.toggleAttribute('data-cued',!!cue));
    choices.forEach((b,i)=>{b.setAttribute('aria-pressed',i===take);b.toggleAttribute('data-cued',i===cue?.take)});
    pads.forEach((b,i)=>{
      b.setAttribute('aria-pressed',s===i);b.toggleAttribute('data-kept',!!locks[i]);
      b.classList.toggle('muted',!parts[i].level);
      const label='Pad '+(i+1)+' · '+labels[i]+(locks[i]?', kept':'')+(parts[i].level?'':', muted');
      b.setAttribute('aria-label',label);b.title=label;
    });
    const n=locks.filter(Boolean).length, tip=$('.gw-tip'), clear=$('.gw-clear');
    const mute=$('.gw-mute'),pin=$('.gw-pin');
    pin.hidden=mute.hidden=s<0;
    clear.hidden=s>=0 || !n;
    tip.textContent=s>=0 ? labels[s] : n ? n+' kept' : playing ? 'Select a pad, then Keep' : 'Tap a pad to hear it';
    tip.style.color=s>=0?colors[s]:'';
    if(s>=0){
      mute.textContent=parts[s].level?'Mute':'Bring in';
      pin.textContent=locks[s]?'Release':'Keep';
      pin.setAttribute('aria-label',pin.textContent+' '+labels[s]);
    }
    const key=$('.topic[data-act="keep"]');
    key.querySelector('span').textContent=s>=0 && locks[s]?'Release':'Keep';
    if(s<0 && state.saved)key.dataset.kept=code(state.saved.take)+' · '+state.saved.bpm;
    else delete key.dataset.kept;
    paint(position());
  }
  function position(now=ctx?.currentTime||0){
    if(!transport)return held;
    return (transport.offset+Math.max(0,now-transport.at)*transport.rate)%2;
  }
  function levelFor(i,p){const a=p[i%8];return a.layer===i?a.level:0}
  function setMix(when){
    if(!transport)return;
    const current=mixParts(),next=state.cue?mixParts(state.cue.take,[]):null;
    const now=ctx.currentTime;
    transport.lanes.forEach(({gain},i)=>{
      const f=gain.gain;
      if(f.cancelAndHoldAtTime)f.cancelAndHoldAtTime(now);
      else {const v=f.value;f.cancelScheduledValues(now);f.setValueAtTime(v,now)}
      const level=levelFor(i,current);
      const finish=when ? Math.min(when,now+.009) : now+.009;
      f.linearRampToValueAtTime(level,finish);
      if(next){
        // End the crossfade at the bar line to preserve the first transient.
        f.setValueAtTime(level,Math.max(finish,when-.008));
        f.linearRampToValueAtTime(levelFor(i,next),when);
      }
    });
  }
  function cueNext(next){
    const now=ctx.currentTime;
    let remaining=(2-position(now))/transport.rate;
    if(remaining<.014)remaining+=2/transport.rate;
    state.cue={time:Math.max(now,transport.at)+remaining,take:next};
    setMix(state.cue.time);
  }
  function commitCue(){
    if(!state.cue||ctx.currentTime<state.cue.time)return;
    state.take=state.cue.take;state.cue=null;state.edits.fill(null);
    show('Try Flip to switch straight away.');ui();
  }
  function animate(){
    if(!state.playing)return;
    commitCue();
    if(!motion.matches && ctx.currentTime-lastPaint>=1/45){
      lastPaint=ctx.currentTime;paint(position());
    }
    raf=requestAnimationFrame(animate);
  }
  function setSpeed(value){
    if (transport){
      commitCue();
      const now=ctx.currentTime;
      transport.offset=position(now);transport.at=Math.max(transport.at,now);transport.rate=value/120;
      for(const lane of transport.lanes)lane.source.playbackRate.setValueAtTime(transport.rate,now);
      if(state.cue)cueNext(state.cue.take);
    }
    state.bpm=value;ui();
  }
  function launch(){
    stopSample();
    const at=ctx.currentTime+.016;
    const master=ctx.createGain();
    master.gain.setValueAtTime(0,at);master.gain.linearRampToValueAtTime(1,at+.004);
    master.connect(ctx.destination);
    const levels=mixParts();
    const lanes=audio.map(({buffer},i)=>{
      const source=ctx.createBufferSource(),gain=ctx.createGain();
      source.buffer=buffer;source.loop=true;source.playbackRate.value=state.bpm/120;
      gain.gain.value=levelFor(i,levels);
      source.connect(gain);gain.connect(master);
      source.onended=()=>{source.disconnect();gain.disconnect()};
      return {source,gain};
    });
    transport={offset:held,at,rate:state.bpm/120,master,lanes};
    lanes.forEach(({source})=>source.start(at,held));
    state.playing=true;state.loading=false;
    channel?.postMessage('pause');ui();animate();
  }
  function rest(){
    setTimeout(()=>{if(!transport&&!state.loading&&!sample&&ctx?.state==='running')ctx.suspend().catch(()=>{})},170);
  }
  function stopSample(){
    ++sampleId;
    if(!sample)return;
    const now=ctx.currentTime;
    sample.gain.gain.setTargetAtTime(0,now,.002);sample.source.stop(now+.012);sample=null;
  }
  function pause(reason='Paused.'){
    stopSample();
    if(!state.playing&&!state.loading){rest();return}
    ++state.generation;
    if(transport){
      commitCue();held=position();
      const now=ctx.currentTime,{master,lanes}=transport;
      master.gain.cancelScheduledValues(now);master.gain.setTargetAtTime(0,now,.003);
      lanes.forEach(lane=>lane.source.stop(now+.019));transport=null;
      setTimeout(()=>master.disconnect(),140);
    }
    state.cue=null;state.playing=state.loading=false;rest();
    cancelAnimationFrame(raf);state.mode='paused';show(reason);ui();
  }
  let filePromise;
  async function loadAudio(){
    const response=await fetch(recording,{cache:'force-cache'});
    if(!response.ok)throw Error('Audio unavailable');
    const data=Uint8Array.from(atob(await response.text()), c=>c.charCodeAt(0));
    const decoded=await ctx.decodeAudioData(data.buffer);
    if(decoded.numberOfChannels!==2||Math.abs(decoded.duration-32)>.001)throw Error('Incomplete audio');
    const frames=ctx.sampleRate*2;
    return Array.from({length:16},(_,i)=>{
      const buf=ctx.createBuffer(2,frames,ctx.sampleRate);
      for(let ch=0;ch<2;ch++){
        const d=decoded.getChannelData(ch);
        buf.getChannelData(ch).set(d.subarray(i*frames,(i+1)*frames));
      }
      return meterData(buf);
    });
  }
  async function ready(){
    if(!ctx){
      ctx=new Audio();
      ctx.addEventListener('statechange',()=>{if(state.playing&&ctx.state!=='running')pause()});
    }
    const start=ctx.resume();
    if(!filePromise)filePromise=loadAudio().catch(err=>{filePromise=null;throw err});
    [audio]=await Promise.all([filePromise,start]);
  }
  function error(){
    pause();state.mode='failed';show('Audio unavailable. Tap Retry to try again.');ui();
  }
  async function playNow(){
    if(state.playing||state.loading)return;
    stopSample();
    const request=++state.generation;
    state.loading=true;state.mode='paused';ui();
    try{
      await ready();
      if(request!==state.generation)return;
      if(document.hidden||$('dialog[open]'))return pause();
      launch();
    }catch{if(request===state.generation)error()}
  }
  function toggle(){
    if(state.playing||state.loading)return pause();
    show('Tap Make It Move to change the next bar.');playNow();
  }
  async function selectPad(i){
    commitCue();stopSample();
    state.selected=state.selected===i?-1:i;
    if(state.selected<0){show('Select a sound or try another mix.');ui();return}
    show(labels[i]+' selected. '+(state.locks[i]?'Tap Release to unlock.':'Tap Keep to hold this sound.'));
    ui();
    if(state.playing||state.loading)return;
    const request=sampleId;
    try{
      await ready();
      if(request!==sampleId||document.hidden||$('dialog[open]')||state.playing||state.loading)return;
      ui();
      // Audition an unaltered excerpt from the selected part, only on tap.
      const {buffer,first}=audio[parts[i].layer];
      const head=Math.max(0,first-.004);
      const length=Math.min(buffer.duration-head,[.41,.257,.115,.25,.11,.128,.11,.212][i]);
      const source=ctx.createBufferSource(),gain=ctx.createGain(),at=ctx.currentTime+.006;
      source.buffer=buffer;
      gain.gain.setValueAtTime(0,at);gain.gain.linearRampToValueAtTime(1,at+.001);
      gain.gain.setValueAtTime(1,at+length-.009);gain.gain.linearRampToValueAtTime(0,at+length);
      source.connect(gain);gain.connect(ctx.destination);
      sample={source,gain};
      source.onended=()=>{source.disconnect();gain.disconnect();if(sample?.source===source)sample=null;rest()};
      channel?.postMessage('pause');source.start(at,head,length);
    }catch{if(request===sampleId)error()}
  }
  function guideAction(key){
    $$('.topic[data-act]').forEach(el=>el.setAttribute('aria-pressed',el.dataset.act===key));
    $$('#guide-notes [data-area]').forEach(el=>el.setAttribute('aria-hidden',el.dataset.area!==key));
    const target=actionBtns.find(el=>el.dataset.act===key);
    target.setAttribute('data-lit','');clearTimeout(target.flash);
    target.flash=setTimeout(()=>target.removeAttribute('data-lit'),320);
  }
  function change(i){
    commitCue();
    state.cue=null;state.take=i;state.edits.fill(null);state.selected=-1;
    setMix();
    const n=state.locks.filter(Boolean).length;
    show(n ? n+' sound'+(n===1?'':'s')+' kept. Tap a kept pad to release it.' : 'Try keeping a sound before you flip.');
    ui();if(!state.playing)playNow();
  }
  function act(key){
    commitCue();guideAction(key);
    const next=(state.take+1)%mixes.length;
    if(key==='move'||key==='flip'){
      if(state.locks.every(Boolean)){
        show('All sounds kept. Release one to hear a change.');return;
      }
      if(key==='flip'||!state.playing){
        if(!state.playing)held=0;
        change(next);return;
      }
      if(state.cue){
        state.cue=null;setMix();show('Staying on mix '+code(state.take)+'.');
      }else{
        cueNext(next);show(title(next)+' on the next bar.');
      }
    }else if(key==='keep'){
      const i=state.selected;
      if(i>=0){
        const kept=!!state.locks[i];
        // Explicitly keeping a quiet pad brings that recorded layer into the mix.
        state.locks[i]=kept?null:{layer:parts[i].layer,level:state.edits[i]?.level??(parts[i].level||1)};
        state.edits[i]=null;
        state.selected=-1;
        setMix(state.cue?.time);
        show(kept?labels[i]+' released.':labels[i]+' kept. Try Flip.');
      }else{
        state.saved={take:state.take,bpm:state.bpm,locks:state.locks.slice(),edits:state.edits.slice()};
        show('Mix '+code(state.take)+' saved. Tap Return to recall it.');
      }
    }else if(key==='return'){
      const v=state.saved;
      state.cue=null;state.selected=-1;
      state.take=v?.take??0;state.locks=v?.locks.slice()??Array(8).fill(null);
      state.edits=v?.edits.slice()??Array(8).fill(null);
      setSpeed(v?.bpm??120);setMix();
      show(v?'Back to your saved mix.':'Back to the original groove.');
    }
    ui();if(!state.playing)playNow();
  }
  $('.gw-pin').addEventListener('click',()=>act('keep'));
  $('.gw-mute').addEventListener('click',()=>{
    commitCue();
    const i=state.selected;if(i<0)return;
    const prev=parts[i],next={layer:prev.layer,level:prev.level?0:mixes[state.take][2][i]||1};
    if(state.locks[i])state.locks[i]=next;else state.edits[i]=next;
    setMix(state.cue?.time);
    show(labels[i]+(next.level?' on.':' muted.'));ui();
    if(!state.playing)playNow();
  });
  $('.gw-clear').addEventListener('click',()=>{
    commitCue();state.locks.fill(null);state.edits.fill(null);
    state.selected=-1;setMix(state.cue?.time);show('All sounds released.');ui();
  });
  play.addEventListener('click',toggle);
  tempo.addEventListener('input',()=>{
    setSpeed(Number(tempo.value));
    if(!state.cue)show('Speed and pitch change together.');
  });
  $('.gw-reset').addEventListener('click',()=>{setSpeed(120);if(!state.cue)show('Back to the original tempo.')});
  $$('[data-act]').forEach(el=>el.addEventListener('click',()=>act(el.dataset.act)));
  if(channel)channel.onmessage=()=>pause();
  document.addEventListener('visibilitychange',()=>{if(document.hidden)pause()});
  window.addEventListener('pagehide',e=>{pause();if(!e.persisted){channel?.close();ctx?.close().catch(()=>{})}});
  $$('.product-actions button,button.editor').forEach(el=>el.addEventListener('click',()=>pause()));
  // Only the corner expand control should open the still image.
  const editor=$('.editor-map .editor');
  editor.addEventListener('click',e=>{
    if(e.detail>0 && !e.target.closest('.expand'))e.stopImmediatePropagation();
  },true);
  panel.hidden=face.hidden=$('.gw-bottom').hidden=$('.gw-controls').hidden=false;
  ui();
})();
