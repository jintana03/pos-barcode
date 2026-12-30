(function () {
  const SUPABASE_URL = 'https://yqsxmrivniegazutpajx.supabase.co';
  const SUPABASE_KEY = 'sb_publishable_c5RLKsPwZtxAl2inaMvdSA_qqU9GdET';
  const SESSION_KEY = 'pos_supabase_session_v1';

  function readSession() {
    try {
      const saved = JSON.parse(sessionStorage.getItem(SESSION_KEY) || 'null');
      if (saved?.access_token) return saved;
    } catch (_) {}
    return null;
  }

  function saveSession(session) {
    if (session?.access_token) {
      const saved = { ...session };
      if (!saved.expires_at && saved.expires_in) {
        saved.expires_at = Math.floor(Date.now() / 1000) + Number(saved.expires_in);
      }
      const serialized = JSON.stringify(saved);
      try { sessionStorage.setItem(SESSION_KEY, serialized); } catch (_) {}
    } else {
      try { localStorage.removeItem(SESSION_KEY); } catch (_) {}
      try { sessionStorage.removeItem(SESSION_KEY); } catch (_) {}
    }
  }

  let restoreInFlight;
  function restoreSession() {
    if (!restoreInFlight) {
      restoreInFlight = performRestoreSession().finally(() => { restoreInFlight = null; });
    }
    return restoreInFlight;
  }

  async function performRestoreSession() {
    const session = readSession();
    if (!session?.access_token) return false;
    const expiresAt = Number(session.expires_at || 0);
    if (expiresAt && Math.floor(Date.now() / 1000) < expiresAt - 60) return true;
    if (!session.refresh_token) return false;
    try {
      const data = await request('/auth/v1/token?grant_type=refresh_token', {
        method: 'POST', body: JSON.stringify({ refresh_token: session.refresh_token })
      });
      if (readSession()?.refresh_token !== session.refresh_token) return false;
      saveSession(data);
      return Boolean(data?.access_token);
    } catch (error) {
      if ([400, 401].includes(error.status) && readSession()?.refresh_token === session.refresh_token) saveSession(null);
      return false;
    }
  }

  function emailFor(username) {
    const value = String(username || '').trim().toLowerCase();
    if (value.includes('@')) return value;
    return `${value.replace(/[^a-z0-9._-]/g, '-')}@pos-offline.com`;
  }

  async function request(path, options = {}) {
    const session = readSession();
    const headers = {
      apikey: SUPABASE_KEY,
      'Content-Type': 'application/json',
      ...(options.headers || {})
    };
    const publicAuthRequest = path.startsWith('/auth/v1/token') || path.startsWith('/auth/v1/signup');
    if (session?.access_token && !publicAuthRequest) headers.Authorization = `Bearer ${session.access_token}`;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);
    try {
      const response = await fetch(`${SUPABASE_URL}${path}`, { ...options, cache: 'no-store', headers, signal: controller.signal });
      const text = await response.text();
      let data = null;
      try { data = text ? JSON.parse(text) : null; } catch (_) { data = text; }
      if (!response.ok) {
        const error = new Error(data?.msg || data?.message || data?.error_description || data?.error || `Supabase ${response.status}`);
        error.status = response.status;
        throw error;
      }
      return data;
    } catch (error) {
      if (error.name === 'AbortError') throw new Error('เชื่อมต่อฐานข้อมูลเกิน 15 วินาที ระบบจะลองใหม่');
      throw error;
    } finally { clearTimeout(timeout); }
  }

  async function signIn(username, password) {
    const data = await request('/auth/v1/token?grant_type=password', {
      method: 'POST', body: JSON.stringify({ email: emailFor(username), password })
    });
    saveSession(data);
    return data;
  }

  async function signUp(username, password) {
    const data = await request('/auth/v1/signup', {
      method: 'POST', body: JSON.stringify({ email: emailFor(username), password, data: { username } })
    });
    if (!data?.access_token) throw new Error('สร้างบัญชีแล้ว แต่ต้องปิดการยืนยันอีเมลใน Supabase Auth ก่อนจึงจะเข้าสู่ระบบได้');
    saveSession(data);
    return data;
  }

  async function signOut() {
    const logout = readSession()?.access_token ? request('/auth/v1/logout', { method: 'POST' }).catch(() => {}) : Promise.resolve();
    saveSession(null);
    await logout;
  }

  function clearSession() {
    saveSession(null);
  }

  window.posSupabase = {
    configured: true,
    hasSession: () => { const s = readSession(); return Boolean(s?.access_token && Number(s.expires_at) > Date.now() / 1000); },
    hasSavedSession: () => Boolean(readSession()?.access_token),
    restoreSession,
    userId: () => readSession()?.user?.id || '',
    signIn,
    signUp,
    signOut,
    clearSession,
    query: request
  };
})();

