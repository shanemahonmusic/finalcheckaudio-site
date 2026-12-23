// Only the approved £50 quote may replace the unchanged £99 link.
const service = 'https://api.finalcheckaudio.com/v1/offers/mvp-christmas-2026';
const end = Date.parse('2027-01-01T00:00:00Z') / 1000;
const price = document.querySelector('[data-price="finalCheck"]');
const standard = document.querySelector('a.hero-buy-btn');
const desktop = location.pathname === '/desktop/';

if (location.origin === 'https://finalcheckaudio.com' && price?.textContent === '£99' &&
    (desktop ? !!price.closest('.app-action') :
      location.pathname === '/final-check/' && standard?.contains(price))) {
  start();
}

async function request(signal, buy = false) {
  const response = await fetch(service,{
    signal, credentials:'omit', redirect:'error', cache:'no-store', referrerPolicy:'no-referrer',
    ...(buy ? {method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({amount:5000,currency:'gbp'})} : {})
  });
  if (response.status !== 200 || response.redirected || response.url !== service ||
      !/^application\/json(?:;|$)/i.test(response.headers.get('content-type')||'')) throw Error();
  return response.json();
}

function start() {
  const row = desktop ? price.closest('.app-action') : standard.closest('.cta-row');
  const message = document.createElement('div');
  message.className = 'fc-price-message';
  message.setAttribute('role','status');
  row.after(message);
  const offer = document.createElement('span');
  offer.className = 'fc-total';
  offer.id = 'fc-christmas';
  offer.innerHTML = '<span class="fc-price-read">Normally £99. Now £50.</span>'+
    '<span aria-hidden="true"><s>£99</s> <b>£50</b> <em>Christmas price</em></span>'+
    '<small><time datetime="2026-12-31">Ends 31 December 2026</time></small>';
  if (desktop) offer.insertAdjacentHTML('beforeend','<small>One-time purchase</small>');

  // A button without an href prevents middle-click or context menus opening £99 behind £50.
  const sale = document.createElement('button');
  sale.type = 'button';
  sale.className = standard?.className || '';
  sale.setAttribute('aria-describedby',offer.id);
  sale.innerHTML = 'Buy Final Check <span data-price="finalCheck">£50</span>';
  sale.addEventListener('click',checkout);

  let current, deadline, refresh, buying = false;
  let remaining = () => 0;
  function clear() {
    clearTimeout(deadline);
    clearTimeout(refresh);
    current?.abort();
    current = undefined;
    buying = false;
    sale.disabled = false;
    remaining = () => 0;
    if (!offer.isConnected) return;
    if (desktop) offer.replaceWith(price);
    else {sale.replaceWith(standard); offer.remove();}
  }
  function regular(text) {
    clear();
    message.textContent = text;
  }
  const expired = 'The Christmas price has ended. The regular price is £99.';
  const unavailable = 'The £50 checkout is unavailable. No checkout opened. The regular price is £99.';

  async function quote() {
    if (document.hidden || buying) return;
    current?.abort();
    const controller = current = new AbortController();
    const limit = setTimeout(()=>controller.abort(),6000);
    const wall = Date.now(), tick = performance.now();
    try {
      const data = await request(controller.signal);
      if (current !== controller) return;
      if (data?.active !== true || data.amount !== 5000 || data.currency !== 'gbp' ||
          data.endsAt !== end || !Number.isSafeInteger(data.now) || data.now <= 0 ||
          data.now >= end || controller.signal.aborted) {
        regular(offer.isConnected ? 'The regular price is now £99.' : '');
        return;
      }
      // Server time decides the price. Use elapsed time only, accounting for sleep.
      remaining = () => (end-data.now)*1000 - Math.max(Date.now()-wall,performance.now()-tick);
      if (remaining() <= 0) {regular(expired);return;}
      message.textContent = '';
      if (!offer.isConnected) {
        if (desktop) price.replaceWith(offer);
        else {standard.replaceWith(sale); row.before(offer);}
      }
      clearTimeout(deadline);
      clearTimeout(refresh);
      deadline = setTimeout(()=>regular(expired),Math.min(remaining(),2147483647));
      refresh = setTimeout(quote,60000);
    } catch {
      if (current === controller) regular(offer.isConnected ? 'The regular price is £99.' : '');
    } finally {
      clearTimeout(limit);
    }
  }

  async function checkout(event) {
    event.preventDefault();
    if (buying || !sale.isConnected || document.hidden) return;
    if (remaining() <= 0) {regular(expired);return;}
    buying = true;
    sale.disabled = true;
    current?.abort();
    const controller = current = new AbortController();
    const limit = setTimeout(()=>controller.abort(),10000);
    try {
      const data = await request(controller.signal,true);
      if (current !== controller) return;
      if (remaining() <= 0) {regular(expired);return;}
      if (controller.signal.aborted || typeof data?.url !== 'string' ||
          !/^https:\/\/checkout\.stripe\.com\/[a-zA-Z0-9]\/pay\/cs_live_[a-zA-Z0-9]+(?:#[^\s]*)?$/.test(data.url)) throw Error();
      location.assign(data.url);
    } catch {
      if (current === controller) regular(unavailable);
    } finally {
      clearTimeout(limit);
    }
  }

  // Restore the normal markup in the back/forward cache. A resumed page re-quotes.
  window.addEventListener('pagehide',clear);
  window.addEventListener('pageshow',event=>{if (event.persisted) quote();});
  document.addEventListener('visibilitychange',()=>{if(document.hidden)clear(); else quote();});
  window.addEventListener('focus',quote);
  quote();
}
