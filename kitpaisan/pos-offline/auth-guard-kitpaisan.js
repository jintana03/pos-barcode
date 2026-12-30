/* Authenticate before inserting any POS markup into the live document. */
(function () {
  const cloud = window.posSupabase, gate = document.getElementById('authGate');
  const template = document.getElementById('posTemplate'), form = document.getElementById('authForm');
  const message = document.getElementById('authMessage'), submit = document.getElementById('authSubmit');
  const viewKey = 'pos_current_view_v1';
  let nodes = [], loaded = false, loading, checking, loggingOut = false, fatal = false;
  const scripts = [
    'category-sync.js', 'bill-kitpaisan.js', 'history-kitpaisan.js', 'app-kitpaisan.js', 'sku-support.js?v=44',
    'discount-kitpaisan.js', 'product-search-support.js?v=44', 'unit-support.js?v=45',
    'unit-display-support.js?v=44', 'receipt-kitpaisan.js', 'receipt-history-support.js?v=1', 'hidden-products-support.js?v=2',
    'layout-kitpaisan.js', '../barcode-stock-policy-support.js?v=3', '../barcode-scanner-support.js?v=1',
    'cloud-kitpaisan.js'
  ];
  const loadingView = document.getElementById('authLoading');
  function lock(text = '', checkingSession = false) {
    document.body.classList.remove('pos-authenticated');
    window.barcodeScanner?.stopCamera();
    for (const node of document.querySelectorAll('body > .modal-backdrop')) if (!nodes.includes(node)) nodes.push(node);
    for (const node of nodes) if (node.parentNode === document.body) template.content.appendChild(node);
    gate.hidden = checkingSession; gate.setAttribute('aria-hidden', String(checkingSession));
    loadingView.hidden = !checkingSession;
    if (text) message.textContent = text;
  }
  function loadScript(name) {
    return new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = new URL('./pos-offline/' + name, location.href).href;
      script.onload = resolve;
      script.onerror = () => reject(Error('โหลดส่วนประกอบไม่สำเร็จ กรุณาเชื่อมต่ออินเทอร์เน็ตแล้วรีเฟรช'));
      document.head.appendChild(script);
    });
  }
  async function mount() {
    if (fatal) throw Error('กรุณารีเฟรชเพื่อโหลดระบบอีกครั้ง');
    if (!nodes.length) nodes = [...template.content.childNodes];
    for (const node of nodes) document.body.insertBefore(node, template);
    if (!loaded) {
      if (!loading) loading = (async () => { for (const name of scripts) await loadScript(name); loaded = true; })();
      try { await loading; } catch (error) { fatal = true; throw error; }
      document.getElementById('salesTable').addEventListener('click', event => {
        const button = event.target.closest('[data-reprint-index]');
        const sale = button && sales[Number(button.dataset.reprintIndex)];
        if (sale) { renderReceipt(sale); openModal('receiptModal'); }
      });
      document.getElementById('settingsForm').addEventListener('input', e => { e.currentTarget.dataset.dirty = 'true'; });
      document.getElementById('adminForm')?.addEventListener('submit', e => {
        e.preventDefault(); document.getElementById('adminMessage').textContent = 'เพิ่มผู้ใช้งานผ่าน Supabase Dashboard';
      });
    }
    if (!cloud.hasSession() || loggingOut) { lock('กรุณาเข้าสู่ระบบใหม่'); return; }
    const view = sessionStorage.getItem(viewKey) || 'sales';
    document.querySelector('.nav-item[data-view="' + (['sales','products','reports','settings','hidden-products'].includes(view) ? view : 'sales') + '"]')?.click();
    document.body.classList.add('pos-authenticated');
    gate.hidden = true; gate.setAttribute('aria-hidden', 'true'); loadingView.hidden = true; message.textContent = '';
    window.posCloudSync?.start();
  }
  async function check() {
    if (loggingOut) return false;
    if (checking) return checking;
    if (!cloud.hasSession()) lock(cloud.hasSavedSession() ? 'กำลังตรวจสอบเซสชัน' : '', cloud.hasSavedSession());
    checking = (async () => {
      try {
        const valid = await cloud.restoreSession();
        if (!valid || !cloud.hasSession()) { lock('กรุณาเข้าสู่ระบบเพื่อใช้งาน'); return false; }
        if (!document.body.classList.contains('pos-authenticated')) await mount();
        return true;
      } catch (error) { lock(error.message); return false; }
      finally { checking = null; }
    })();
    return checking;
  }
  window.posLogout = async function () {
    loggingOut = true;
    lock('ออกจากระบบแล้ว');
    try { await cloud.signOut(); } finally { loggingOut = false; }
  };
  form.addEventListener('submit', async e => {
    e.preventDefault(); submit.disabled = true; message.textContent = 'กำลังเข้าสู่ระบบ';
    try {
      await cloud.signIn(document.getElementById('authUsername').value, document.getElementById('authPassword').value);
      if (!cloud.hasSession()) throw Error('ไม่สามารถยืนยันเซสชัน กรุณาเข้าสู่ระบบอีกครั้ง');
      await mount(); document.getElementById('authPassword').value = '';
    } catch (error) {
      lock([400, 401].includes(error.status) ? 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง' : error.message);
    } finally { submit.disabled = false; }
  });
  document.addEventListener('click', e => {
    if (document.body.classList.contains('pos-authenticated') && !cloud.hasSession()) {
      e.preventDefault(); e.stopImmediatePropagation(); lock('เซสชันหมดอายุ กำลังตรวจสอบ', true); check(); return;
    }
    const nav = e.target.closest?.('.nav-item[data-view]');
    if (nav) sessionStorage.setItem(viewKey, nav.dataset.view);
  }, true);
  document.addEventListener('submit', e => {
    if (e.target !== form && !cloud.hasSession()) { e.preventDefault(); e.stopImmediatePropagation(); lock('เซสชันหมดอายุ'); check(); }
  }, true);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check(); });
  window.addEventListener('focus', check);
  setInterval(() => {
    if (!cloud.hasSession() && document.body.classList.contains('pos-authenticated')) { lock('เซสชันหมดอายุ กำลังตรวจสอบ', true); check(); }
  }, 1000);
  window.posAuthGuard = { check, lock, isAuthenticated: () => document.body.classList.contains('pos-authenticated') && cloud.hasSession() };
  lock('', cloud.hasSavedSession()); check();
})();

