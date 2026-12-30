/* Local browser regression tests. All Supabase traffic is replaced by a fixture API.
   Run: node kitpaisan/tests/runtime-browser.cjs
   Optional CHROME_PATH selects a Chromium executable. No real accounts/data are used. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const http = require('node:http');
const { spawn } = require('node:child_process');
const root = process.env.POS_TEST_ROOT || path.resolve(__dirname, '../..');
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const prefix = 'pos_barcode_shop_kitpaisan_';
const product = {id:'p1',name:'สินค้าปกติ',sku:'4289631001',price:85,stock:100,category:'ทดสอบ',unit:'หลอด',icon:'📦',hidden:false};
const initialProfile = {storeName:'ร้านทดสอบ',storeAddress:'ที่อยู่ในเครื่อง',storePhone:'0812345678',taxId:'1234567890123'};
const fixture = {
  products:[{...product,id:'kitpaisan:p1',shop_key:'kitpaisan',sync_revision:1,is_hidden:false}],
  sales:[], settings:[{id:'shop-kitpaisan',shop_key:'kitpaisan',store_name:'',store_address:'',store_phone:'',tax_id:''}],
  requests:[], failProfile:false, failProducts:false, failLogin:false, failRefresh:false,
  profileDelay:0, ignoreProfile:false
};
const session = () => ({access_token:'fixture-access',refresh_token:'fixture-refresh',expires_at:Math.floor(Date.now()/1000)+3600,user:{id:'fixture-owner'}});
async function body(req) { let value=''; for await (const part of req) value+=part; return value ? JSON.parse(value) : null; }
const server = http.createServer(async (req,res) => {
  try {
    const parsed = new URL(req.url,'http://localhost');
    if (parsed.pathname === '/__mock') {
      const api = new URL(parsed.searchParams.get('path'),'https://fixture.invalid');
      const data = await body(req);
      fixture.requests.push({method:req.method,path:api.pathname,query:api.search,data});
      res.setHeader('Content-Type','application/json');
      if (api.pathname === '/auth/v1/token') {
        if (fixture.failLogin || fixture.failRefresh && api.searchParams.get('grant_type')==='refresh_token') {res.statusCode=400; return res.end(JSON.stringify({error_description:'Invalid credentials'}));}
        return res.end(JSON.stringify(session()));
      }
      if (api.pathname === '/auth/v1/logout') return res.end('{}');
      if (api.pathname === '/rest/v1/products') {
        assert.equal(api.searchParams.get('shop_key'),'eq.kitpaisan');
        if (fixture.failProducts) {res.statusCode=503; return res.end('{"message":"fixture unavailable"}');}
        const offset=Number(api.searchParams.get('offset')||0),limit=Number(api.searchParams.get('limit')||1000);
        return res.end(JSON.stringify(fixture.products.slice(offset,offset+limit)));
      }
      if (api.pathname === '/rest/v1/shop_settings') {
        if (req.method==='POST') {
          if (fixture.failProfile) {res.statusCode=503; return res.end('{"message":"fixture unavailable"}');}
          assert.equal(data[0].shop_key,'kitpaisan');
          if (!fixture.ignoreProfile) fixture.settings=[...data];
          if (fixture.profileDelay) await pause(fixture.profileDelay);
          return res.end(JSON.stringify(data));
        }
        assert.equal(api.searchParams.get('shop_key'),'eq.kitpaisan');
        return res.end(JSON.stringify(fixture.settings));
      }
      if (api.pathname === '/rest/v1/sales') {
        if(req.method==='POST') {
          for (const row of data) {
            assert.equal(row.shop_key,'kitpaisan');
            const i=fixture.sales.findIndex(s=>s.number===row.number);
            if(i<0)fixture.sales.push(row);else fixture.sales[i]=row;
          }
          return res.end('[]');
        }
        assert.equal(api.searchParams.get('shop_key'),'eq.kitpaisan');
        return res.end(JSON.stringify(fixture.sales));
      }
      if(api.pathname==='/rest/v1/rpc/save_kitpaisan_product') {
        assert.ok(data.p_product.id.startsWith('kitpaisan:'));
        const i=fixture.products.findIndex(p=>p.id===data.p_product.id);
        const row={...(fixture.products[i]||{}),...data.p_product,shop_key:'kitpaisan',sync_revision:(fixture.products[i]?.sync_revision||0)+1};
        if(i<0)fixture.products.push(row);else fixture.products[i]=row;
        return res.end(JSON.stringify(row));
      }
      res.statusCode=404;return res.end('{"message":"Unexpected fixture route"}');
    }
    const file=path.resolve(root,'.'+decodeURIComponent(parsed.pathname)+(parsed.pathname.endsWith('/')?'index.html':''));
    if(!file.startsWith(root+path.sep)){res.statusCode=403;return res.end();}
    const content=await fs.promises.readFile(file);
    res.setHeader('Content-Type',file.endsWith('.js')?'text/javascript':file.endsWith('.css')?'text/css':file.endsWith('.webmanifest')?'application/manifest+json':'text/html');
    res.setHeader('Cache-Control','no-store');res.end(content);
  } catch(error) {res.statusCode=500;res.end(String(error.stack));}
});
class CDP {
  constructor(socket) {
    this.socket=socket;this.id=0;this.pending=new Map();this.errors=[];
    socket.addEventListener('message', event=>{
      const value=JSON.parse(event.data);
      if(value.id) {const task=this.pending.get(value.id);this.pending.delete(value.id);if(value.error)task?.reject(Error(JSON.stringify(value.error)));else task?.resolve(value.result);}
      else if(value.method==='Runtime.exceptionThrown')this.errors.push(value.params.exceptionDetails);
    });
  }
  static async connect(url) {
    const socket=new WebSocket(url);await new Promise((resolve,reject)=>{socket.addEventListener('open',resolve,{once:true});socket.addEventListener('error',reject,{once:true});});return new CDP(socket);
  }
  send(method,params={}) {return new Promise((resolve,reject)=>{const id=++this.id;this.pending.set(id,{resolve,reject});this.socket.send(JSON.stringify({id,method,params}));});}
  async eval(expression) {
    const result=await this.send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});
    if(result.exceptionDetails)throw Error(JSON.stringify(result.exceptionDetails));return result.result.value;
  }
  async until(expression, timeout=12000) {
    const start=Date.now();let last;
    while(Date.now()-start<timeout) {try {last=await this.eval(expression);if(last)return last;}catch(_){}await pause(75);}
    throw Error('Timed out: '+expression+' Last: '+JSON.stringify(last)+' Errors: '+JSON.stringify(this.errors));
  }
  close() {this.socket.close();}
}
let chrome,browser;const pages=[];const results=[];
function passed(name){results.push(name);console.log('PASS '+name);}
(async()=>{
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const origin='http://127.0.0.1:'+server.address().port;
  const exe=process.env.CHROME_PATH||['C:/Program Files/Google/Chrome/Application/chrome.exe','C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(p=>fs.existsSync(p));
  assert.ok(exe,'Chromium browser required');
  const profile=fs.mkdtempSync(path.join(os.tmpdir(),'pos-kitpaisan-test-'));
  chrome=spawn(exe,['--headless=new','--disable-gpu','--remote-debugging-port=0','--user-data-dir='+profile,'--no-first-run','--no-default-browser-check','--disable-background-networking','--disable-component-update','--disable-sync','about:blank'],{windowsHide:true,stdio:'ignore'});
  const portFile=path.join(profile,'DevToolsActivePort');
  for(let n=0;n<100&&!fs.existsSync(portFile);n++)await pause(100);
  const port=Number(fs.readFileSync(portFile,'utf8').split('\n')[0]);
  const version=await (await fetch('http://127.0.0.1:'+port+'/json/version')).json();
  browser=await CDP.connect(version.webSocketDebuggerUrl);
  async function page({valid=false,expired=false,seed=true}={}) {
    const {browserContextId}=await browser.send('Target.createBrowserContext');
    const {targetId}=await browser.send('Target.createTarget',{url:'about:blank',browserContextId});
    const list=await (await fetch('http://127.0.0.1:'+port+'/json/list')).json();
    const p=await CDP.connect(list.find(t=>t.id===targetId).webSocketDebuggerUrl);pages.push(p);
    await p.send('Runtime.enable');await p.send('Page.enable');
    const saved=session();if(expired)saved.expires_at=Math.floor(Date.now()/1000)-60;
    await p.send('Page.addScriptToEvaluateOnNewDocument',{source:`
      window.__loginVisibleFrames=0;const watchLogin=()=>{const el=document.getElementById('authGate');if(el&&!el.hidden&&getComputedStyle(el).display!=='none')window.__loginVisibleFrames++;requestAnimationFrame(watchLogin);};requestAnimationFrame(watchLogin);
      window.__networkDown=sessionStorage.getItem('fixture-offline')==='true';window.__liveSupabaseRequests=0;
      Object.defineProperty(navigator,'onLine',{get:()=>!window.__networkDown});
      const nativeFetch=window.fetch.bind(window);
      window.fetch=(input,options={})=>{
        const url=String(input);
        if(url.startsWith('https://yqsxmrivniegazutpajx.supabase.co')) {window.__liveSupabaseRequests++;
          if(window.__networkDown)return Promise.reject(Error('fixture offline'));
          return nativeFetch('/__mock?path='+encodeURIComponent(url.slice('https://yqsxmrivniegazutpajx.supabase.co'.length)),options);
        }
        return nativeFetch(input,options);
      };
      if(!sessionStorage.getItem('fixture-initialized')) {
        ${seed ? 'localStorage.setItem('+JSON.stringify(prefix+'pos_products_v1')+','+JSON.stringify(JSON.stringify([product]))+');localStorage.setItem('+JSON.stringify(prefix+'pos_settings_v1')+','+JSON.stringify(JSON.stringify(initialProfile))+');' : ''}
        localStorage.setItem('pos_barcode_shop_kitmongkol_pos_settings_v1','{"storeName":"OTHER SHOP"}');
        localStorage.setItem('pos_barcode_shop_kitmongkol_pos_products_v1','[{"id":"other","price":999}]');
        sessionStorage.setItem('pos_supabase_session_v1',${JSON.stringify(JSON.stringify(session()))});
        ${valid||expired ? 'sessionStorage.setItem('+JSON.stringify(prefix+'pos_supabase_session_v1')+','+JSON.stringify(JSON.stringify(saved))+');' : ''}
        sessionStorage.setItem('fixture-initialized','yes');
      }
    `});
    await p.send('Page.navigate',{url:process.env.POS_LIVE_LOGIN_URL||origin+'/kitpaisan/'});
    return p;
  }
  const login=await page();
  await login.until("document.getElementById('authMessage')?.textContent.includes('เข้าสู่ระบบ')");
  assert.equal(await login.eval("document.querySelector('.app-shell')"),null);
  assert.equal(await login.eval("typeof window.posBill"),'undefined');
  passed('No session: only Login exists; shared legacy session cannot unlock Kitpaisan');
  if(process.env.POS_LIVE_LOGIN_URL){assert.equal(await login.eval('window.__liveSupabaseRequests'),0);passed('Published Login guard verified in fresh isolated browser with zero Supabase requests');return;}
  await login.eval("caches.open('barcode-kitmongkol-fixture').then(cache=>cache.put('/kitmongkol/fixture',new Response('keep other shop')))");
  await login.eval("document.getElementById('authUsername').value='admin';document.getElementById('authPassword').value='fixture';document.getElementById('authForm').requestSubmit()");
  await login.until("document.body.classList.contains('pos-authenticated') && document.body.dataset.cloudStatus==='synced'");
  assert.equal(fixture.settings[0].store_address,initialProfile.storeAddress);
  assert.equal(fixture.settings[0].store_phone,initialProfile.storePhone);
  assert.equal(fixture.settings[0].tax_id,initialProfile.taxId);
  passed('Login mounts POS and blank server profile preserves and uploads local fields');

  await login.eval("document.querySelector('.nav-item[data-view=reports]').click()");
  const previousLoad = await login.eval("performance.timeOrigin");
  await login.send('Page.reload',{ignoreCache:true});
  await login.until("performance.timeOrigin !== "+previousLoad+" && document.body.classList.contains('pos-authenticated') && document.querySelector('#reportsView.active-view')");
  assert.equal(await login.eval('window.__loginVisibleFrames'),0);
  passed('Valid session refresh restores the selected view without a Login flash');
  await login.send('Emulation.setDeviceMetricsOverride',{width:1440,height:1000,deviceScaleFactor:1,mobile:false});
  assert.equal(await login.eval("document.getElementById('resetDemoBtn')"),null);
  assert.equal(await login.eval("typeof window.resetDemo"),'undefined');
  assert.equal(await login.eval("document.querySelector('.data-danger-panel')"),null);
  assert.equal(await login.eval("document.getElementById('settingsView').textContent.includes('ล้างข้อมูล')"),false);
  for (const file of ['index.html','pos-offline/index.html','pos-offline/app-kitpaisan.js','pos-offline/app.js']) {
    assert.equal(/resetDemo|resetDemoBtn|ล้างข้อมูลทั้งเว็บไซต์/.test(fs.readFileSync(path.join(root,'kitpaisan',file),'utf8')),false);
  }
  passed('All Kitpaisan settings entries and application functions no longer expose a data reset');

  const initialLayout=await login.eval("({sidebar:document.querySelector('.sidebar').getBoundingClientRect().width,main:document.querySelector('.main-content').getBoundingClientRect().width})");
  await login.eval("document.getElementById('sidebarToggle').click()");
  assert.equal(await login.eval("document.querySelector('.sidebar').getBoundingClientRect().width"),72);
  assert.ok(await login.eval("document.querySelector('.main-content').getBoundingClientRect().width")>initialLayout.main);
  assert.equal(await login.eval("document.getElementById('sidebarToggle').getAttribute('aria-expanded')"),'false');
  assert.ok(await login.eval("[...document.querySelectorAll('.nav-item')].every(n=>n.getAttribute('aria-label')&&n.title)"));
  await login.eval("document.querySelector('.nav-item[data-view=products]').click()");
  assert.equal(await login.eval("document.getElementById('productsView').classList.contains('active-view')"),true);
  await login.eval("document.querySelector('.nav-item[data-view=hidden-products]').click()");
  assert.equal(await login.eval("document.getElementById('hidden-productsView').classList.contains('active-view')"),true);
  const collapsedLoad=await login.eval("performance.timeOrigin");
  await login.send('Page.reload');
  await login.until("performance.timeOrigin!=="+collapsedLoad+"&&document.body.classList.contains('pos-authenticated')");
  assert.equal(await login.eval("document.querySelector('.app-shell').classList.contains('sidebar-collapsed')"),true);
  await login.eval("document.getElementById('sidebarToggle').click()");
  assert.equal(await login.eval("document.querySelector('.sidebar').getBoundingClientRect().width"),initialLayout.sidebar);
  passed('Collapsed sidebar keeps accessible navigation, expands workspace, persists and expands back');

  await login.eval("document.querySelector('.nav-item[data-view=sales]').click()");
  const sizes=await login.eval("({cart:document.querySelector('.cart-panel').getBoundingClientRect().width,catalog:document.querySelector('.catalog-panel').getBoundingClientRect().width,gap:parseFloat(getComputedStyle(document.querySelector('.sales-layout')).gap),main:document.querySelector('.main-content').clientWidth})");
  const oldContent=Math.min(1500,sizes.main)-74, oldInner=oldContent-22;
  const oldCart=Math.max(350,oldInner*0.8/2.3), oldCatalog=oldInner-oldCart;
  assert.ok(sizes.cart>oldCart,JSON.stringify(sizes));
  assert.ok(sizes.catalog>=oldCatalog,JSON.stringify({sizes,oldCatalog}));
  for (const width of [1920,1280,1024,760,390]) {
    await login.send('Emulation.setDeviceMetricsOverride',{width,height:1000,deviceScaleFactor:1,mobile:false});
    await pause(40);
    assert.ok(await login.eval("document.documentElement.scrollWidth<=innerWidth+1"),'Horizontal overflow at '+width);
    const layout=await login.eval("({cart:document.querySelector('.cart-panel').getBoundingClientRect().toJSON(),catalog:document.querySelector('.catalog-panel').getBoundingClientRect().toJSON()})");
    if(width===390) {
      assert.ok(layout.cart.top>=layout.catalog.bottom-1);
      await login.eval("document.getElementById('sidebarToggle').click();document.querySelector('.nav-item[data-view=reports]').click()");
      assert.equal(await login.eval("document.querySelector('.app-shell').classList.contains('sidebar-collapsed')"),true);
    }
  }
  await login.send('Emulation.setDeviceMetricsOverride',{width:1440,height:1000,deviceScaleFactor:1,mobile:false});
  passed('Wider cart preserves desktop catalogue space and responsive layout has no horizontal overflow');
  for (const width of [1920,1440,1280,1024]) {
    await login.send('Emulation.setDeviceMetricsOverride',{width,height:1000,deviceScaleFactor:1,mobile:false});
    await pause(80);
    await login.eval("if(!document.querySelector('.app-shell').classList.contains('sidebar-collapsed'))document.getElementById('sidebarToggle').click();document.querySelector('.nav-item[data-view=sales]').click()");
    await pause(60);
    const baseline=await login.eval("(()=>{const shell=document.querySelector('.app-shell');shell.style.setProperty('--collapsed-cart-extra','0px');return {cart:document.querySelector('.cart-panel').getBoundingClientRect().width,cols:getComputedStyle(document.querySelector('.product-grid')).gridTemplateColumns.split(' ').length};})()");
    await pause(80);
    const fitted=await login.eval("({cart:document.querySelector('.cart-panel').getBoundingClientRect().width,cols:getComputedStyle(document.querySelector('.product-grid')).gridTemplateColumns.split(' ').length,extra:parseFloat(document.querySelector('.app-shell').style.getPropertyValue('--collapsed-cart-extra'))})");
    assert.ok(fitted.cart>=baseline.cart);
    assert.ok(fitted.cols>=baseline.cols,'Lost product columns at '+width);
    assert.ok(fitted.extra>=0&&fitted.extra<=32);
    if(width===1920) assert.ok(fitted.cart>baseline.cart,'Large collapsed layout should widen cart '+JSON.stringify({baseline,fitted,details:await login.eval("({main:document.querySelector('.main-content').clientWidth,grid:document.querySelector('.product-grid').clientWidth,style:getComputedStyle(document.querySelector('.sales-layout')).gridTemplateColumns})")}));
    assert.ok(await login.eval("document.documentElement.scrollWidth<=innerWidth+1"));
  }
  await login.send('Emulation.setDeviceMetricsOverride',{width:1440,height:1000,deviceScaleFactor:1,mobile:false});
  await login.eval("if(document.querySelector('.app-shell').classList.contains('sidebar-collapsed'))document.getElementById('sidebarToggle').click()");
  passed('Collapsed cart spends at most 32 spare pixels without losing product columns');

  await login.eval("document.querySelector('.nav-item[data-view=sales]').click()");

  await login.eval("addToCart('p1')");
  assert.equal(await login.eval("document.querySelectorAll('.bill-inline-input').length"),0);
  assert.equal(await login.eval("document.querySelector('.bill-hint').hidden"),true);
  assert.equal(await login.eval("document.querySelectorAll('.bill-price-display').length"),1);
  assert.ok(await login.eval("document.querySelector('.bill-price-column .bill-price-display')!==null"));
  assert.equal(await login.eval("document.querySelector('.bill-line-total').hidden"),true);
  assert.equal(await login.eval("document.querySelector('.bill-item > div:first-child .bill-price-display')"),null);
  assert.equal(await login.eval("getComputedStyle(document.querySelector('.bill-name-display')).borderTopWidth"),'0px');
  await login.eval("document.querySelector('.bill-name-display').click();document.querySelector('.bill-name').value='ชื่อชั่วคราว';document.querySelector('.bill-name').dispatchEvent(new Event('input'));document.querySelector('.bill-name').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}))");
  assert.equal(await login.eval("document.querySelector('.bill-name')"),null);
  assert.equal(await login.eval("document.querySelector('.bill-name-display').textContent"),'ชื่อชั่วคราว');
  assert.equal(await login.eval("document.querySelector('.bill-hint').hidden"),false);
  await login.eval("document.querySelector('.bill-name-display').click();document.querySelector('.bill-name').value='สินค้าปกติ';document.querySelector('.bill-name').dispatchEvent(new Event('input'));document.querySelector('.bill-name').blur()");
  assert.equal(await login.eval("document.querySelector('.bill-name')"),null);
  assert.equal(await login.eval("document.querySelector('.bill-hint').hidden"),true);
  await login.eval("document.querySelector('.bill-price-display').click();document.querySelector('.bill-price').value='0';document.querySelector('.bill-price').dispatchEvent(new Event('input'));document.querySelector('.bill-price').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}))");
  assert.equal(await login.eval("window.posBill.subtotal()"),0);
  assert.equal(await login.eval("document.querySelector('.bill-hint').hidden"),false);
  await login.eval("document.querySelector('.bill-price-display').click();document.querySelector('.bill-price').value='85';document.querySelector('.bill-price').dispatchEvent(new Event('input'));document.querySelector('.bill-price').blur()");
  assert.equal(await login.eval("document.querySelector('.bill-hint').hidden"),true);
  passed('Inline editors open only on click, commit on Enter/blur and flag only changed bill rows');
  await login.eval("cart=[];renderCart();addToCart('p1');document.querySelector('.bill-name-display').click();document.querySelector('.bill-name').value='ราคาพิเศษเฉพาะลูกค้า';document.querySelector('.bill-name').dispatchEvent(new Event('input'));document.querySelector('.bill-name').blur();document.querySelector('.bill-price-display').click();document.querySelector('.bill-price').value='70.25';document.querySelector('.bill-price').dispatchEvent(new Event('input'));changeQty('p1',1);document.getElementById('discountInput').value='10';document.getElementById('discountInput').dispatchEvent(new Event('input'))");
  assert.deepEqual(await login.eval("window.posBill.totals()"),{subtotal:140.5,discount:14.05,total:126.45});
  assert.equal(await login.eval("document.querySelector('.bill-price-column .bill-price-display').textContent"),'฿70.25');
  assert.equal(await login.eval("document.querySelector('.bill-line-total').textContent"),'รวม ฿140.50');
  assert.equal(await login.eval("document.querySelector('.bill-line-total').hidden"),false);
  assert.equal(await login.eval("document.querySelectorAll('.bill-price-display').length"),1);
  passed('Only right-hand unit price edits; quantity changes show a separate read-only line total');
  assert.equal(await login.eval("products[0].price"),85);
  assert.equal(await login.eval("products[0].name"),product.name);
  passed('Bill name/price edits recalculate quantity and discount without changing catalogue');

  await login.eval("document.querySelector('.bill-name-display').click();window.editedNameInput=document.querySelector('.bill-name');window.editedNameInput.focus();window.editedNameInput.setSelectionRange(2,2);window.posCloudSync.syncNow()");
  assert.equal(await login.eval("document.activeElement===window.editedNameInput && window.editedNameInput.selectionStart===2"),true);
  passed('Background sync preserves the focused cart editor and caret');

  await login.eval("document.getElementById('checkoutBtn').click();document.getElementById('cashReceived').value='200';document.getElementById('cashReceived').dispatchEvent(new Event('input'));document.getElementById('confirmPaymentBtn').click()");
  await login.until("sales.length===1 && document.querySelector('#receiptPaper').textContent.includes('ราคาพิเศษเฉพาะลูกค้า')");
  assert.equal(await login.eval("sales[0].items[0].price"),70.25);
  assert.equal(await login.eval("sales[0].change"),73.55);
  await login.eval("window.posCloudSync.syncNow()");
  await login.until("document.body.dataset.cloudStatus==='synced'");
  assert.equal(fixture.sales[0].data.items[0].name,'ราคาพิเศษเฉพาะลูกค้า');
  assert.equal(fixture.sales[0].data.items[0].price,70.25);
  await login.eval("closeModal('receiptModal');addToCart('p1')");
  assert.equal(await login.eval("window.posBill.items()[0].price"),85);
  assert.equal(await login.eval("window.posBill.items()[0].name"),product.name);
  await login.eval("products[0].name='ชื่อปัจจุบัน';products[0].price=999;renderReports();document.querySelector('[data-sale-action=view]').click()");
  assert.ok(await login.eval("document.querySelector('#receiptPaper').textContent.includes('ราคาพิเศษเฉพาะลูกค้า')"));
  assert.ok(await login.eval("document.querySelector('#receiptPaper').textContent.includes('70.25')"));
  passed('Checkout persists actual bill values; new bill defaults and reprint snapshot remain correct');

  await login.eval("closeModal('receiptModal');document.querySelector('.bill-price-display').click();document.querySelector('.bill-price').value='-1';document.querySelector('.bill-price').dispatchEvent(new Event('input'));document.getElementById('discountInput').dispatchEvent(new Event('input'))");
  assert.equal(await login.eval("document.getElementById('checkoutBtn').disabled"),true);
  await login.eval("document.querySelector('.bill-price').value='85';document.querySelector('.bill-price').dispatchEvent(new Event('input'))");
  passed('Invalid bill prices cannot be checked out, including after discount changes');

  await login.eval("closeModal('receiptModal');window.__networkDown=true;window.dispatchEvent(new Event('offline'));const f=document.getElementById('settingsForm');f.elements.storeName.value='ชื่อร้านใหม่';f.elements.storeAddress.value='ที่อยู่ใหม่';f.elements.storePhone.value='0899999999';f.elements.taxId.value='9999999999999';f.dispatchEvent(new Event('input',{bubbles:true}));f.requestSubmit()");
  assert.equal(await login.eval("JSON.parse(localStorage.getItem('pos_settings_v1')).storePhone"),'0899999999');
  assert.equal(await login.eval("document.getElementById('syncStatusBadge').dataset.state"),'pending');
  assert.ok(await login.eval("document.getElementById('profileSaveStatus').textContent.includes('รอส่ง')"));
  await login.eval("sessionStorage.setItem('fixture-offline','true')");
  // Chrome's ignoreCache reload deliberately bypasses service workers for that
  // navigation. Restore a normal controlled page before cutting the network.
  const controlledLoad = await login.eval("performance.timeOrigin");
  await login.send('Page.reload');
  await login.until("performance.timeOrigin !== "+controlledLoad+" && document.body.classList.contains('pos-authenticated')");
  await login.eval("navigator.serviceWorker.ready");
  try { await login.until("navigator.serviceWorker.controller!==null"); }
  catch(error) {
    console.error('SW diagnostic',await login.eval("Promise.all([navigator.serviceWorker.getRegistrations().then(rs=>rs.map(r=>({scope:r.scope,active:r.active?.state,waiting:r.waiting?.state,installing:r.installing?.state}))),caches.keys()])"));
    throw error;
  }
  assert.ok(await login.eval("caches.has('barcode-kitmongkol-fixture')"));
  assert.ok(await login.eval("caches.has('barcode-kitpaisan-history14-release-v1')"));
  await login.send('Network.enable');
  await login.send('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});
  const offlineLoad = await login.eval("performance.timeOrigin");
  await login.send('Page.reload');
  await login.until("performance.timeOrigin !== "+offlineLoad+" && document.body.classList.contains('pos-authenticated') && document.body.dataset.cloudStatus==='pending'");
  assert.equal(await login.eval("settings.storePhone"),'0899999999');
  assert.ok(await login.eval("localStorage.getItem('pos_barcode_kitpaisan_sync_v2_settings_dirty')!==null"));
  await login.send('Network.emulateNetworkConditions',{offline:false,latency:0,downloadThroughput:-1,uploadThroughput:-1});
  passed('Service Worker loads POS fully offline and preserves another shop cache');
  await login.eval("cart=[];renderCart();addToCart('p1')");
  assert.equal(await login.eval("cart.length"),1);
  passed('Offline profile save remains local and pending; POS can still sell');

  fixture.failProfile=true;
  await login.eval("window.__networkDown=false;window.posCloudSync.syncNow()");
  assert.equal(await login.eval("document.getElementById('syncStatusBadge').dataset.state"),'disconnected');
  assert.ok(await login.eval("localStorage.getItem('pos_barcode_kitpaisan_sync_v2_settings_dirty')!==null"));
  passed('Rejected database write never claims saved and retains queued profile');
  fixture.failProfile=false;
  await login.eval("window.posCloudSync.syncNow()");
  assert.equal(await login.eval("document.getElementById('syncStatusBadge').dataset.state"),'synced');
  assert.equal(fixture.settings[0].store_name,'ชื่อร้านใหม่');
  assert.equal(fixture.settings[0].store_phone,'0899999999');
  assert.equal(await login.eval("localStorage.getItem('pos_barcode_kitpaisan_sync_v2_settings_dirty')"),null);
  passed('Reconnect verifies all four fields before marking synced');

  fixture.ignoreProfile=true;
  await login.eval("document.getElementById('settingsForm').elements.storePhone.value='0800000001';document.getElementById('settingsForm').requestSubmit()");
  await login.until("document.body.dataset.cloudStatus==='disconnected'");
  assert.ok(await login.eval("localStorage.getItem('pos_barcode_kitpaisan_sync_v2_settings_dirty')!==null"));
  passed('A successful HTTP response without saved values is not reported as synced');
  fixture.ignoreProfile=false;
  fixture.profileDelay=250;
  const beforePosts=fixture.requests.filter(r=>r.method==='POST'&&r.path.endsWith('shop_settings')).length;
  await login.eval("window.profileSyncPromise=window.posCloudSync.syncNow(); true");
  for(let i=0;i<100&&fixture.requests.filter(r=>r.method==='POST'&&r.path.endsWith('shop_settings')).length===beforePosts;i++)await pause(10);
  await login.eval("document.getElementById('settingsForm').elements.storePhone.value='0899999999';document.getElementById('settingsForm').requestSubmit()");
  await login.eval("window.profileSyncPromise");
  assert.equal(await login.eval("settings.storePhone"),'0899999999');
  assert.ok(await login.eval("localStorage.getItem('pos_barcode_kitpaisan_sync_v2_settings_dirty')!==null"));
  fixture.profileDelay=0;
  await login.eval("window.posCloudSync.syncNow()");
  assert.equal(fixture.settings[0].store_phone,'0899999999');
  assert.equal(await login.eval("document.getElementById('syncStatusBadge').dataset.state"),'synced');
  passed('A newer profile edit during a request remains queued and is sent next');

  await login.eval("const f=document.getElementById('settingsForm');f.elements.storeAddress.value='UNSAVED DRAFT';f.dispatchEvent(new Event('input',{bubbles:true}));window.posCloudSync.syncNow()");
  assert.equal(await login.eval("document.getElementById('settingsForm').elements.storeAddress.value"),'UNSAVED DRAFT');
  assert.equal(fixture.settings[0].store_address,'ที่อยู่ใหม่');
  passed('Background sync preserves unsaved form drafts without uploading them');

  const second=await page({valid:true,seed:false});
  await second.until("document.body.classList.contains('pos-authenticated') && document.body.dataset.cloudStatus==='synced'");
  assert.equal(await second.eval("settings.storeName"),'ชื่อร้านใหม่');
  assert.equal(await second.eval("settings.storeAddress"),'ที่อยู่ใหม่');
  assert.equal(await second.eval("settings.storePhone"),'0899999999');
  assert.equal(await second.eval("settings.taxId"),'9999999999999');
  assert.equal(await second.eval("sales[0].items[0].price"),70.25);
  await second.eval("renderReports();document.querySelector('[data-sale-action=view]').click()");
  assert.ok(await second.eval("document.getElementById('receiptPaper').textContent.includes('ราคาพิเศษเฉพาะลูกค้า')"));
  assert.equal(await second.eval("document.querySelectorAll('#receiptPaper .invoice-page').length"),1);
  await second.eval("closeModal('receiptModal');document.querySelector('[data-sale-action=edit]').click()");
  assert.equal(await second.eval("document.getElementById('saleEditNumber').value"),fixture.sales[0].data.number);
  assert.ok(await second.eval("document.getElementById('saleEditModal').classList.contains('open')"));
  await second.eval("document.querySelector('#saleEditModal [data-close-sale-edit]').click()");
  passed('Independent machine pulls latest profile and prints historical bill overrides');

  await second.eval("closeModal('receiptModal');document.querySelector('.nav-item[data-view=products]').click();document.querySelector('[data-edit=p1]').click()");
  await second.until("document.getElementById('productForm').elements.unit.value==='หลอด'");
  await second.eval("const f=document.getElementById('productForm');f.elements.price.value='95';f.requestSubmit()");
  await second.until("products.find(p=>p.id==='p1')?.price===95");
  await pause(30);
  await second.eval("window.posCloudSync.syncNow()");
  assert.equal(fixture.products.find(p=>p.id==='kitpaisan:p1').price,95);
  assert.equal(fixture.products.length,1);
  assert.equal(fixture.products[0].unit,'หลอด');
  assert.equal(fixture.sales[0].data.items[0].price,70.25);
  await second.eval("cart=[];renderCart();addToCart('p1')");
  assert.equal(await second.eval("window.posBill.items()[0].price"),95);
  passed('Permanent product editor changes master price while historical receipts stay unchanged');

  await second.eval("document.querySelector('.nav-item[data-view=hidden-products]').click()");
  const hiddenLoad = await second.eval("performance.timeOrigin");
  await second.send('Page.reload',{ignoreCache:true});
  await second.until("performance.timeOrigin !== "+hiddenLoad+" && document.body.classList.contains('pos-authenticated') && document.getElementById('hidden-productsView')?.classList.contains('active-view')");
  passed('Hidden-products view also survives authenticated refresh');

  for(const p of [login,second]) {
    assert.equal(await p.eval("localStorage.getItem('pos_barcode_shop_kitmongkol_pos_settings_v1')"),'{"storeName":"OTHER SHOP"}');
    assert.equal(await p.eval("localStorage.getItem('pos_barcode_shop_kitmongkol_pos_products_v1')"),'[{"id":"other","price":999}]');
    assert.ok(await p.eval("sessionStorage.getItem('pos_barcode_shop_kitpaisan_pos_supabase_session_v1')!==null"));
  }
  passed('Kitmongkol product/profile keys remain untouched');

  await second.eval("const s=JSON.parse(sessionStorage.getItem('pos_supabase_session_v1'));s.expires_at=Date.now()/1000-1;sessionStorage.setItem('pos_supabase_session_v1',JSON.stringify(s));window.__networkDown=true;window.posAuthGuard.check()");
  assert.equal(await second.eval("document.querySelector('.app-shell')"),null);
  assert.equal(await second.eval("document.querySelector('#receiptModal')"),null);
  assert.equal(await second.eval("document.querySelector('#saleEditModal')"),null);
  passed('Expired session with failed refresh detaches POS and receipt modal');

  fixture.failRefresh=true;
  const expired=await page({expired:true});
  await expired.until("document.getElementById('authMessage')?.textContent.includes('เข้าสู่ระบบ')");
  assert.equal(await expired.eval("document.querySelector('.app-shell')"),null);
  passed('Expired session at startup never inserts POS');
  fixture.failRefresh=false;
  const refreshed=await page({expired:true});
  await refreshed.until("document.body.classList.contains('pos-authenticated') && document.body.dataset.cloudStatus==='synced'");
  assert.equal(await refreshed.eval('window.__loginVisibleFrames'),0);
  passed('Expired access token with valid refresh token safely restores POS without a Login flash');

  const history=await page({valid:true,seed:false});
  await history.until("document.body.classList.contains('pos-authenticated')&&document.body.dataset.cloudStatus==='synced'");
  await history.send('Emulation.setDeviceMetricsOverride',{width:1440,height:1000,deviceScaleFactor:1,mobile:false});
  const expectation=await history.eval("(()=>{window.__networkDown=true;const now=new Date();const day=window.posTime.dayKey(now);const start=window.posHistory.range(now).start;const at=k=>new Date(k.slice(0,4)+'-'+k.slice(4,6)+'-'+k.slice(6,8)+'T00:00:00+07:00');const today=at(day);sales=Array.from({length:45},(_,i)=>({number:'HISTORY-'+i,date:new Date(today.getTime()-(i%14)*86400000+3600000).toISOString(),items:[{id:'p1',name:'Old receipt '+i,price:10,qty:2}],total:20,payment:'โอนเงิน'}));sales.push({number:'BOUNDARY-OLD-NUMBER',date:at(start).toISOString(),items:[],total:5,payment:'เงินสด'},{number:'EXCLUDED-OLD',date:new Date(at(start).getTime()-1).toISOString(),items:[],total:999},{number:'EXCLUDED-FUTURE',date:new Date(today.getTime()+86400000).toISOString(),items:[],total:999},{number:'INVALID',date:'invalid',items:[],total:999});window.historyBefore=JSON.stringify(sales);window.historyStorage=localStorage.getItem('pos_sales_v1');window.historyStock=JSON.stringify(products);document.querySelector('.nav-item[data-view=reports]').click();return {todayCount:sales.filter(s=>window.posTime.dayKey(s.date)===day).length};})()");
  assert.equal(await history.eval("document.querySelectorAll('#salesTable tr').length"),46);
  assert.equal(await history.eval("document.getElementById('reportOrders').textContent"),expectation.todayCount+' ออเดอร์');
  assert.ok(await history.eval("document.getElementById('historyRangeLabel').textContent.includes('รวมวันนี้')"));
  assert.ok(await history.eval("[...document.querySelectorAll('#salesTable tr')].every(row=>[...row.querySelectorAll('[data-sale-number]')].every(b=>b.dataset.saleNumber===row.cells[0].textContent))"));
  assert.ok(await history.eval("(()=>{const box=document.querySelector('.report-history-scroll');box.scrollTop=box.scrollHeight;return box.scrollHeight>box.clientHeight&&box.scrollTop>0;})()"));
  const lastNumber=await history.eval("document.querySelector('#salesTable tr:last-child td').textContent");
  await history.eval("document.querySelector('#salesTable tr:last-child [data-sale-action=view]').click()");
  assert.ok(await history.eval("document.getElementById('receiptPaper').textContent.includes("+JSON.stringify(lastNumber)+")"));
  await history.eval("closeModal('receiptModal');document.querySelector('#salesTable tr:last-child [data-sale-action=edit]').click()");
  assert.equal(await history.eval("document.getElementById('saleEditNumber').value"),lastNumber);
  assert.equal(await history.eval("JSON.stringify(sales)===window.historyBefore && localStorage.getItem('pos_sales_v1')===window.historyStorage && JSON.stringify(products)===window.historyStock"),true);
  passed('14-day history shows all 46 matching rows, scrolls, maps old receipt actions correctly, keeps today totals and never changes stored sales/stock');


  const allErrors=pages.flatMap(p=>p.errors);
  assert.deepEqual(allErrors,[]);
  assert.ok(fixture.requests.every(r=>!r.path.includes('kitmongkol')));
  passed('No uncaught browser exceptions or cross-shop API calls');
  console.log(JSON.stringify({passed:results.length,tests:results},null,2));
})().catch(error=>{console.error(error.stack);process.exitCode=1;}).finally(async()=>{
  for(const p of pages)p.close();
  if(browser){try{await browser.send('Browser.close');}catch(_){}browser.close();}
  chrome?.kill();
  server.closeAllConnections();server.close();
});

