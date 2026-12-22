import {
  MONTHS,
  MONTHS_AR,
  RING_CIRC,
  AUTH_MSG,
  createDefaultState
} from './config.js';
import {
  $,
  genId,
  monthKeyOf,
  standardMonthlyHours,
  effectiveHourlyRate,
  calcSalary,
  advanceTotal,
  fmtMoney,
  fmtHHMM,
  diffHours,
  parseHoursInput,
  formatSyncTime,
  tweenNum,
  toast,
  confettiBurst
} from './utils.js';
import {
  initFirebase,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  updateProfile,
  sendPasswordResetEmail,
  sendEmailVerification,
  signOut
} from './firebase.js';
import { SyncEngine } from './sync.js';
import { tx, applyLangDom, startI18nObserver } from './i18n.js';
import { exportCSV, exportXLSX } from './export.js';
import { createMfaController } from './mfa.js';

const state = createDefaultState();
let auth = null;
let db = null;
let uid = null;
let syncEngine = null;
let pendingName = '';
let wasIn = false;
let lastRealMonth = 0;

let editingId = null;
let showAllRows = false;
let lastDeleted = null;
let prevHours = 0;
let prevSalary = 0;

const monthKey = (y = state.year, m = state.month) => monthKeyOf(y, m);

function getMonthData(y = state.year, m = state.month) {
  const k = monthKey(y, m);
  if (!state.months[k]) state.months[k] = { closed: false, entries: [], advances: [] };
  if (!Array.isArray(state.months[k].entries)) state.months[k].entries = [];
  if (!Array.isArray(state.months[k].advances)) state.months[k].advances = [];
  return state.months[k];
}

function hydrateStateFromSnapshot(snap) {
  const monthsMap = {};

  (snap.months || []).forEach((m) => {
    if (!m || !m.monthKey) return;
    monthsMap[m.monthKey] = {
      closed: Boolean(m.closed),
      closedAt: m.closedAt || null,
      entries: [],
      advances: []
    };
  });

  (snap.entries || []).forEach((e) => {
    if (!e || e._deleted) return;
    const mk = String(e.monthKey || monthKey());
    if (!monthsMap[mk]) monthsMap[mk] = { closed: false, entries: [], advances: [] };
    monthsMap[mk].entries.push({
      id: String(e.id),
      day: Number(e.day) || 1,
      clockIn: String(e.clockIn || ''),
      clockOut: String(e.clockOut || ''),
      hours: Number(e.hours) || 0
    });
  });

  (snap.advances || []).forEach((a) => {
    if (!a || a._deleted) return;
    const mk = String(a.monthKey || monthKey());
    if (!monthsMap[mk]) monthsMap[mk] = { closed: false, entries: [], advances: [] };
    monthsMap[mk].advances.push({
      id: String(a.id),
      day: Number(a.day) || 1,
      amount: Number(a.amount) || 0,
      note: String(a.note || '').slice(0, 60)
    });
  });

  state.months = monthsMap;

  const sal = (snap.settings || []).find((s) => s.key === 'salary');
  if (sal) {
    state.currency = sal.currency || 'EGP';
    state.formulaMode = sal.formulaMode || 'monthly';
    state.rate = Math.max(0, Number(sal.rate) || 0);
    state.goalHours = Math.max(1, Number(sal.goalHours) || 160);
    state.standardHours = Math.max(1, Number(sal.standardHours) || state.goalHours);
    state.overtimeMultiplier = Math.min(5, Math.max(1, Number(sal.overtimeMultiplier) || 1.5));
  }

  const prefs = (snap.settings || []).find((s) => s.key === 'preferences');
  if (prefs) {
    if (prefs.theme === 'light' || prefs.theme === 'dark') {
      applyTheme(prefs.theme, false);
    }
    if (prefs.lang === 'ar' || prefs.lang === 'en') {
      applyLang(prefs.lang, false);
    }
  }
}

/* =====================================================================
   SYNC STATUS UI & CONFLICT RESOLUTION MODAL
   ===================================================================== */
let lastSyncStatus = {
  state: 'offline',
  label: 'Offline',
  pendingCount: 0,
  conflictCount: 0,
  lastSyncedAt: 0,
  lastError: '',
  backend: 'IndexedDB'
};

function renderSyncUI(st) {
  if (st) lastSyncStatus = st;
  const s = lastSyncStatus;

  const pill = $('topbar-sync-btn');
  const pillText = $('topbar-sync-text');
  if (pill && pillText) {
    pill.dataset.state = s.state;
    pillText.textContent = tx(s.label);
    pill.title = `${tx('Last synced')}: ${tx(formatSyncTime(s.lastSyncedAt, state.lang))}`;
  }

  const legacyStatus = $('worktrack-sync-status');
  if (legacyStatus) {
    legacyStatus.textContent = `${tx(s.label)} · ${tx('Last synced')}: ${tx(formatSyncTime(s.lastSyncedAt, state.lang))}`;
  }

  const stEl = $('sync-panel-state');
  const lastEl = $('sync-panel-last');
  const pendEl = $('sync-panel-pending');
  const confEl = $('sync-panel-conflicts');
  const backEl = $('sync-panel-backend');
  const errEl = $('sync-panel-error');
  const viewConfBtn = $('sync-view-conflicts-btn');
  const banner = $('conflict-banner');
  const bannerText = $('conflict-banner-text');

  if (stEl) stEl.textContent = tx(s.label);
  if (lastEl) lastEl.textContent = tx(formatSyncTime(s.lastSyncedAt, state.lang));
  if (pendEl) pendEl.textContent = String(s.pendingCount || 0);
  if (confEl) confEl.textContent = String(s.conflictCount || 0);
  if (backEl) backEl.textContent = s.backend || 'IndexedDB';

  if (errEl) {
    if (s.lastError) {
      errEl.textContent = s.lastError;
      errEl.classList.add('visible');
    } else {
      errEl.textContent = '';
      errEl.classList.remove('visible');
    }
  }

  if (viewConfBtn) {
    viewConfBtn.style.display = s.conflictCount > 0 ? 'inline-flex' : 'none';
  }

  if (banner && bannerText) {
    if (s.conflictCount > 0) {
      banner.classList.add('visible');
      bannerText.textContent = tx(`${s.conflictCount} sync conflict(s) need your review.`);
    } else {
      banner.classList.remove('visible');
    }
  }
}

function describeConflictRecord(col, docId, data) {
  if (!data) return '—';
  if (col === 'entries') {
    if (data._deleted) return `${tx('Deleted')} (Day ${data.day || '?'})`;
    return `Day ${data.day} · ${data.clockIn || '—'}–${data.clockOut || '—'} · ${Number(data.hours || 0).toFixed(2)} h`;
  }
  if (col === 'advances') {
    if (data._deleted) return `${tx('Deleted')} (Day ${data.day || '?'})`;
    return `Day ${data.day} · ${fmtMoney(data.amount)} ${state.currency}${data.note ? ` · ${data.note}` : ''}`;
  }
  if (col === 'months') {
    return `${docId}: ${data.closed ? tx('Closed') : tx('Open')}`;
  }
  if (col === 'settings' && docId === 'salary') {
    return `${data.formulaMode} · ${fmtMoney(data.rate)} ${data.currency} · ${data.standardHours || data.goalHours} h × ${data.overtimeMultiplier || 1.5}`;
  }
  if (col === 'settings' && docId === 'preferences') {
    return `${data.theme} · ${data.lang}`;
  }
  return JSON.stringify(data);
}

function conflictTitle(col, docId) {
  if (col === 'entries') return tx('Work Day');
  if (col === 'advances') return tx('Salary Advance');
  if (col === 'months') return `${tx('Month Status')} (${docId})`;
  if (col === 'settings' && docId === 'salary') return tx('Salary Settings');
  if (col === 'settings' && docId === 'preferences') return tx('Preferences');
  return docId;
}

async function openConflictModal() {
  if (!syncEngine) return;
  const listEl = $('conflict-list');
  const conflicts = await syncEngine.getConflicts();
  listEl.innerHTML = '';

  if (conflicts.length === 0) {
    const empty = document.createElement('p');
    empty.style.cssText = 'font-size:13px;color:var(--text-secondary);text-align:center;padding:16px;';
    empty.textContent = tx('No conflicts remaining.');
    listEl.appendChild(empty);
  } else {
    conflicts.forEach((c) => {
      const card = document.createElement('div');
      card.className = 'conflict-item';

      const head = document.createElement('div');
      head.className = 'conflict-item-head';
      head.textContent = conflictTitle(c.collection, c.docId);

      const cmp = document.createElement('div');
      cmp.className = 'conflict-compare';

      const left = document.createElement('div');
      left.className = 'conflict-side';
      const lt = document.createElement('div');
      lt.className = 'conflict-side-title';
      lt.textContent = tx('Your Device');
      const lb = document.createElement('div');
      lb.textContent = describeConflictRecord(c.collection, c.docId, c.localData);
      left.append(lt, lb);

      const right = document.createElement('div');
      right.className = 'conflict-side';
      const rt = document.createElement('div');
      rt.className = 'conflict-side-title';
      rt.textContent = tx('Cloud Copy');
      const rb = document.createElement('div');
      rb.textContent = describeConflictRecord(c.collection, c.docId, c.remoteData);
      right.append(rt, rb);

      cmp.append(left, right);

      const btns = document.createElement('div');
      btns.className = 'conflict-btns';

      const keepMine = document.createElement('button');
      keepMine.className = 'btn-primary';
      keepMine.type = 'button';
      keepMine.textContent = tx('Keep Mine');
      keepMine.addEventListener('click', async () => {
        await syncEngine.resolveConflict(c.id, 'local');
        await openConflictModal();
      });

      const useCloud = document.createElement('button');
      useCloud.className = 'btn-ghost';
      useCloud.type = 'button';
      useCloud.textContent = tx('Use Cloud');
      useCloud.addEventListener('click', async () => {
        await syncEngine.resolveConflict(c.id, 'remote');
        await openConflictModal();
      });

      btns.append(keepMine, useCloud);
      card.append(head, cmp, btns);
      listEl.appendChild(card);
    });
  }

  $('conflict-modal').classList.add('open');
}

/* =====================================================================
   THEME & LANGUAGE
   ===================================================================== */
function applyTheme(theme, persist = true) {
  state.theme = theme === 'light' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', state.theme);
  try { localStorage.setItem('worktrack_theme', state.theme); } catch (err) { /* ignore */ }
  if (persist && syncEngine) {
    syncEngine.savePreferences({ theme: state.theme, lang: state.lang });
  }
}

function applyLang(lang, persist = true) {
  state.lang = applyLangDom(lang);
  if (uid) {
    renderAll();
    mfa.renderMfa();
    populateSettings();
    renderSyncUI();
  }
  if (persist && syncEngine) {
    syncEngine.savePreferences({ theme: state.theme, lang: state.lang });
  }
}

document.querySelectorAll('[data-theme-toggle]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const next = state.theme === 'dark' ? 'light' : 'dark';
    applyTheme(next);
    toast(`Switched to ${next === 'dark' ? 'Dark' : 'Light'} Mode`);
  });
});

document.querySelectorAll('[data-lang-toggle]').forEach((btn) => {
  btn.addEventListener('click', () => applyLang(state.lang === 'ar' ? 'en' : 'ar'));
});

/* =====================================================================
   LIVE TICKING CLOCKS (Login Scene)
   ===================================================================== */
function updateClocks() {
  const now = new Date();
  const s = now.getSeconds();
  const m = now.getMinutes();
  const h = now.getHours() % 12;
  const setRot = (id, deg, cx, cy) => {
    const el = $(id);
    if (el) el.setAttribute('transform', `rotate(${deg} ${cx} ${cy})`);
  };
  setRot('dk-sec', s * 6, 290, 145);
  setRot('dk-min', m * 6 + s * 0.1, 290, 145);
  setRot('dk-hr', h * 30 + m * 0.5, 290, 145);
  setRot('lt-sec', s * 6, 295, 145);
  setRot('lt-min', m * 6 + s * 0.1, 295, 145);
  setRot('lt-hr', h * 30 + m * 0.5, 295, 145);
}
setInterval(updateClocks, 1000);
updateClocks();

/* =====================================================================
   AUTH & SCREEN SWITCHING
   ===================================================================== */
function showScreen(name) {
  const isDash = name === 'dashboard';
  $('screen-dashboard').classList.toggle('active', isDash);
  $('screen-login').classList.toggle('active', !isDash);
  const boot = $('boot');
  if (boot) boot.remove();
  if (isDash) renderAll();
}

function shakeAuth() {
  $('auth-card').classList.remove('shake');
  void $('auth-card').offsetWidth;
  $('auth-card').classList.add('shake');
}

function authError(err) {
  pendingName = '';
  shakeAuth();
  toast(AUTH_MSG[err && err.code] || (err && err.message) || 'Something went wrong');
}

function setAuthMode(mode) {
  if (mode !== 'mfa') mfa.clearResolver();
  document.querySelectorAll('.auth-mode').forEach((m) => m.classList.remove('active'));
  $(`auth-${mode}`).classList.add('active');
  $('fg-ok').style.display = 'none';
}

const mfa = createMfaController({
  getAuth: () => auth,
  tx,
  toast,
  shakeAuth,
  setAuthMode,
  authError
});
mfa.bindEvents();

function firebaseMissing() {
  if (auth) return false;
  toast('Firebase is not set up yet. Check firebase-config.js');
  return true;
}

$('open-signup-btn').addEventListener('click', () => setAuthMode('signup'));
$('open-forgot-btn').addEventListener('click', () => setAuthMode('forgot'));
document.querySelectorAll('[data-back-login]').forEach((b) =>
  b.addEventListener('click', () => setAuthMode('login'))
);
$('toggle-pw-btn').addEventListener('click', () => {
  const inp = $('login-password');
  inp.type = inp.type === 'password' ? 'text' : 'password';
});
$('su-pw').addEventListener('input', (e) => {
  const v = e.target.value;
  let p = 0;
  if (v.length >= 6) p += 34;
  if (/[A-Z0-9]/.test(v)) p += 33;
  if (/[^A-Za-z0-9]/.test(v)) p += 33;
  const bar = $('su-strength');
  bar.style.width = `${p}%`;
  bar.style.background = p <= 34 ? '#ef4444' : p <= 67 ? '#f59e0b' : '#00f5a0';
});

$('login-form').addEventListener('submit', (e) => {
  e.preventDefault();
  if (firebaseMissing()) return;
  const email = $('login-email').value.trim();
  const pw = $('login-password').value;
  if (!email || !pw) { shakeAuth(); toast('Type your email and password'); return; }
  const btn = $('login-submit-btn');
  const orig = btn.innerHTML;
  btn.disabled = true;
  btn.innerHTML = '<span class="spinner"></span> Signing in...';
  signInWithEmailAndPassword(auth, email, pw)
    .catch(mfa.handleSignInError)
    .finally(() => { btn.disabled = false; btn.innerHTML = orig; });
});

$('signup-form').addEventListener('submit', (e) => {
  e.preventDefault();
  if (firebaseMissing()) return;
  const name = $('su-name').value.trim();
  const email = $('su-email').value.trim();
  const pw = $('su-pw').value;
  if (!name || !email) { shakeAuth(); toast('Please type your name and email'); return; }
  if (pw.length < 6) { shakeAuth(); toast('Password must be at least 6 characters'); return; }
  if (pw !== $('su-confirm').value) { shakeAuth(); toast('Passwords do not match'); return; }
  pendingName = name;
  createUserWithEmailAndPassword(auth, email, pw)
    .then((cred) => updateProfile(cred.user, { displayName: name })
      .then(() => sendEmailVerification(cred.user))
      .catch(() => { /* ignore */ }))
    .catch(authError);
});

$('forgot-form').addEventListener('submit', (e) => {
  e.preventDefault();
  if (firebaseMissing()) return;
  const email = $('fg-email').value.trim();
  if (!email) { toast('Type your email first'); return; }
  sendPasswordResetEmail(auth, email)
    .then(() => { $('fg-ok').style.display = 'block'; toast('Reset link sent!'); })
    .catch(authError);
});

async function enterApp(u) {
  uid = u.uid;
  const displayName = pendingName || u.displayName || (u.email || '').split('@')[0];
  pendingName = '';
  state.user = { name: displayName, email: u.email || '' };

  if (syncEngine) syncEngine.destroy();
  syncEngine = new SyncEngine({
    db,
    uid,
    user: state.user,
    onStatus: (st) => renderSyncUI(st),
    onDataChanged: (snap) => {
      hydrateStateFromSnapshot(snap);
      renderAll();
      if ($('subpage-settings').classList.contains('active')) populateSettings();
      if ($('subpage-profile').classList.contains('active')) renderProfile();
    },
    onNotify: (msg) => toast(msg)
  });

  await syncEngine.start();
  await syncEngine.importLegacyLocalStorageIfNeeded();

  // Instant offline-first load from IndexedDB before touching the network!
  const localSnap = await syncEngine.loadLocalSnapshot();
  hydrateStateFromSnapshot(localSnap);
  const isNewLocal = (localSnap.entries || []).length === 0 && (localSnap.advances || []).length === 0;

  const now = new Date();
  state.year = now.getFullYear();
  state.month = now.getMonth();
  lastRealMonth = now.getFullYear() * 12 + now.getMonth();

  let savedTheme = null;
  let savedLang = null;
  try { savedTheme = localStorage.getItem('worktrack_theme'); } catch (err) { /* ignore */ }
  try { savedLang = localStorage.getItem('worktrack_lang'); } catch (err) { /* ignore */ }
  if (!localSnap.settings.find((s) => s.key === 'preferences')) {
    applyTheme(savedTheme || state.theme, false);
    applyLang(savedLang || state.lang, false);
  }

  prevHours = 0;
  prevSalary = 0;
  showAllRows = false;
  $('wd-day').value = now.getDate();
  $('adv-day').value = now.getDate();
  ['login-email', 'login-password', 'su-name', 'su-email', 'su-pw', 'su-confirm', 'fg-email'].forEach((id) => { $(id).value = ''; });
  wasIn = true;
  setSubpage('dashboard');
  showScreen('dashboard');

  if (!navigator.onLine) {
    toast('Offline: showing saved data from this device.');
  }

  // Now migrate legacy v2 cloud doc (if any), flush offline queue, and reconcile record-by-record
  await syncEngine.syncNow();
  const afterSnap = await syncEngine.loadLocalSnapshot();
  hydrateStateFromSnapshot(afterSnap);
  renderAll();
  const hasAnyNow = (afterSnap.entries || []).some((e) => !e._deleted) || (afterSnap.advances || []).some((a) => !a._deleted);
  toast(isNewLocal && !hasAnyNow ? `Welcome, ${state.user.name}! Set your salary rate in Settings.` : `Welcome back, ${state.user.name}!`);
}

function leaveApp() {
  const was = wasIn;
  wasIn = false;
  uid = null;
  if (syncEngine) {
    syncEngine.destroy();
    syncEngine = null;
  }
  const th = state.theme;
  const lg = state.lang;
  Object.assign(state, createDefaultState());
  state.theme = th;
  state.lang = lg;
  cancelEdit();
  setAuthMode('login');
  showScreen('login');
  if (was) toast('Logged out safely');
}

/* Auto-advance when calendar month rolls over */
setInterval(() => {
  if (!uid) return;
  const n = new Date();
  const k = n.getFullYear() * 12 + n.getMonth();
  if (k === lastRealMonth) return;
  const wasViewing = state.year * 12 + state.month === lastRealMonth;
  lastRealMonth = k;
  if (wasViewing) {
    state.year = n.getFullYear();
    state.month = n.getMonth();
    renderAll();
    toast(`A new month started: ${MONTHS[state.month]} ${state.year}`);
  }
}, 60000);

// Refresh relative "Last synced" text once a minute
setInterval(() => {
  if (uid) renderSyncUI();
}, 30000);

/* =====================================================================
   SIDEBAR, SUBPAGES & TOPBAR
   ===================================================================== */
function setSubpage(id) {
  if (id === 'add') {
    setSubpage('dashboard');
    const card = $('add-card');
    card.scrollIntoView({ behavior: 'smooth', block: 'center' });
    card.classList.add('pulse-edit');
    setTimeout(() => card.classList.remove('pulse-edit'), 1100);
    return;
  }
  document.querySelectorAll('.subpage').forEach((p) => p.classList.remove('active'));
  $(`subpage-${id}`).classList.add('active');
  document.querySelectorAll('.sidebar .nav-item').forEach((n) =>
    n.classList.toggle('active', n.dataset.nav === id)
  );
  $('sidebar').classList.remove('mobile-open');
  $('sidebar-backdrop').classList.remove('open');
  $('profile-dropdown').classList.remove('open');
  if (id === 'settings') { populateSettings(); mfa.renderMfa(); renderSyncUI(); }
  if (id === 'profile') renderProfile();
}

document.querySelectorAll('[data-nav]').forEach((btn) =>
  btn.addEventListener('click', () => setSubpage(btn.dataset.nav))
);

$('hamburger-btn').addEventListener('click', () => {
  if (window.innerWidth <= 900) {
    $('sidebar').classList.toggle('mobile-open');
    $('sidebar-backdrop').classList.toggle('open');
  } else {
    $('sidebar').classList.toggle('collapsed');
  }
});
$('sidebar-backdrop').addEventListener('click', () => {
  $('sidebar').classList.remove('mobile-open');
  $('sidebar-backdrop').classList.remove('open');
});
$('profile-chip-btn').addEventListener('click', (e) => {
  e.stopPropagation();
  $('profile-dropdown').classList.toggle('open');
});
document.addEventListener('click', () => $('profile-dropdown').classList.remove('open'));

$('topbar-sync-btn').addEventListener('click', () => {
  if (!syncEngine) return;
  if (lastSyncStatus.conflictCount > 0) openConflictModal();
  else syncEngine.syncNow({ manual: true });
});
$('sync-now-btn').addEventListener('click', () => syncEngine && syncEngine.syncNow({ manual: true }));
$('sync-view-conflicts-btn').addEventListener('click', openConflictModal);
$('banner-review-conflicts-btn').addEventListener('click', openConflictModal);
$('conflict-close-btn').addEventListener('click', () => $('conflict-modal').classList.remove('open'));
$('conflict-modal').addEventListener('click', (e) => {
  if (e.target === $('conflict-modal')) $('conflict-modal').classList.remove('open');
});

async function doLogout() {
  if (syncEngine && navigator.onLine) {
    await syncEngine.flushQueue();
  }
  if (auth) signOut(auth);
}
$('sidebar-logout-btn').addEventListener('click', doLogout);
$('dd-logout-btn').addEventListener('click', doLogout);
$('kpi-salary-card').addEventListener('click', () => setSubpage('settings'));
$('quick-rate-edit-btn').addEventListener('click', () => setSubpage('settings'));

/* =====================================================================
   DAY SELECT & AUTO-HOURS
   ===================================================================== */
const daySelect = $('wd-day');
for (let d = 1; d <= 31; d++) {
  const opt = document.createElement('option');
  opt.value = d;
  opt.textContent = d;
  daySelect.appendChild(opt);
  $('adv-day').appendChild(opt.cloneNode(true));
}

function autoFillHours() {
  const h = diffHours($('wd-in').value, $('wd-out').value);
  if (h !== null) {
    $('wd-hours').value = h.toFixed(2).replace(/\.00$/, '');
    $('wd-hint').textContent = `Auto-calculated: ${h.toFixed(2)} h (${fmtHHMM(h)})`;
    $('wd-hint').classList.remove('error');
  }
}
$('wd-in').addEventListener('input', autoFillHours);
$('wd-out').addEventListener('input', autoFillHours);

/* =====================================================================
   RENDER DASHBOARD
   ===================================================================== */
function renderAll() {
  const mData = getMonthData();
  const entries = [...mData.entries].sort((a, b) => b.day - a.day);
  const daysCount = entries.length;
  const totalHours = entries.reduce((s, e) => s + e.hours, 0);
  const hrRate = effectiveHourlyRate(state);
  const totalSalary = calcSalary(state, totalHours);
  const goal = Math.max(1, Number(state.goalHours) || 160);
  const stdHours = standardMonthlyHours(state);
  const pct = Math.min(100, Math.round((totalHours / goal) * 100));

  $('topbar-username').textContent = state.user.name;
  $('month-pill-label').textContent = `${MONTHS[state.month]} ${state.year}`;
  $('kpi-days').textContent = String(daysCount);
  $('kpi-rate-sub').textContent = `${fmtMoney(hrRate)} ${state.currency}/h`;

  if (Math.abs(totalHours - prevHours) > 0.001) {
    tweenNum($('kpi-hours'), prevHours, totalHours, (v) => `${v.toFixed(2)} h`);
    tweenNum($('res-hours-big'), prevHours, totalHours, (v) => `${v.toFixed(2)} h`);
    prevHours = totalHours;
  } else {
    $('kpi-hours').textContent = `${totalHours.toFixed(2)} h`;
    $('res-hours-big').textContent = `${totalHours.toFixed(2)} h`;
  }

  if (Math.abs(totalSalary - prevSalary) > 0.001) {
    tweenNum($('kpi-salary'), prevSalary, totalSalary, (v) => `${fmtMoney(v)} ${state.currency}`);
    tweenNum($('res-salary'), prevSalary, totalSalary, (v) => `${fmtMoney(v)} ${state.currency}`);
    prevSalary = totalSalary;
  } else {
    $('kpi-salary').textContent = `${fmtMoney(totalSalary)} ${state.currency}`;
    $('res-salary').textContent = `${fmtMoney(totalSalary)} ${state.currency}`;
  }

  $('res-hours-hhmm').textContent = `(${fmtHHMM(totalHours)} h)`;
  $('res-rate').textContent = `${fmtMoney(hrRate)} ${state.currency}/h`;
  const otHours = Math.max(0, totalHours - stdHours);
  const mult = Math.min(5, Math.max(1, Number(state.overtimeMultiplier) || 1.5));
  if (state.formulaMode === 'hourly') {
    $('res-formula').textContent = otHours > 0
      ? `${stdHours} h × ${state.rate} + ${otHours.toFixed(2)} h × ${state.rate} × ${mult}`
      : `${totalHours.toFixed(2)} h × ${state.rate} ${state.currency}/h`;
  } else if (state.formulaMode === 'monthly') {
    $('res-formula').textContent = otHours > 0
      ? `${fmtMoney(state.rate)} + ${otHours.toFixed(2)} h OT (×${mult})`
      : `${fmtMoney(state.rate)} ${state.currency} (OT > ${stdHours} h)`;
  } else {
    $('res-formula').textContent = `${totalHours.toFixed(2)} h × (${state.rate} ÷ 26)`;
  }

  const nowD = new Date();
  $('cal-mon').textContent = state.lang === 'ar' ? MONTHS_AR[nowD.getMonth()] : MONTHS[nowD.getMonth()].slice(0, 3).toUpperCase();
  $('cal-day').textContent = String(nowD.getDate());
  const rateNum = Number(state.rate) || 0;
  $('about-rate').textContent = `${fmtMoney(rateNum)} ${state.currency}`;
  $('about-eff').textContent = `${fmtMoney(hrRate)} ${state.currency}/h`;

  if (state.formulaMode === 'hourly') {
    $('set-rate-label').textContent = `Hourly Rate Value (${state.currency}/h)`;
  } else if (state.formulaMode === 'monthly') {
    $('set-rate-label').textContent = `Monthly Rate Value (${fmtMoney(rateNum)} ÷ ${stdHours} = ${fmtMoney(hrRate)} ${state.currency}/h)`;
  } else {
    $('set-rate-label').textContent = `Monthly Rate Value (${fmtMoney(rateNum)} ÷ 26 = ${fmtMoney(hrRate)} ${state.currency}/h)`;
  }

  const advTotal = advanceTotal(mData);
  $('res-adv').textContent = `${fmtMoney(advTotal)} ${state.currency}`;
  $('res-net').textContent = `${fmtMoney(totalSalary - advTotal)} ${state.currency}`;
  renderAdvances(mData);

  const offset = RING_CIRC * (1 - pct / 100);
  $('progress-ring-circle').style.strokeDashoffset = String(offset);
  $('ring-pct').textContent = `${pct}%`;

  const tt = $('trophy-title');
  const ts = $('trophy-sub');
  if (pct >= 100) {
    tt.textContent = 'Goal Crushed! 🎉';
    ts.textContent = 'Outstanding month!';
  } else if (pct >= 80) {
    tt.textContent = 'Almost There!';
    ts.textContent = 'Final push to 100%!';
  } else if (pct >= 30) {
    tt.textContent = 'Keep Going!';
    ts.textContent = "You're doing great!";
  } else {
    tt.textContent = 'Great Start!';
    ts.textContent = 'Log your next shift!';
  }

  $('entries-count-pill').textContent = String(daysCount);
  const toggleBtn = $('toggle-all-btn');
  if (daysCount <= 5) {
    toggleBtn.style.display = 'none';
  } else {
    toggleBtn.style.display = 'inline-flex';
    toggleBtn.textContent = showAllRows ? 'Show recent' : `Show all (${daysCount})`;
  }

  const tbody = $('recent-days-tbody');
  tbody.innerHTML = '';
  const visible = showAllRows ? entries : entries.slice(0, 5);

  if (visible.length === 0) {
    tbody.innerHTML = '<tr><td colspan="6" style="text-align:center;padding:24px;color:var(--text-muted);">No work days logged for this month yet.</td></tr>';
    return;
  }

  visible.forEach((entry) => {
    const tr = document.createElement('tr');
    const rowSalary = state.formulaMode === 'monthly'
      ? entry.hours * hrRate
      : calcSalary(state, entry.hours);
    tr.innerHTML = `
      <td class="tabular"><strong>${entry.day}</strong></td>
      <td class="tabular" style="color:var(--text-secondary);">${entry.clockIn || '—'}</td>
      <td class="tabular" style="color:var(--text-secondary);">${entry.clockOut || '—'}</td>
      <td class="tabular">${entry.hours.toFixed(2)} h</td>
      <td class="tabular">${fmtMoney(rowSalary)} ${state.currency}</td>
      <td>
        <div class="action-group">
          <button class="row-btn edit" type="button" title="Edit day ${entry.day}">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>
          </button>
          <button class="row-btn del" type="button" title="Delete day ${entry.day}">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6M14 11v6"/></svg>
          </button>
        </div>
      </td>
    `;
    tr.querySelector('.edit').addEventListener('click', () => startEdit(entry));
    tr.querySelector('.del').addEventListener('click', () => removeEntry(entry, tr));
    tbody.appendChild(tr);
  });
}

function renderAdvances(mData) {
  const list = [...(mData.advances || [])].sort((a, b) => a.day - b.day);
  $('adv-count-pill').textContent = String(list.length);
  const tb = $('adv-tbody');
  tb.innerHTML = '';
  if (list.length === 0) {
    tb.innerHTML = '<tr><td colspan="4" style="text-align:center;padding:18px;color:var(--text-muted);">No advances this month.</td></tr>';
    return;
  }
  list.forEach((a) => {
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td class="tabular"><strong>${a.day}</strong></td>
      <td class="tabular">${fmtMoney(a.amount)} ${state.currency}</td>
      <td style="color:var(--text-secondary);"></td>
      <td><div class="action-group"><button class="row-btn del" type="button" title="Delete advance">
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6M14 11v6"/></svg>
      </button></div></td>`;
    tr.children[2].textContent = a.note || '—';
    tr.querySelector('.del').addEventListener('click', () => {
      const md = getMonthData();
      md.advances = md.advances.filter((x) => x.id !== a.id);
      if (syncEngine) syncEngine.deleteAdvance(a.id);
      renderAll();
      toast(`Deleted advance of ${fmtMoney(a.amount)} ${state.currency}`);
    });
    tb.appendChild(tr);
  });
}

$('adv-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const day = Number($('adv-day').value);
  const amount = Number($('adv-amount').value);
  if (!day || !(amount > 0)) {
    $('adv-hint').textContent = 'Type an amount greater than 0.';
    $('adv-hint').classList.add('error');
    return;
  }
  $('adv-hint').textContent = "Money you already received in advance. It is subtracted from this month's salary.";
  $('adv-hint').classList.remove('error');
  const adv = {
    id: genId('a'),
    monthKey: monthKey(),
    day,
    amount,
    note: $('adv-note').value.trim().slice(0, 60)
  };
  getMonthData().advances.push(adv);
  $('adv-amount').value = '';
  $('adv-note').value = '';
  if (syncEngine) syncEngine.saveAdvance(adv);
  renderAll();
  toast(`Added advance: ${fmtMoney(amount)} ${state.currency}`);
});

$('toggle-all-btn').addEventListener('click', () => {
  showAllRows = !showAllRows;
  renderAll();
});

/* Month navigation — pure view state, zero unnecessary cloud writes! */
function shiftMonth(delta) {
  state.month += delta;
  if (state.month > 11) { state.month = 0; state.year++; }
  if (state.month < 0) { state.month = 11; state.year--; }
  cancelEdit();
  renderAll();
}
$('prev-month-btn').addEventListener('click', () => shiftMonth(-1));
$('next-month-btn').addEventListener('click', () => shiftMonth(1));

/* Add / Edit / Delete Work Day */
function startEdit(entry) {
  editingId = entry.id;
  $('wd-day').value = entry.day;
  $('wd-in').value = entry.clockIn || '';
  $('wd-out').value = entry.clockOut || '';
  $('wd-hours').value = entry.hours.toFixed(2).replace(/\.00$/, '');
  $('editing-pill').classList.add('visible');
  $('add-card-heading').textContent = `Edit Day ${entry.day}`;
  $('wd-submit-btn').innerHTML = '<span>Save Changes</span>';
  $('wd-cancel-btn').style.display = 'inline-flex';
  $('add-card').classList.add('pulse-edit');
  $('add-card').scrollIntoView({ behavior: 'smooth', block: 'center' });
}

function cancelEdit() {
  editingId = null;
  $('editing-pill').classList.remove('visible');
  $('add-card-heading').textContent = 'Add a Work Day';
  $('wd-submit-btn').innerHTML = '<span>Add Day</span>';
  $('wd-cancel-btn').style.display = 'none';
  $('add-card').classList.remove('pulse-edit');
}
$('wd-cancel-btn').addEventListener('click', cancelEdit);

$('workday-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const day = Number($('wd-day').value);
  const clockIn = $('wd-in').value;
  const clockOut = $('wd-out').value;
  let hours = parseHoursInput($('wd-hours').value);
  if (hours === null && clockIn && clockOut) hours = diffHours(clockIn, clockOut);

  if (!day || hours === null) {
    $('add-card').classList.remove('shake');
    void $('add-card').offsetWidth;
    $('add-card').classList.add('shake');
    $('wd-hint').textContent = 'Enter valid hours (e.g. 8, 8.5, 8:30) or in/out times.';
    $('wd-hint').classList.add('error');
    return;
  }
  $('wd-hint').classList.remove('error');

  const mk = monthKey();
  const mData = getMonthData();
  if (editingId) {
    const rec = { id: editingId, monthKey: mk, day, clockIn, clockOut, hours };
    const idx = mData.entries.findIndex((x) => x.id === editingId);
    if (idx > -1) mData.entries[idx] = { id: editingId, day, clockIn, clockOut, hours };
    if (syncEngine) syncEngine.saveEntry(rec);
    toast(`Updated Day ${day} (${hours.toFixed(2)} h)`);
    cancelEdit();
  } else {
    const rec = { id: genId('e'), monthKey: mk, day, clockIn, clockOut, hours };
    mData.entries.push({ id: rec.id, day, clockIn, clockOut, hours });
    if (syncEngine) syncEngine.saveEntry(rec);
    toast(`Added Day ${day} (${hours.toFixed(2)} h)`);
    $('wd-day').value = Math.min(31, day + 1);
    $('wd-hours').value = '';
  }
  renderAll();
});

function removeEntry(entry, tr) {
  tr.classList.add('removing');
  setTimeout(() => {
    const mk = monthKey();
    const mData = getMonthData();
    mData.entries = mData.entries.filter((x) => x.id !== entry.id);
    lastDeleted = { key: mk, entry };
    if (editingId === entry.id) cancelEdit();
    if (syncEngine) syncEngine.deleteEntry(entry.id);
    renderAll();

    toast(`Deleted Day ${entry.day}`, {
      onUndo: () => {
        if (!lastDeleted) return;
        const target = state.months[lastDeleted.key] || (state.months[lastDeleted.key] = { closed: false, entries: [], advances: [] });
        target.entries.push(lastDeleted.entry);
        if (syncEngine) {
          syncEngine.saveEntry({ ...lastDeleted.entry, monthKey: lastDeleted.key });
        }
        renderAll();
        toast(`Restored Day ${lastDeleted.entry.day}`);
        lastDeleted = null;
      }
    });
  }, 260);
}

/* Exports */
const doExportCSV = () => exportCSV(state, getMonthData(), tx, toast);
const doExportXLSX = () => exportXLSX(state, getMonthData(), tx, toast);
['export-xlsx-btn', 'dd-export-xlsx', 'set-export-xlsx-btn'].forEach((id) => $(id).addEventListener('click', doExportXLSX));
['export-csv-btn', 'dd-export-csv', 'set-export-btn'].forEach((id) => $(id).addEventListener('click', doExportCSV));

/* Settings & Profile */
function populateSettings() {
  $('set-currency').value = state.currency;
  $('set-mode').value = state.formulaMode || 'monthly26';
  $('set-rate').value = state.rate;
  $('set-goal').value = state.goalHours;
  $('set-standard-hours').value = state.standardHours || state.goalHours || 160;
  $('set-overtime-multiplier').value = state.overtimeMultiplier || 1.5;
}

$('save-settings-btn').addEventListener('click', () => {
  state.currency = $('set-currency').value;
  state.formulaMode = $('set-mode').value;
  state.rate = Math.max(0, Number($('set-rate').value) || 0);
  state.goalHours = Math.max(1, Number($('set-goal').value) || 160);
  state.standardHours = Math.min(400, Math.max(1, Number($('set-standard-hours').value) || state.goalHours));
  state.overtimeMultiplier = Math.min(5, Math.max(1, Number($('set-overtime-multiplier').value) || 1.5));
  if (syncEngine) {
    syncEngine.saveSalarySettings({
      currency: state.currency,
      formulaMode: state.formulaMode,
      rate: state.rate,
      goalHours: state.goalHours,
      standardHours: state.standardHours,
      overtimeMultiplier: state.overtimeMultiplier
    });
  }
  renderAll();
  toast('Settings saved!');
});

$('set-clear-btn').addEventListener('click', () => {
  const mData = getMonthData();
  const ids = mData.entries.map((e) => e.id);
  mData.entries = [];
  if (syncEngine) ids.forEach((id) => syncEngine.deleteEntry(id));
  renderAll();
  toast('Cleared all entries for this month');
});

function renderProfile() {
  $('prof-name').textContent = state.user.name;
  $('prof-email').textContent = state.user.email;
  const keys = Object.keys(state.months);
  let shifts = 0, hrs = 0;
  keys.forEach((k) => {
    const arr = state.months[k].entries || [];
    shifts += arr.length;
    hrs += arr.reduce((s, e) => s + e.hours, 0);
  });
  $('prof-months').textContent = String(keys.length);
  $('prof-shifts').textContent = String(shifts);
  $('prof-hours').textContent = `${hrs.toFixed(2)} h`;
  $('prof-earnings').textContent = `${fmtMoney(calcSalary(state, hrs))} ${state.currency}`;
}

/* Finish Month Modal */
$('finish-month-btn').addEventListener('click', () => {
  const mData = getMonthData();
  const hrs = mData.entries.reduce((s, e) => s + e.hours, 0);
  $('modal-month-name').textContent = `${MONTHS[state.month]} ${state.year}`;
  $('modal-days').textContent = String(mData.entries.length);
  $('modal-hours').textContent = `${hrs.toFixed(2)} h`;
  $('modal-salary').textContent = `${fmtMoney(calcSalary(state, hrs))} ${state.currency}`;
  const mAdv = advanceTotal(mData);
  $('modal-adv').textContent = `${fmtMoney(mAdv)} ${state.currency}`;
  $('modal-net').textContent = `${fmtMoney(calcSalary(state, hrs) - mAdv)} ${state.currency}`;
  $('finish-modal').classList.add('open');
});
$('modal-cancel-btn').addEventListener('click', () => $('finish-modal').classList.remove('open'));
$('finish-modal').addEventListener('click', (e) => {
  if (e.target === $('finish-modal')) $('finish-modal').classList.remove('open');
});
$('modal-confirm-btn').addEventListener('click', () => {
  const mk = monthKey();
  getMonthData().closed = true;
  if (syncEngine) syncEngine.saveMonthStatus(mk, true);
  $('finish-modal').classList.remove('open');
  confettiBurst();
  toast(`Closed ${MONTHS[state.month]} ${state.year} — opening next month!`);
  setTimeout(() => shiftMonth(1), 260);
});

/* Boot */
startI18nObserver();
try { applyLang(localStorage.getItem('worktrack_lang') || 'en', false); } catch (err) { applyLang('en', false); }
try { applyTheme(localStorage.getItem('worktrack_theme') || 'dark', false); } catch (err) { applyTheme('dark', false); }

const fb = initFirebase();
if (!fb.ready) {
  showScreen('login');
  toast('Firebase is not set up. Check firebase-config.js');
} else {
  auth = fb.auth;
  db = fb.db;
  onAuthStateChanged(auth, (u) => { if (u) enterApp(u); else leaveApp(); });
}

if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  window.addEventListener('load', () =>
    navigator.serviceWorker.register('./sw.js').catch((err) => console.warn('WorkTrack offline support unavailable:', err))
  );
}
