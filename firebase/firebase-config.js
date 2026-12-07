/**
 * ══════════════════════════════════════════
 * FIREBASE-CONFIG.JS — Auth + Cloud Sync
 * ══════════════════════════════════════════
 */

import { S, DATA, DEFAULT_REBALANCE_TARGETS, setDATA, setHistoryData, setPrice, setFxRate } from '../js/state.js';
import { setPlan } from '../js/plans.js';

// ══════════════════════════════════════════
// FIREBASE CONFIG — ganti dengan milikmu
// (dari Langkah 2 tutorial di atas)
// ══════════════════════════════════════════
const FIREBASE_CONFIG = {
  apiKey:            "AIzaSyAfWmIFhKMLMAeX3RccnZdUg1HQwAo--HU",
  authDomain:        "mypersonalportfolio-5f646.firebaseapp.com",
  projectId:         "mypersonalportfolio-5f646",
  storageBucket:     "mypersonalportfolio-5f646.firebasestorage.app",
  messagingSenderId: "605280486170",
  appId:             "1:605280486170:web:ea875c74188a21528562a3"
};

// ── Exports ───────────────────────────────────────────────────────
export let currentUser = null;
export let db          = null;
export let isCanvasEnv = false;

// Flag set during the auth → load-data flow so other modules can avoid
// firing UI side-effects mid-load. (Legacy consumer openImport() was removed.)
export let isAuthInProgress = false;

let app  = null;
let auth = null;

// updatedAt of the cloud doc we last loaded/saved — used to detect another
// device having written newer data before we overwrite the whole document.
let lastLoadedUpdatedAt = null;

/** Local (WIB) calendar date as YYYY-MM-DD — not UTC, so a snapshot taken
 *  before 07:00 WIB no longer lands on yesterday's date. */
function localDateStr(d = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(d);
}

// ── Helpers ───────────────────────────────────────────────────────
function setCloudStatus(text, isErr = false) {
  const el = document.getElementById('cloudStatus');
  if (!el) return;
  // Strip cloud prefix from legacy calls — icon is now SVG
  const cleaned = text.replace(/^[\s]+/, '').trim();
  const textEl = document.getElementById('cloudStatusText');
  if (textEl) textEl.textContent = cleaned;
  else el.textContent = cleaned;
  el.classList.toggle('err', isErr);
}

/** Path Firestore berdasarkan UID user yang login */
function userDocRef(docId = 'main') {
  if (!currentUser || !db) return null;
  if (isCanvasEnv) {
    const appId = typeof __app_id !== 'undefined' ? __app_id : 'default-app-id';
    return firebase.doc(db, 'artifacts', appId, 'users', currentUser.uid, 'portfolio_data', docId);
  }
  // Setiap user punya path sendiri: users/{uid}/portfolio/main
  return firebase.doc(db, 'users', currentUser.uid, 'portfolio', docId);
}

// ── Tampilkan / Sembunyikan Login Overlay ─────────────────────────
function showLoginOverlay() {
  const el = document.getElementById('loginOverlay');
  if (!el) return;
  // [Security fix] Show fully opaque immediately — do NOT dip to opacity 0
  // and wait on requestAnimationFrame to fade back in. rAF is paused on
  // backgrounded/prerendered tabs, which left this gate transparent (but
  // still pointer-blocking) for as long as the tab stayed non-visible.
  el.style.display = 'flex';
  el.style.transition = 'opacity 0.3s ease';
  el.style.opacity = '1';
  // [Fix 3] Re-enable pointer-events when the login overlay comes back
  el.style.pointerEvents = 'auto';
  // Reset login button jika sebelumnya disabled
  const btn = document.getElementById('loginBtn');
  if (btn) {
    btn.disabled = false;
    btn.innerHTML = `<svg width="18" height="18" viewBox="0 0 48 48" style="flex-shrink:0"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.18 1.48-4.97 2.31-8.16 2.31-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg> Masuk dengan Google`;
  }
  setLoginStatus('');
}

function hideLoginOverlay() {
  const el = document.getElementById('loginOverlay');
  if (!el) return;
  // [Fix 3] Kill pointer-events IMMEDIATELY so the fading overlay
  // doesn't swallow clicks on the dashboard behind it.
  el.style.pointerEvents = 'none';
  el.style.opacity = '0';
  el.style.transition = 'opacity 0.4s ease';
  setTimeout(() => { el.style.display = 'none'; }, 400);
}

function setLoginStatus(text, isErr = false) {
  const el = document.getElementById('loginStatus');
  if (!el) return;
  el.textContent = text;
  el.style.color = isErr ? 'var(--down)' : 'var(--muted)';
}

// ── Google Sign-In ────────────────────────────────────────────────
window._googleSignIn = async function () {
  const btn = document.getElementById('loginBtn');
  if (btn) { btn.disabled = true; btn.textContent = 'Menghubungkan…'; }
  setLoginStatus('Membuka popup Google…');

  try {
    const provider = new firebase.GoogleAuthProvider();
    // Paksa tampilkan pilihan akun tiap kali (berguna jika multi-akun)
    provider.setCustomParameters({ prompt: 'select_account' });
    await firebase.signInWithPopup(auth, provider);
    // onAuthStateChanged di bawah yang akan handle sisanya
  } catch (e) {
    console.error('[AUTH] Google sign-in error:', e);
    let msg = 'Login gagal. Coba lagi.';
    if (e.code === 'auth/popup-closed-by-user')   msg = 'Popup ditutup. Coba lagi.';
    if (e.code === 'auth/popup-blocked')           msg = 'Popup diblokir browser. Izinkan popup lalu coba lagi.';
    if (e.code === 'auth/unauthorized-domain')     msg = 'Domain belum diizinkan. Cek Langkah 4 tutorial.';
    setLoginStatus(msg, true);
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = `<svg width="18" height="18" viewBox="0 0 48 48" style="flex-shrink:0"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.18 1.48-4.97 2.31-8.16 2.31-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg> Masuk dengan Google`;
    }
  }
};

// ── Sign Out ──────────────────────────────────────────────────────
window._signOut = async function () {
  if (!confirm('Yakin mau logout?')) return;
  try {
    await firebase.signOut(auth);
    // Clear data agar tidak keliatan saat overlay muncul
    setDATA({ crypto: [], gold: [], stocks: [], savings: [], history: [], lastRates: null, txLog: [] });
    setHistoryData([]);
    window.dispatchEvent(new CustomEvent('portfolio:update'));
    showLoginOverlay();
    setCloudStatus('OFFLINE');
  } catch (e) {
    console.error('[AUTH] Sign-out error:', e);
  }
};

// ── Initialize ────────────────────────────────────────────────────
export function initCloud() {
  let config = FIREBASE_CONFIG;

  // Canvas environment override (tidak perlu diubah)
  try {
    if (typeof __firebase_config !== 'undefined' && __firebase_config) {
      const c = JSON.parse(__firebase_config);
      if (c.apiKey) { config = c; isCanvasEnv = true; }
    }
  } catch (_) {}

  app  = firebase.initializeApp(config);
  auth = firebase.getAuth(app);
  db   = firebase.getFirestore(app);

  // Tampilkan login overlay dulu — disembunyikan setelah auth berhasil
  showLoginOverlay();
  setCloudStatus('CONNECTING...');

  // Canvas: langsung login dengan custom token
  if (isCanvasEnv && typeof __initial_auth_token !== 'undefined' && __initial_auth_token) {
    firebase.signInWithCustomToken(auth, __initial_auth_token).catch(console.error);
  }

  // Listener: dipanggil setiap kali auth state berubah
  // (login, logout, atau saat halaman dibuka & session masih aktif)
  firebase.onAuthStateChanged(auth, async (user) => {
    S.rebalTargets = { ...DEFAULT_REBALANCE_TARGETS, tickers: {} };
    if (user) {
      // ── User sudah login ──────────────────────────────────────
      currentUser = user;

      // [Fix 1] Raise the flag BEFORE touching the UI or loading data.
      // This prevents openImport() from being called automatically by
      // any render/update triggered during the auth→load flow.
      // The flag is cleared after all async work is done below.
      isAuthInProgress = true;

      // Update UI
      hideLoginOverlay();
      setCloudStatus('LOADING...');

      // Update nama di topbar jika ada elemennya
      const nameEl = document.getElementById('userDisplayName');
      if (nameEl) nameEl.textContent = user.displayName || user.email || '';

      // Load data dari cloud
      await Promise.all([loadDataFromCloud(), loadRebalanceTargets()]);

      // Load plan user (free / pro)
      await loadUserPlan();

      setCloudStatus('SYNCED');

      // [Fix 1] Auth flow is fully done — lift the flag so the user can
      // now open the import modal manually via the IMPORT button.
      isAuthInProgress = false;

    } else {
      // ── User belum / sudah logout ────────────────────────────
      currentUser = null;
      isAuthInProgress = false; // [Fix 1] Ensure flag is reset on logout too
      showLoginOverlay();
      setCloudStatus('OFFLINE');
    }
  });
}

async function loadRebalanceTargets() {
  const user = currentUser;
  const ref = userDocRef('rebalance');
  try {
    const snap = await firebase.getDoc(ref);
    if (user === currentUser && snap.exists()) {
      S.rebalTargets = { ...S.rebalTargets, ...snap.data() };
      window.dispatchEvent(new CustomEvent('portfolio:update'));
    }
  } catch (e) {
    console.error('[FIREBASE] Rebalance targets load error:', e);
  }
}

export async function saveRebalanceTargets(targets) {
  const user = currentUser;
  const ref = userDocRef('rebalance');
  if (!ref || isAuthInProgress) { throw new Error('Portfolio is not ready'); }

  await firebase.setDoc(ref, targets);
  if (user === currentUser) {
    S.rebalTargets = targets;
    window.dispatchEvent(new CustomEvent('portfolio:update'));
  }
}

// ── Load Data from Cloud ──────────────────────────────────────────
export async function loadDataFromCloud() {
  const ref = userDocRef();
  if (!ref) return;

  try {
    const snap = await firebase.getDoc(ref);
    if (snap.exists()) {
      const cloudData = snap.data();
      lastLoadedUpdatedAt = cloudData.updatedAt || null;
      setDATA(cloudData);

      if (!DATA.history) DATA.history = [];
      setHistoryData([...DATA.history]);

      if (DATA.lastRates) {
        setPrice('usdIdr',       DATA.lastRates.usdIdr      || S.usdIdr);
        setPrice('goldGramIdr',  DATA.lastRates.goldGramIdr || S.goldGramIdr);
        setPrice('btcIdr',       DATA.lastRates.btcIdr      || S.btcIdr);
        setPrice('ethIdr',       DATA.lastRates.ethIdr      || S.ethIdr);
        setPrice('xrpIdr',       DATA.lastRates.xrpIdr      || S.xrpIdr);
        if (DATA.lastRates.fxRates) {
          Object.entries(DATA.lastRates.fxRates).forEach(([ccy, rate]) => setFxRate(ccy, rate));
        }
      }

      window.dispatchEvent(new CustomEvent('portfolio:update'));
    } else {
      // User baru — belum ada data di cloud, pakai default demo data dari state.js
      // DATA sudah terisi default dari state.js, jadi cukup sync historyData saja
      if (!DATA.history) DATA.history = [];
      setHistoryData([...DATA.history]);
      window.dispatchEvent(new CustomEvent('portfolio:update'));
    }
  } catch (e) {
    console.error('[FIREBASE] Load error:', e);
    if (e.code === 'permission-denied') {
      setCloudStatus('RULES DENIED', true);
      alert('Firestore rules belum dikonfigurasi.\nIkuti Langkah 6 di tutorial firebase-config.js');
    }
  }
}

// ── Save Data to Cloud ────────────────────────────────────────────
export async function saveDataToCloud() {
  const ref = userDocRef();
  if (!ref) return;

  try {
    setCloudStatus('SAVING...');

    // Conflict guard: setDoc overwrites the WHOLE document, so if another
    // device saved after we last loaded, blindly writing would clobber it.
    // One extra read per save is cheap insurance for a personal app.
    try {
      const snap = await firebase.getDoc(ref);
      const cloudTs = snap.exists() ? (snap.data().updatedAt || null) : null;
      if (cloudTs && lastLoadedUpdatedAt && cloudTs > lastLoadedUpdatedAt) {
        const overwrite = confirm(
          'Data di cloud lebih baru (mungkin dari perangkat lain).\n\n' +
          'OK = timpa dengan data di perangkat ini\n' +
          'Cancel = muat data terbaru dari cloud'
        );
        if (!overwrite) {
          await loadDataFromCloud();
          setCloudStatus('SYNCED');
          return;
        }
      }
    } catch (e) {
      console.warn('[FIREBASE] Conflict check failed, saving anyway:', e);
    }

    DATA.updatedAt = new Date().toISOString();
    await firebase.setDoc(ref, DATA);
    lastLoadedUpdatedAt = DATA.updatedAt;
    setTimeout(() => setCloudStatus('SYNCED'), 800);
  } catch (e) {
    console.error('[FIREBASE] Save error:', e);
    const msg = e.code === 'permission-denied' ? 'RULES DENIED' : 'SAVE ERROR';
    setCloudStatus(msg, true);
  }
}

// ── Save Daily Snapshot ───────────────────────────────────────────
export async function saveDailySnapshot() {
  // Guard: skip if no authenticated user — DATA may still be seed/mock values
  if (!currentUser) {
    console.log('[FIREBASE] saveDailySnapshot: no authenticated user, skipping');
    return;
  }

  const today = localDateStr();

  const getTotals = typeof window._getTotals === 'function' ? window._getTotals : null;
  if (!getTotals) {
    console.warn('[FIREBASE] saveDailySnapshot: _getTotals not ready, skipping');
    return;
  }

  const T = getTotals();
  if (!DATA.history) DATA.history = [];

  const idx   = DATA.history.findIndex(h => h.date === today);
  const entry = { date: today, value: T.t };
  if (idx >= 0) DATA.history[idx] = entry;
  else DATA.history.push(entry);

  // Smart retention: harian 90 hari, mingguan untuk lebih lama
  const cutoff90 = new Date();
  cutoff90.setDate(cutoff90.getDate() - 90);
  const cutoff90Str = cutoff90.toISOString().split('T')[0];

  const recent = DATA.history.filter(h => h.date >= cutoff90Str);
  const older  = DATA.history.filter(h => h.date <  cutoff90Str);

  const weekMap = new Map();
  for (const h of older) {
    const d   = new Date(h.date);
    const day = d.getDay();
    d.setDate(d.getDate() + (day === 0 ? -6 : 1 - day));
    const wk  = d.toISOString().split('T')[0];
    if (!weekMap.has(wk) || h.date > weekMap.get(wk).date) weekMap.set(wk, h);
  }
  const weeklyOlder = [...weekMap.values()].sort((a, b) => a.date.localeCompare(b.date));
  DATA.history = [...weeklyOlder, ...recent];

  setHistoryData([...DATA.history]);
  await saveDataToCloud();

  window.dispatchEvent(new CustomEvent('portfolio:update'));
}

// ── Load User Plan ────────────────────────────────────────────────
// ── Owner UIDs — always Pro ───────────────────────────────────────
// Tambahkan Firebase UID kamu di sini. Cara cek UID:
// Setelah login, buka console browser → ketik: firebase.getAuth(app).currentUser.uid
// Atau cek di Firebase Console → Authentication → Users
const OWNER_UIDS = new Set([
  // Masukkan UID Google-mu di sini, contoh:
  // 'abc123xyz...',
]);

export async function loadUserPlan() {
  if (!currentUser || !db) return;

  // Owner selalu Pro
  if (OWNER_UIDS.has(currentUser.uid)) {
    setPlan('pro');
    console.log('[PLANS] Owner UID → Pro granted automatically');
    return;
  }

  try {
    const planRef = firebase.doc(db, 'users', currentUser.uid, 'subscription', 'plan');
    const snap = await firebase.getDoc(planRef);
    if (snap.exists()) {
      const data = snap.data();
      // Cek expired
      if (data.expiresAt && new Date(data.expiresAt) < new Date()) {
        setPlan('free');
        console.log('[PLANS] Plan expired, downgraded to free');
      } else {
        setPlan(data.plan || 'free');
      }
    } else {
      setPlan('free');
    }
  } catch (e) {
    console.warn('[PLANS] loadUserPlan error:', e);
    setPlan('free');
  }
}

// NOTE: the old client-side setUserPro()/window._setUserPro was removed.
// firestore.rules now makes users/{uid}/subscription/plan read-only from the
// client (otherwise ANY signed-in user could grant themselves Pro from the
// browser console). To grant Pro after a payment: Firebase Console →
// Firestore → users/{uid}/subscription/plan → set
//   { plan: "pro", type: "lifetime"|"annual", upgradedAt: <ISO>, expiresAt: <ISO|null>, note: "..." }
// The console (and Admin SDK) bypass security rules.

console.log('[FIREBASE] firebase-config loaded — Google Auth ready');
