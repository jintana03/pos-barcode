(function () {
  const cloud = window.posSupabase;
  if (!cloud) return;
  const scope = 'pos_barcode_kitmongkol_sync_v2_';
  const PRODUCTS_KEY = 'pos_products_v1';
  const SHOP_ID = 'kitmongkol';
  const fields = ['name','sku','category','price','stock','unit','icon','hidden'];
  const read = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key) || 'null') ?? fallback; } catch (_) { return fallback; } };
  const write = (key, value) => localStorage.setItem(key, JSON.stringify(value));
  let pending = read(scope + 'pending', {});
  let baseline = read(scope + 'baseline', {});
  let busy = false, applying = false, timer, active = false;
  const idFor = id => SHOP_ID + ':' + id;
  const idFrom = id => String(id).slice(SHOP_ID.length + 1);
  const normal = p => Object.fromEntries(fields.map(k => [k, k === 'hidden' ? Boolean(p.hidden ?? p.is_hidden) : ['price','stock'].includes(k) ? Number(p[k] || 0) : (p[k] || (k === 'unit' ? 'ชิ้น' : k === 'icon' ? '📦' : ''))]));
  const PROFILE_FIELDS = {storeName:'store_name',storeAddress:'store_address',storePhone:'store_phone',taxId:'tax_id'};
  const profile = value => Object.fromEntries(Object.keys(PROFILE_FIELDS).map(k => [k,String(value?.[k] ?? '')]));
  function pendingCount() { return Object.keys(pending).length + Object.keys(read(scope+'sales_dirty',{})).length + (read(scope+'settings_dirty',null) ? 1 : 0); }
  function profileMessage(text, state) {
    const el = document.getElementById('profileSaveStatus');
    if (el) { el.textContent = text; el.dataset.state = state; }
  }
  function status(text, state) {
    const badge = document.getElementById('syncStatusBadge');
    state = state || (pendingCount() ? 'pending' : 'disconnected');
    const labels = {syncing:'กำลังซิงก์',synced:'ซิงก์แล้ว',pending:'รอส่ง',disconnected:'เชื่อมต่อไม่ได้'};
    document.body.dataset.cloudStatus = state;
    if (badge) {
      badge.textContent = labels[state]; badge.dataset.state = state;
      badge.title = text; badge.setAttribute('aria-label', labels[state] + ': ' + text);
    }
    const detail = document.getElementById('syncStatusDetail');
    if (detail) detail.textContent = text;
    const conflicts = Object.values(pending).some(e => e.conflict);
    const button = document.getElementById('syncConflictBtn');
    if (button) { button.hidden = !conflicts; button.onclick = resolvePending; }
    window.dispatchEvent(new CustomEvent('pos:sync-status',{detail:{state,message:text,pending:pendingCount()}}));
  }
  function queueProfile(before, after) {
    const previous = read(scope+'settings_dirty', null);
    const fields = new Set(previous?.fields || (previous ? Object.keys(PROFILE_FIELDS) : []));
    for (const key of Object.keys(PROFILE_FIELDS)) if (before[key] !== after[key]) fields.add(key);
    // Saving identical values still confirms an existing pending save.
    if (fields.size) write(scope+'settings_dirty',{values:after,fields:[...fields],token:Date.now()+Math.random()});
    profileMessage(fields.size ? 'บันทึกในเครื่องแล้ว รอส่งฐานข้อมูล' : 'บันทึกในเครื่องแล้ว กำลังตรวจสอบฐานข้อมูล', fields.size ? 'pending' : 'syncing');
    status('ข้อมูลร้านบันทึกในเครื่องแล้ว รอการยืนยันจากฐานข้อมูล','pending');
    schedule();
  }
  async function syncProfile() {
    const rows = await cloud.query('/rest/v1/shop_settings?select=*&shop_key=eq.kitmongkol',{cache:'no-store'});
    if (!cloud.hasSession()) throw Error('กรุณาเข้าสู่ระบบใหม่');
    if (!Array.isArray(rows)) throw Error('ฐานข้อมูลส่งข้อมูลร้านไม่สมบูรณ์');
    const row = rows[0];
    const remote = profile(row ? Object.fromEntries(Object.entries(PROFILE_FIELDS).map(([key,column])=>[key,row[column]])) : {});
    let dirty = read(scope+'settings_dirty', null);
    if (dirty && !dirty.values) dirty = {values:profile(dirty),fields:Object.keys(PROFILE_FIELDS),token:JSON.stringify(dirty)};
    // Re-read after GET: an operator may have saved the form during the request.
    const current = profile(read('pos_settings_v1',{}));
    const merged = {...remote};
    const repair = [];
    for (const key of Object.keys(PROFILE_FIELDS)) {
      if (!remote[key].trim() && current[key].trim()) { merged[key] = current[key]; repair.push(key); }
    }
    if (dirty) for (const key of dirty.fields) if (key in PROFILE_FIELDS) merged[key] = dirty.values[key];
    const send = dirty || repair.length > 0 || !row && Object.values(current).some(Boolean);
    if (send) {
      // Persist recovery before making a request, so closing the tab cannot lose it.
      if (!dirty) {
        dirty = {values:merged,fields:repair.length ? repair : Object.keys(PROFILE_FIELDS),token:Date.now()+Math.random()};
        write(scope+'settings_dirty',dirty);
      }
      const sentSnapshot = JSON.stringify(read(scope+'settings_dirty',null));
      const payload = {id:row?.id || 'shop-kitmongkol',owner_id:cloud.userId(),shop_key:SHOP_ID,
        ...Object.fromEntries(Object.entries(PROFILE_FIELDS).map(([key,column])=>[column,merged[key]])),updated_at:new Date().toISOString()};
      await cloud.query('/rest/v1/shop_settings?on_conflict=shop_key',{
        method:'POST',headers:{Prefer:'resolution=merge-duplicates,return=representation'},body:JSON.stringify([payload])
      });
      const verified = await cloud.query('/rest/v1/shop_settings?select=*&shop_key=eq.kitmongkol',{cache:'no-store'});
      if (!cloud.hasSession()) throw Error('กรุณาเข้าสู่ระบบใหม่');
      if (!Array.isArray(verified) || !verified[0] || Object.entries(PROFILE_FIELDS).some(([key,column])=>String(verified[0][column]??'')!==merged[key]))
        throw Error('ยังยืนยันข้อมูลร้านที่บันทึกไม่ได้ ระบบจะส่งซ้ำ');
      write(scope+'profile_baseline',merged);
      if (JSON.stringify(read(scope+'settings_dirty',null)) === sentSnapshot) localStorage.removeItem(scope+'settings_dirty');
    } else write(scope+'profile_baseline',remote);
    const newer = read(scope+'settings_dirty',null);
    settings = {...merged, ...(newer?.values || newer || {})};
    // Only publish schema fields, never queue metadata, into application settings.
    settings = profile(settings);
    applying=true;
    try { write('pos_settings_v1',settings); } finally { applying=false; }
    if (document.getElementById('settingsForm')) renderSettings();
    profileMessage(newer ? 'บันทึกในเครื่องแล้ว รอส่งฐานข้อมูล' : 'บันทึกข้อมูลร้านสำเร็จ และตรวจสอบกับฐานข้อมูลแล้ว',newer?'pending':'synced');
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
    if (!document.querySelector('.app-shell')) return;
    for (const fn of ['renderSettings','renderCategories','renderProducts','renderManageProducts','renderHiddenProducts','renderReports','renderCart']) {
      if (fn === 'renderCart' && document.activeElement?.matches('.bill-name, .bill-price')) continue;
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
        const saved=await cloud.query('/rest/v1/rpc/save_kitmongkol_product',{
          method:'POST',headers:{'x-pos-write-mode':'kitmongkol-v2'},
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
    const rows=await all('/rest/v1/products?select=*&shop_key=eq.kitmongkol&order=id.asc');
    if(!cloud.hasSession()) throw Error('กรุณาเข้าสู่ระบบใหม่');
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
    if(!cloud.hasSession()) { status('ข้อมูลในเครื่องยังอยู่ กรุณาเข้าสู่ระบบเพื่อซิงก์',pendingCount()?'pending':'disconnected'); return; }
    if(navigator.onLine === false) { status('ไม่มีอินเทอร์เน็ต ข้อมูลรอส่งยังเก็บในเครื่อง',pendingCount()?'pending':'disconnected'); return; }
    busy=true;
    status('กำลังเชื่อมต่อและซิงก์ฐานข้อมูล','syncing');
    try {
      if(cloud.restoreSession && !await cloud.restoreSession()) throw Error('กรุณาเข้าสู่ระบบใหม่เพื่อส่งข้อมูลที่รอบันทึก');
      await syncProfile();
      await pushPending();
      await pull();
      // Sales and receipt settings continue to use the existing database format.
      await syncReceipts();
      const n=pendingCount();
      status(n ? 'มี '+n+' รายการรอส่งหรือตรวจสอบ ข้อมูลในเครื่องยังเก็บอยู่' : 'ข้อมูลในเครื่องและ Supabase ซิงก์แล้ว',n?'pending':'synced');
    } catch(error) {
      status('เชื่อมต่อไม่ได้ ข้อมูลในเครื่องยังอยู่ — '+error.message,'disconnected');
      if(read(scope+'settings_dirty',null)) profileMessage('บันทึกในเครื่องแล้ว รอส่งฐานข้อมูล — '+error.message,'pending');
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
    const remote=await all('/rest/v1/sales?select=*&shop_key=eq.kitmongkol&order=number.asc');
    const storedSales=read('pos_sales_v1',[]);
    const byNumber=new Map(remote.map(row=>[idFrom(row.number),row]));
    const dirty=read(scope+'sales_dirty',{});
    const missing=storedSales.filter(s=>!byNumber.has(s.number)||dirty[s.number]);
    await upsert('sales',missing.map(s=>({number:idFor(s.number),owner_id:cloud.userId(),shop_key:SHOP_ID,
      sale_date:s.date,subtotal:Number(s.subtotal??s.total??0),discount:Number(s.discount||0),discount_percent:Number(s.discountPercent||0),
      total:Number(s.total||0),payment:s.payment||'เงินสด',data:s,updated_at:new Date().toISOString()})),'number');
    const merged=new Map(remote.map(row=>[idFrom(row.number),{...row.data,number:idFrom(row.number)}]));
    const latestDirty=read(scope+'sales_dirty',{});
    for(const sale of read('pos_sales_v1',[])) if(!merged.has(sale.number)||latestDirty[sale.number]) merged.set(sale.number,sale);
    if(!cloud.hasSession()) throw Error('กรุณาเข้าสู่ระบบใหม่');
    sales=[...merged.values()].sort((a,b)=>new Date(b.date)-new Date(a.date));
    applying=true;
    try { localStorage.setItem('pos_sales_v1',JSON.stringify(sales)); } finally { applying=false; }
    // Clear only the unchanged receipts sent in this cycle.
    const remaining=read(scope+'sales_dirty',{});
    for(const s of missing) if(remaining[s.number]===JSON.stringify(s)) delete remaining[s.number];
    write(scope+'sales_dirty',remaining);
    render();
  }
  const productSet=Storage.prototype.setItem;
  Storage.prototype.setItem=function(key,value){
    const before = this===localStorage && !applying && key==='pos_settings_v1' ? profile(read(key,{})) : null;
    productSet.call(this,key,value);
    if(this!==localStorage||applying) return;
    if(key==='pos_sales_v1') {
      const dirty=read(scope+'sales_dirty',{});
      for(const s of read(key,[])) dirty[s.number]=JSON.stringify(s);
      write(scope+'sales_dirty',dirty); status('ประวัติการขายบันทึกในเครื่องแล้ว รอส่งฐานข้อมูล','pending'); schedule();
    }
    if(key==='pos_settings_v1') queueProfile(before,profile(read(key,{})));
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
      window.addEventListener('offline',()=>status('ไม่มีอินเทอร์เน็ต ขายต่อได้และเก็บข้อมูลรอส่งในเครื่อง',pendingCount()?'pending':'disconnected'));
      window.addEventListener('storage',e=>{if(e.key?.startsWith('pos_barcode_shop_kitmongkol_')||e.key?.startsWith(scope))syncNow();});
      window.addEventListener('focus',syncNow);
      document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')syncNow();});
    }
    return syncNow();
  }};
  status('กำลังตรวจสอบข้อมูลในเครื่องและ Supabase',pendingCount()?'pending':'syncing');
  // Authentication may finish before this external script is downloaded.
  // Always start after registering the API, even if an earlier call was missed.
  window.posCloudSync.ready = window.posCloudSync.start();
})();


