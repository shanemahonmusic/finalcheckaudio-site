// Same product, file and checksum for first-time and returning users.
const slug = document.body.dataset.product;
const scope = JSON.parse(document.getElementById('release').textContent);
const name = slug.toUpperCase();
const dialog = document.querySelector('.purchase-preview');
const offer = {"slug":"afterparty","sku":"TPS003","amount":1500,"url":"https://buy.stripe.com/7sY5kD4jB7TH4hq7TueIw04","active":false};
const checkoutAvailable = () => offer?.active===true && location.origin==='https://finalcheckaudio.com' &&
  location.pathname==='/plugins/'+offer.slug+'/' && offer.slug===slug &&
  scope.sku===offer.sku && scope.amount===offer.amount &&
  scope.files.mac && scope.files.windows && window.top===window.self;
const status = document.querySelector('#purchase-state');
const platformList = document.querySelector('.demo-platforms');
const platformNames = {mac:'Mac', windows:'Windows'};
const instructions = {
  mac:'Close your DAW, unzip the installer and open it to install the Audio Unit and VST3.',
  windows:'Close your DAW and open the x64 VST3 installer. It is unsigned. If Windows blocks it, keep security on and contact support.'
};

let request;
function cancel() {
  request?.abort();
  request=undefined;
  platformList.removeAttribute('aria-busy');
}
window.addEventListener('pagehide', cancel);
async function getFile(platform) {
  cancel();
  const choice=platformNames[platform];
  const file=scope.files[platform];
  if(!file) {
    status.textContent=choice+' downloads are unavailable. '+(platform==='mac'
      ?'The Mac installer includes both AU and VST3 for Apple Silicon and Intel.'
      :'On Windows, use a 64-bit DAW with VST3 support.');
    return;
  }
  const controller=request=new AbortController();
  const {signal}=controller;
  platformList.setAttribute('aria-busy','true');
  status.textContent='Checking the '+name+' installer for '+choice+'…';
  try {
    const url = new URL(file.url);
    if(url.origin!=='https://downloads.finalcheckaudio.com' ||
       !url.pathname.startsWith('/plugins/'+slug+'/1.0/') ||
       url.search || url.hash || !crypto.subtle) throw Error();
    const response=await fetch(file.url,{signal,redirect:'error',credentials:'omit',referrerPolicy:'no-referrer'});
    if(response.status!==200 || response.url!==file.url) throw Error();
    const reader=response.body.getReader();
    const data=new Uint8Array(file.bytes);
    let offset=0;
    for(;;) {
      const {value,done}=await reader.read();
      if(done) break;
      data.set(value,offset);
      offset+=value.byteLength;
    }
    if(offset!==file.bytes) throw Error();
    const hash=new Uint8Array(await crypto.subtle.digest('SHA-256',data));
    if(Array.from(hash,x=>x.toString(16).padStart(2,'0')).join('')!==file.sha256) throw Error();
    if(signal.aborted || (dialog && !dialog.open)) return;
    const link=document.createElement('a');
    link.download=url.pathname.split('/').pop();
    link.href=URL.createObjectURL(new Blob([data],{type:'application/octet-stream'}));
    document.body.append(link);
    try { link.click(); } finally {
      link.remove();
      setTimeout(()=>URL.revokeObjectURL(link.href),60000);
    }
    status.textContent='Installer verified. '+instructions[platform];
  } catch {
    if(!signal.aborted) {
      controller.abort();
      status.textContent='We couldn’t verify this installer. No file was saved. Please try again or contact support.';
    }
  } finally {
    if(request===controller) cancel();
  }
}

for(const button of platformList.querySelectorAll('[data-platform]')) {
  button.addEventListener('click',()=>{
    for(const item of platformList.children) item.setAttribute('aria-pressed',String(item===button));
    getFile(button.dataset.platform);
  });
}

if(dialog) {
  const checkout = dialog.querySelector('.checkout');
  let launcher;
  for(const button of document.querySelectorAll('.product-actions button')) {
    button.addEventListener('click',()=>{
      launcher=button;
      const demo=button.classList.contains('free-demo');
      dialog.querySelector('#purchase-kind').textContent=demo?'Free demo':'Full version';
      dialog.querySelector('#purchase-scope span').textContent=demo?'Try '+name+' in your DAW.':'Permanent licence';
      dialog.querySelector('#purchase-scope strong').textContent=demo?'':'£'+(scope.amount/100);
      dialog.querySelector('.download-help').hidden=!demo;
      checkout.hidden=demo;
      checkout.disabled=demo || !checkoutAvailable();
      checkout.textContent='Continue to checkout';
      platformList.hidden=!demo;
      for(const item of platformList.children) item.setAttribute('aria-pressed','false');
      status.textContent=demo
        ?'Choose your computer. Your seven days start when you select Start 7-day trial in the plug-in. No card required.'
        :checkoutAvailable()?'We’ll email your activation code once payment clears.':'Purchases are coming soon. Try the full plug-in free for seven days.';
      dialog.showModal();
    });
  }
  checkout.addEventListener('click',()=>{
    if(dialog.open && !checkout.hidden && !checkout.disabled && checkoutAvailable())location.assign(offer.url);
  });
  dialog.addEventListener('click',event=>{
    if(event.target===dialog || event.target.closest('.preview-close, .preview-return')) dialog.close();
  });
  dialog.addEventListener('close',()=>{
    if(dialog.open) return;
    cancel();
    if(document.activeElement===document.body) launcher?.focus({preventScroll:true});
  });
}
