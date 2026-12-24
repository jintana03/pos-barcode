(function () {
  const cloud = window.posSupabase;
  if (!cloud) return;
  const scope = 'pos_barcode_kitpaisan_sync_v2_';
  const PRODUCTS_KEY = 'pos_products_v1';
  const SHOP_ID = 'kitpaisan';
  const fields = ['name','sku','category','price','stock','unit','icon','hidden'];
  const read = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key) || 'null') ?? fallback; } catch (_) { return fallback; } };
  const write = (key, value) => localStorage.setItem(key, JSON.stringify(value));
  let pending = read(scope + 'pending', {});
  let baseline = read(scope + 'baseline', {});
  let busy = false, applying = false, timer, active = false;
  const idFor = id => SHOP_ID + ':' + id;
  const idFrom = id => String(id).slice(SHOP_ID.length + 1);
  const normal = p => Object.fromEntries(fields.map(k => [k, k === 'hidden' ? Boolean(p.hidden ?? p.is_hidden) : ['price','stock'].includes(k) ? Number(p[k] || 0) : (p[k] || (k === 'unit' ? 'ชิ้น' : k === 'icon' ? '📦' : ''))]));
  let message = 'กำลังตรวจสอบการเชื่อมต่อฐานข้อมูล';
  let panel;
  function status(text) {
    message = text;
    if (!panel) {
      panel = document.createElement('div');
      panel.style.cssText = 'position:fixed;bottom:8px;right:8px;z-index:10000;background:white;border:1px solid #8898bd;border-radius:8px;padding:8px 12px;max-width:440px;font-size:12px;box-shadow:0 2px 8px #0002';
      document.body.appendChild(panel);
    }
    panel.replaceChildren(document.createTextNode(text));
    const conflicts = Object.values(pending).filter(e => e.conflict);
    if (conflicts.length) {
      const resolve = document.createElement('button');
      resolve.textContent = 'ตรวจรายการที่รอแก้ไข';
      resolve.type = 'button';
      resolve.onclick = resolvePending;
      panel.appendChild(resolve);
    }
  }
  function persist() { write(scope + 'pending', pending); }
  function schedule() { clearTimeout(timer); timer = setTimeout(syncNow, 700); }
  function capture(before, after) {
    const old = new Map(before.map(p => [String(p.id),p]));
    const next = new Map(after.map(p => [String(p.id),p]));
    for (const id of new Set([...old.keys(), ...next.keys()])) {
      const a = old.get(id), b = next.get(id);
      if (a && b && JSON.stringify(normal(a)) === JSON.stringify(normal(b))) continue;
      const patch = b ? Object.fromEntries(Object.entries(normal(b)).filter(([k,v]) => !a || normal(a)[k] !== v)) : { deleted_at: new Date().toISOString() };
      const existing = pending[id];
      pending[id] = { expected: existing ? existing.expected : a ? (baseline[id]?.sync_revision ?? null) : -1, patch: { ...existing?.patch, ...patch }, value: b || a, token: Date.now() + Math.random(), conflict: existing?.conflict || false };
    }
    persist();
    status('บันทึกในเครื่องแล้ว มี ' + Object.keys(pending).length + ' รายการรอยืนยันจากฐานข้อมูล');
    schedule();
  }
  const nativeSet = Storage.prototype.setItem;
  Storage.prototype.setItem = function (key, value) {
    const before = this === localStorage && key === PRODUCTS_KEY && !applying ? read(PRODUCTS_KEY, []) : null;
    nativeSet.call(this,key,value);
    if (before) {
      let after;
      try { after = JSON.parse(value); } catch (_) { return; }
      if (Array.isArray(after)) capture(before,after);
    }
  };
  function render() {
    for (const fn of ['renderSettings','renderCategories','renderProducts','renderManageProducts','renderReports','renderCart']) {
      if (typeof window[fn] === 'function') window[fn]();
    }
  }
  async function all(path) {
    const rows=[];
    for(let offset=0;;offset+=1000) {
      const page=await cloud.query(path + '&limit=1000&offset=' + offset, {cache:'no-store'});
      if(!Array.isArray(page)) throw Error('ฐานข้อมูลส่งรายการสินค้าไม่สมบูรณ์');
      rows.push(...page);
      if(page.length<1000) return rows;
    }
  }
  async function pushPending() {
    for(const [id,entry] of Object.entries(pending)) {
      if(entry.conflict) continue;
      try {
        const saved=await cloud.query('/rest/v1/rpc/save_kitpaisan_product',{
          method:'POST',headers:{'x-pos-write-mode':'kitpaisan-v2'},
          body:JSON.stringify({p_product:{id:idFor(id),...entry.patch},p_expected_revision:entry.expected})
        });
        baseline[id]=saved;
        if(pending[id]?.token===entry.token) delete pending[id];
        else if(pending[id]) pending[id].expected=saved.sync_revision;
        write(scope+'baseline',baseline); persist();
      } catch(error) {
        if(String(error.message).includes('POS_CONFLICT')) { if(pending[id]) pending[id].conflict=true; persist(); }
        else throw error;
      }
    }
  }
  async function pull() {
    const rows=await all('/rest/v1/products?select=*&shop_key=eq.kitpaisan&order=id.asc');
    const remote=new Map(rows.map(row=>[idFrom(row.id),row]));
    const output=rows.filter(row=>!row.deleted_at).map(row=>({id:idFrom(row.id),...normal(row),hidden:Boolean(row.is_hidden)}));
    const merged=new Map(output.map(p=>[String(p.id),p]));
    for(const [id,entry] of Object.entries(pending)) {
      if(entry.patch.deleted_at) merged.delete(id);
      else merged.set(id,{...(merged.get(id)||{}),...entry.value,...entry.patch,id});
    }
    baseline=Object.fromEntries(remote);
    write(scope+'baseline',baseline);
    products=[...merged.values()];
    applying=true;
    try { localStorage.setItem(PRODUCTS_KEY,JSON.stringify(products)); } finally { applying=false; }
    render();
  }
  async function syncNow() {
    if(busy) return;
    if(!cloud.hasSession()) { status('ข้อมูลที่แก้ไขเก็บในเครื่อง กรุณาเข้าสู่ระบบเพื่อส่งฐานข้อมูล'); return; }
    busy=true;
    status('กำลังเชื่อมต่อและซิงก์ฐานข้อมูล');
    try {
      if(cloud.restoreSession && !await cloud.restoreSession()) throw Error('กรุณาเข้าสู่ระบบใหม่เพื่อส่งข้อมูลที่รอบันทึก');
      await pushPending();
      await pull();
      // Sales and receipt settings continue to use the existing database format.
      await syncReceipts();
      const n=Object.keys(pending).length;
      status(n ? 'มี '+n+' รายการรอตรวจสอบ ข้อมูลในเครื่องยังเก็บอยู่' : 'บันทึกและตรวจสอบข้อมูลกับฐานข้อมูลแล้ว');
      document.body.dataset.cloudStatus=n?'pending':'connected';
    } catch(error) {
      status('ยังยืนยันการบันทึกลงฐานข้อมูลไม่ได้ ข้อมูลเก็บในเครื่องแล้ว — '+error.message);
      document.body.dataset.cloudStatus='offline';
    } finally {
      busy=false;
      if(Object.values(pending).some(e=>!e.conflict)) { clearTimeout(timer); timer=setTimeout(syncNow,30000); }
    }
  }
  async function resolvePending() {
    for(const [id,entry] of Object.entries(pending)) {
      if(!entry.conflict) continue;
      const remote=baseline[id];
      const text='สินค้า '+(entry.value?.name||id)+'\nข้อมูลในฐานข้อมูล '+JSON.stringify(remote ? normal(remote) : null)+'\nข้อมูลที่คุณแก้ไข '+JSON.stringify(entry.patch)+'\nตกลงเพื่อใช้ข้อมูลที่คุณแก้ไข ยกเลิกเพื่อคงไว้ตรวจสอบภายหลัง';
      if(confirm(text)) {
        entry.expected=remote?.sync_revision ?? -1; entry.conflict=false; entry.token=Date.now()+Math.random();
      }
    }
    persist(); syncNow();
  }
  async function upsert(table,rows,conflict) {
    for(let i=0;i<rows.length;i+=100) await cloud.query('/rest/v1/'+table+'?on_conflict='+conflict,{
      method:'POST',headers:{Prefer:'resolution=merge-duplicates,return=minimal'},body:JSON.stringify(rows.slice(i,i+100))
    });
  }
  async function syncReceipts() {
    const storedSales=read('pos_sales_v1',[]);
    const remote=await all('/rest/v1/sales?select=*&shop_key=eq.kitpaisan&order=number.asc');
    const byNumber=new Map(remote.map(row=>[idFrom(row.number),row]));
    const dirty=read(scope+'sales_dirty',{});
    const missing=storedSales.filter(s=>!byNumber.has(s.number)||dirty[s.number]);
    await upsert('sales',missing.map(s=>({number:idFor(s.number),owner_id:cloud.userId(),shop_key:SHOP_ID,
      sale_date:s.date,subtotal:Number(s.subtotal??s.total??0),discount:Number(s.discount||0),discount_percent:Number(s.discountPercent||0),
      total:Number(s.total||0),payment:s.payment||'เงินสด',data:s,updated_at:new Date().toISOString()})),'number');
    const merged=new Map(remote.map(row=>[idFrom(row.number),{...row.data,number:idFrom(row.number)}]));
    for(const sale of storedSales) if(!merged.has(sale.number)||dirty[sale.number]) merged.set(sale.number,sale);
    sales=[...merged.values()].sort((a,b)=>new Date(b.date)-new Date(a.date));
    applying=true;
    try { localStorage.setItem('pos_sales_v1',JSON.stringify(sales)); } finally { applying=false; }
    // Clear only the unchanged receipts sent in this cycle.
    const remaining=read(scope+'sales_dirty',{});
    for(const s of missing) if(remaining[s.number]===JSON.stringify(s)) delete remaining[s.number];
    write(scope+'sales_dirty',remaining);
    const settingsDirty=read(scope+'settings_dirty',null);
    if(settingsDirty) {
      await upsert('shop_settings',[{id:'shop-kitpaisan',owner_id:cloud.userId(),shop_key:SHOP_ID,store_name:settingsDirty.storeName||'กิจไพศาลการไฟฟ้า (แก่งเสี้ยน)',store_address:settingsDirty.storeAddress||'',store_phone:settingsDirty.storePhone||'',tax_id:settingsDirty.taxId||'',updated_at:new Date().toISOString()}],'shop_key');
      if(JSON.stringify(read(scope+'settings_dirty',null))===JSON.stringify(settingsDirty)) localStorage.removeItem(scope+'settings_dirty');
    }
    const remoteSettings=await cloud.query('/rest/v1/shop_settings?select=*&shop_key=eq.kitpaisan',{cache:'no-store'});
    if(remoteSettings?.length && !read(scope+'settings_dirty',null)) {
      const s=remoteSettings[0]; settings={storeName:s.store_name,storeAddress:s.store_address,storePhone:s.store_phone,taxId:s.tax_id};
      applying=true;try{localStorage.setItem('pos_settings_v1',JSON.stringify(settings));}finally{applying=false;}
    }
    render();
  }
  const productSet=Storage.prototype.setItem;
  Storage.prototype.setItem=function(key,value){
    productSet.call(this,key,value);
    if(this!==localStorage||applying) return;
    if(key==='pos_sales_v1') {
      const dirty=read(scope+'sales_dirty',{});
      for(const s of read(key,[])) dirty[s.number]=JSON.stringify(s);
      write(scope+'sales_dirty',dirty); schedule();
    }
    if(key==='pos_settings_v1') {write(scope+'settings_dirty',read(key,{}));schedule();}
  };
  // Recover unsent edits by comparing the old acknowledged snapshot, never the Excel file.
  if(!read(scope+'legacy_checked',false)) {
    const acknowledged=read('pos_sync_products_snapshot_v1',{});
    for(const p of read(PRODUCTS_KEY,[])) {
      const signature=acknowledged[String(p.id)];
      if(!signature || pending[p.id]) continue;
      try{
        const old=JSON.parse(signature),patch={};
        for(const [key,value] of Object.entries(normal(p))) if(value!==normal(old)[key]) patch[key]=value;
        if(Object.keys(patch).length) pending[p.id]={expected:null,patch,value:p,token:Date.now()+Math.random(),conflict:true};
      }catch(_){}
    }
    persist();write(scope+'legacy_checked',true);
  }
  window.posCloudSync={syncNow,start:async function(){
    if(!active){
      active=true;setInterval(syncNow,30000);
      window.addEventListener('online',syncNow);
      window.addEventListener('focus',syncNow);
      document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')syncNow();});
    }
    return syncNow();
  }};
  status(message);
  // Authentication may finish before this external script is downloaded.
  // Always start after registering the API, even if an earlier call was missed.
  window.posCloudSync.ready = window.posCloudSync.start();
})();

