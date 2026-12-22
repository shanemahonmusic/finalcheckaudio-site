// One secondary transport, living in the same space as the invitation.
// The primary player is the sole source of playback state.
window.installGuideTransport = function (primary, toggle) {
  const tray = document.querySelector('.guide-tray');
  const button = document.createElement('button');
  const message = document.createElement('span');
  button.type = 'button';
  button.className = 'guide-toggle';
  button.hidden = true;
  message.className = 'guide-error';
  message.setAttribute('role','status');
  tray.append(message,button);
  button.addEventListener('click', toggle);
  let inView = true, state, tried = false, showTransport = false;
  function render() {
    const failed = state === 'failed';
    // Once revealed, keep Pause in place even when a small scroll brings
    // the edge of the main transport back into view.
    if (tried && !inView) showTransport = true;
    if (inView && state === 'paused') showTransport = false;
    button.hidden = !failed && !showTransport && document.activeElement !== button;
    const label = {playing:'Pause', loading:'Cancel', failed:'Retry', paused:'Resume'}[state];
    if (button.textContent !== label) button.textContent = label || '';
    const info = failed ? 'Couldn’t play. Try again.' : '';
    if (message.textContent !== info) message.textContent = info;
    button.dataset.state = state;
  }
  button.addEventListener('blur', render);
  const visibility = new IntersectionObserver(([entry]) => {
    inView = entry.intersectionRatio >= .6;
    render();
  }, {threshold:[0,.6],rootMargin:'-72px 0px 0px'});
  visibility.observe(primary);
  return next => {
    state = next;
    if (state==='failed' || state==='loading' || state==='playing') tried = true;
    if (state==='playing') tray.classList.add('heard');
    tray.classList.toggle('feedback',state==='failed');
    render();
  };
};
