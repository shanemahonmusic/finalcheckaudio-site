// Native AFTERPARTY 0.4.0 crops in the order tempo, repeat time, mode,
// division, Movement, Feedback and Mix. Values are atlas cell indices.
const layouts = {
  dryStab:     [0,0,0,0,0,6,13],
  straight:    [0,0,0,0,0,6,14],
  dotted:      [0,1,0,1,0,6,14],
  triplet:     [0,2,0,2,0,6,14],
  dryHit:      [1,3,0,1,1,7,13],
  throw:       [1,3,0,1,1,7,15],
  bounce:      [1,4,0,0,2,8,16],
  feedback:    [1,4,0,0,2,9,16],
  dryHeld:     [2,5,0,1,3,10,13],
  lift:        [2,5,0,1,3,10,15],
  freeze:      [2,5,0,1,3,10,15],
  drift:       [2,6,1,0,2,11,16],
  mix:         [2,6,1,0,2,11,17],
  movement0:   [2,5,1,1,0,12,18],
  movement50:  [2,5,1,1,4,12,18],
  movement100: [2,5,1,1,5,12,18]
};

// The three new performances share Throw's 124 BPM settings. All state
// boundaries below are samples from the native 44.1 kHz performances.
const throws = new Set(['throw','roll','brake','combo']);
const row = {idle:0,armed:1,heldLift:2,lifting:3,returning:4,frozen:5,held:6,tail:7,
  captured:8,waiting:9,rolling:10,queuedStop:11,slowing:12,braking:13,
  liftBar:14,rollBar:15,brakeBar:16};
function padState(key,n) {
  if (key === 'lift' && n >= 72765 && n < 162288)
    return n < 74088 ? row.armed : n < 75632 ? row.heldLift :
      n < 158760 ? row.lifting : row.returning;
  if (key === 'freeze' && n >= 61960 && n < 191394) return row.frozen;
  // The still and the start of each looped Throw show the captured
  // vocal ready for either follow-up, as in the native rollReady frame.
  if (throws.has(key) && (n < 0 || key === 'throw' && n < 1323)) return row.captured;
  if (!throws.has(key) || n < 1323) return row.idle;
  if (key === 'throw') return n < 67473 ? row.held : n < 84579 ? row.tail : row.captured;
  if (n < 18963) return row.held;
  if (n < 36069) return row.tail;
  if (key === 'brake') return n < 48510 ? row.captured : n < 59179 ? row.braking : row.idle;
  if (n < 42336) return row.captured;
  if (n < 85355) return row.waiting;
  if (n >= 170709) return row.idle;
  if (key === 'combo' && n >= 123480) return n < 160040 ? row.queuedStop : row.slowing;
  return row.rolling;
}

export function drawAfterparty(ctx, sprite, key, seconds = null, previous = null, reduced = false) {
  const layout = throws.has(key) ? layouts.throw : layouts[key];
  if (!layout) return previous;
  const [tempo,time,mode,division,movement,feedback,mix] = layout;
  const n = Number.isFinite(seconds) ? Math.floor(seconds*44100) : -1;
  const state = padState(key,n);
  const progress = (at,length) => reduced ? 0 : Math.round(109*Math.min(1,(n-at)/length));
  const lift = state === row.heldLift || state === row.lifting ? progress(74088,84672) : 0;
  const roll = state >= row.rolling && state <= row.slowing ? progress(85355,85354) : 0;
  // The combined stop completes its ramp in 0.43 beats, before the bar ends.
  const brake = state === row.braking ? progress(48510,10669) :
    state === row.slowing ? progress(160040,0.43*44100*60/124) : 0;
  const frame = [key,state,lift,roll,brake].join('/');
  if (previous === frame) return previous;
  const crop = (sx,sy,w,h,x,y) => ctx.drawImage(sprite,sx,sy,w,h,x,y,w,h);
  const dial = (i,x) => {
    if (i < 18) crop(i%6*136,640+Math.floor(i/6)*180,136,180,x,391);
    else crop(652,1180+(i-18)*180,136,180,x,391);
  };
  if (!previous?.startsWith(key+'/')) {
    crop(tempo*64,0,64,24,891,60);
    crop(192+time*88,0,88,24,978,155);
    crop(0,24,704,22,318,710);
    crop(0,48+mode*86,480,86,456,144);
    crop(0,220+division*140,508,140,580,237);
    dial(movement,509);
    dial(feedback,709);
    dial(mix,909);
  }
  const y = index => 1180+index*120;
  crop(0,y(state),642,120,456,570);
  // Keep the native button edges, legends and lamps. Reveal only the real
  // four-pixel progress strips as the corresponding audio frames play.
  function bar(x,empty,full,width) {
    const sx=x-456;
    if (state!==empty) crop(sx,y(empty)+91,109,4,x,661);
    if (width) ctx.drawImage(sprite,sx,y(full)+91,109,4,x,661,width,4);
  }
  if (state===row.heldLift || state===row.lifting) bar(480,row.heldLift,row.liftBar,lift);
  if (state>=row.rolling && state<=row.slowing) bar(843,row.rolling,row.rollBar,roll);
  if (state===row.braking || state===row.slowing) bar(964,row.braking,row.brakeBar,brake);
  return frame;
}
