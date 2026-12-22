// js/app.js — WorkTrack Unified Application Controller (All 8 Phases)
import { initFirebase, fbFns } from './firebase.js';
import { applyLocale, applyTheme } from './i18n/strings.js';
import { SyncEngine } from './services/sync-engine.js';
import { DataStore } from './services/data-store.js';
import { buildSmartAlerts, maybeNotifyBrowser } from './services/notifications.js';
import { escapeHtml, ICONS, showToast } from './utils/dom.js';
import { renderAuthScreen } from './modules/auth.js';
import { renderDashboard } from './modules/dashboard.js';
import { renderCalendar, openDayModal } from './modules/calendar.js';
import { renderPayroll } from './modules/payroll.js';
import { renderAnalytics } from './modules/analytics.js';
import { renderProfile } from './modules/profile.js';
import { renderSettings } from './modules/settings.js';
import { renderAdmin } from './modules/admin.js';

const rootEl = document.getElementById('app');
const VALID_VIEWS = ['dashboard', 'calendar', 'payroll', 'analytics', 'profile', 'settings', 'admin'];

let currentView = (() => {
  const hash = location.hash.replace('#', '');
  return VALID_VIEWS.includes(hash) ? hash : 'dashboard';
})();

let activeUser = null;
let localMode = false;
let notifOpen = false;
let drawerOpen = false;

// PWA install prompt controller (Phase 7)
let deferredPrompt = null;
const pwa = {
  get canInstall() { return Boolean(deferredPrompt); },
  async promptInstall() {
    if (!deferredPrompt) return false;
    deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    deferredPrompt = null;
    updateShellWidgets();
    return outcome === 'accepted';
  }
};

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredPrompt = e;
  updateShellWidgets();
});

window.addEventListener('appinstalled', () => {
  deferredPrompt = null;
  showToast('WorkTrack installed!', 'ok');
  updateShellWidgets();
});

// Sync engine + unified store
const syncEngine = new SyncEngine({
  onStatusChange: () => updateSyncPill()
});
const store = new DataStore(syncEngine);

function getT() {
  return applyLocale(store.settings.language);
}

function updateSyncPill() {
  const el = document.getElementById('wt-sync-pill');
  if (!el) return;
  const t = getT();
  const snap = syncEngine.getSnapshot();
  let cls = 'is-ok';
  let label = t.syncSynced;
  if (snap.state === 'local') { cls = 'is-accent'; label = t.syncLocal; }
  else if (snap.state === 'syncing') { cls = 'is-accent'; label = t.syncSyncing; }
  else if (snap.state === 'offline') { cls = 'is-warn'; label = `${t.syncOffline}${snap.pendingCount ? ` (${snap.pendingCount})` : ''}`; }
  else if (snap.state === 'error') { cls = 'is-err'; label = `${t.syncError}${snap.pendingCount ? ` (${snap.pendingCount})` : ''}`; }
  else if (snap.pendingCount > 0) { cls = 'is-warn'; label = `${snap.pendingCount} ${t.syncPending}`; }
  el.className = `wt-pill ${cls}`;
  el.innerHTML = `<span class="wt-pill-dot"></span>${escapeHtml(label)}`;
}

function updateShellWidgets() {
  const installBtn = document.getElementById('wt-install-top');
  if (installBtn) installBtn.hidden = !pwa.canInstall;
  const bellBadge = document.getElementById('wt-bell-badge');
  if (bellBadge) {
    const count = buildSmartAlerts(store, store.settings.language).length;
    bellBadge.textContent = String(count);
    bellBadge.hidden = count === 0;
  }
  updateSyncPill();
}

function navigate(view) {
  currentView = VALID_VIEWS.includes(view) ? view : 'dashboard';
  if (location.hash !== `#${currentView}`) history.replaceState(null, '', `#${currentView}`);
  drawerOpen = false;
  notifOpen = false;
  renderAppShell();
}

function openDayEditor(dateKey) {
  openDayModal({
    dateKey,
    store,
    t: getT(),
    onAfterChange: () => {
      renderActiveView();
      updateShellWidgets();
    }
  });
}

function renderActiveView() {
  const main = document.getElementById('wt-view-root');
  if (!main) return;
  const t = getT();
  const titleEl = document.getElementById('wt-topbar-title');

  const navTitles = {
    dashboard: t.navDashboard,
    calendar: t.navCalendar,
    payroll: t.navPayroll,
    analytics: t.navAnalytics,
    profile: t.navProfile,
    settings: t.navSettings,
    admin: t.navAdmin
  };
  if (titleEl) titleEl.textContent = navTitles[currentView] || t.appName;

  if (currentView === 'dashboard') renderDashboard(main, { store, t, onNavigate: navigate, onOpenDayModal: openDayEditor });
  else if (currentView === 'calendar') renderCalendar(main, { store, t, onOpenDayModal: openDayEditor });
  else if (currentView === 'payroll') renderPayroll(main, { store, t });
  else if (currentView === 'analytics') renderAnalytics(main, { store, t });
  else if (currentView === 'profile') renderProfile(main, { store, t, user: activeUser });
  else if (currentView === 'settings') renderSettings(main, {
    store, t, pwa,
    onThemeOrLangChange: () => {
      applyTheme(store.settings.theme);
      applyLocale(store.settings.language);
      renderAppShell();
    },
    onSignOut: handleSignOut
  });
  else if (currentView === 'admin') renderAdmin(main, { store, t, onAfterAction: () => { renderActiveView(); updateShellWidgets(); } });

  updateShellWidgets();
}

function renderNotifPanel() {
  const panel = document.getElementById('wt-notif-panel');
  if (!panel) return;
  panel.hidden = !notifOpen;
  if (!notifOpen) return;
  const t = getT();
  const alerts = buildSmartAlerts(store, store.settings.language);
  panel.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-block-end:0.35rem;">
      <strong style="font-size:0.9rem;">${escapeHtml(t.notificationsTitle)}</strong>
      <button type="button" class="wt-btn wt-btn-sm wt-btn-ghost" id="notif-close">✕</button>
    </div>
    ${alerts.length ? alerts.map((a) => `
      <div class="wt-notif-item ${a.severity === 'warn' ? 'is-warn' : a.severity === 'err' ? 'is-err' : ''}">
        <strong>${escapeHtml(a.title)}</strong>
        <div class="wt-muted">${escapeHtml(a.body)}</div>
      </div>
    `).join('') : `<div class="wt-empty" style="padding:1rem;">${escapeHtml(t.noNotifications)}</div>`}
  `;
  panel.querySelector('#notif-close')?.addEventListener('click', () => {
    notifOpen = false;
    panel.hidden = true;
  });
}

function renderAppShell() {
  const t = getT();
  applyTheme(store.settings.theme);

  const navItems = [
    { id: 'dashboard', label: t.navDashboard, icon: ICONS.dashboard },
    { id: 'calendar', label: t.navCalendar, icon: ICONS.calendar },
    { id: 'payroll', label: t.navPayroll, icon: ICONS.payroll },
    { id: 'analytics', label: t.navAnalytics, icon: ICONS.analytics },
    { id: 'profile', label: t.navProfile, icon: ICONS.profile },
    { id: 'settings', label: t.navSettings, icon: ICONS.settings },
    { id: 'admin', label: t.navAdmin, icon: ICONS.admin }
  ];

  const bottomItems = navItems.slice(0, 4).concat([navItems[5]]);

  rootEl.innerHTML = `
    <div class="wt-shell">
      <div class="wt-drawer-backdrop" id="wt-drawer-backdrop" ${drawerOpen ? '' : 'hidden'}></div>
      <aside class="wt-sidebar ${drawerOpen ? 'is-open' : ''}" id="wt-sidebar">
        <div class="wt-brand">
          <img src="./assets/icons/icon-192.png" alt="WorkTrack" />
          <div>
            <div class="wt-brand-title">${escapeHtml(t.appName)}</div>
            <div class="wt-brand-sub">${escapeHtml(t.appTag)}</div>
          </div>
        </div>

        <nav class="wt-nav">
          ${navItems.map((item) => `
            <button type="button" class="wt-nav-btn ${currentView === item.id ? 'is-active' : ''}" data-nav="${item.id}">
              <span class="wt-nav-icon">${item.icon}</span>
              <span>${escapeHtml(item.label)}</span>
            </button>
          `).join('')}
        </nav>

        <div class="wt-sidebar-foot">
          <button type="button" class="wt-btn wt-btn-sm" id="sb-lang-btn">${store.settings.language === 'ar' ? 'English (LTR)' : 'العربية (RTL)'}</button>
          <button type="button" class="wt-btn wt-btn-sm wt-btn-ghost" id="sb-theme-btn">
            ${store.settings.theme === 'light' ? '🌙 Dark' : '☀️ Light'}
          </button>
        </div>
      </aside>

      <div class="wt-main">
        <header class="wt-topbar">
          <div class="wt-topbar-left">
            <button type="button" class="wt-btn wt-btn-icon wt-mobile-menu-btn" id="wt-menu-btn" aria-label="Menu">${ICONS.menu}</button>
            <h1 class="wt-topbar-title" id="wt-topbar-title">${escapeHtml(t.appName)}</h1>
          </div>
          <div class="wt-topbar-actions">
            <span class="wt-pill is-accent" id="wt-sync-pill"><span class="wt-pill-dot"></span>—</span>
            ${syncEngine.isCloudReady() ? `<button type="button" class="wt-btn wt-btn-icon" id="wt-sync-btn" title="${escapeHtml(t.syncNow)}">${ICONS.sync}</button>` : ''}
            <button type="button" class="wt-btn wt-btn-sm wt-btn-primary" id="wt-install-top" ${pwa.canInstall ? '' : 'hidden'}>${escapeHtml(t.installApp)}</button>
            <div class="wt-notif-wrap">
              <button type="button" class="wt-btn wt-btn-icon" id="wt-bell-btn" aria-label="Alerts">
                ${ICONS.bell}
                <span class="wt-badge-count" id="wt-bell-badge" hidden>0</span>
              </button>
              <div class="wt-notif-panel" id="wt-notif-panel" hidden></div>
            </div>
          </div>
        </header>

        <main class="wt-content" id="wt-view-root"></main>
      </div>

      <nav class="wt-bottom-nav">
        ${bottomItems.map((item) => `
          <button type="button" class="wt-bnav-btn ${currentView === item.id ? 'is-active' : ''}" data-nav="${item.id}">
            ${item.icon}
            <span>${escapeHtml(item.label)}</span>
          </button>
        `).join('')}
      </nav>
    </div>
  `;

  rootEl.querySelectorAll('[data-nav]').forEach((btn) => {
    btn.addEventListener('click', () => navigate(btn.dataset.nav));
  });

  const sidebar = document.getElementById('wt-sidebar');
  const backdrop = document.getElementById('wt-drawer-backdrop');
  document.getElementById('wt-menu-btn')?.addEventListener('click', () => {
    drawerOpen = !drawerOpen;
    sidebar?.classList.toggle('is-open', drawerOpen);
    if (backdrop) backdrop.hidden = !drawerOpen;
  });
  backdrop?.addEventListener('click', () => {
    drawerOpen = false;
    sidebar?.classList.remove('is-open');
    backdrop.hidden = true;
  });

  document.getElementById('sb-lang-btn')?.addEventListener('click', async () => {
    const nextLang = store.settings.language === 'ar' ? 'en' : 'ar';
    await store.saveSettings({ ...store.settings, language: nextLang });
    renderAppShell();
  });

  document.getElementById('sb-theme-btn')?.addEventListener('click', async () => {
    const nextTheme = store.settings.theme === 'light' ? 'dark' : 'light';
    await store.saveSettings({ ...store.settings, theme: nextTheme });
    applyTheme(nextTheme);
    renderAppShell();
  });

  document.getElementById('wt-sync-btn')?.addEventListener('click', async () => {
    const ok = await store.pullFromCloud();
    showToast(ok ? 'Cloud synced.' : 'Sync failed — check connection.', ok ? 'ok' : 'warn');
    renderActiveView();
  });

  document.getElementById('wt-install-top')?.addEventListener('click', () => pwa.promptInstall());

  document.getElementById('wt-bell-btn')?.addEventListener('click', (e) => {
    e.stopPropagation();
    notifOpen = !notifOpen;
    renderNotifPanel();
  });

  renderActiveView();
  maybeNotifyBrowser(buildSmartAlerts(store, store.settings.language));
}

document.addEventListener('click', (e) => {
  if (!notifOpen) return;
  if (!e.target.closest('.wt-notif-wrap')) {
    notifOpen = false;
    const panel = document.getElementById('wt-notif-panel');
    if (panel) panel.hidden = true;
  }
});

async function handleSignOut() {
  localMode = false;
  activeUser = null;
  syncEngine.setCloud(null, null);
  if (window.__wtFirebase?.enabled && window.__wtFirebase.auth) {
    try { await fbFns.signOut(window.__wtFirebase.auth); } catch { /* noop */ }
  }
  showAuth();
}

function showAuth() {
  const t = getT();
  applyTheme(store.settings.theme);
  renderAuthScreen(rootEl, {
    firebaseEnabled: Boolean(window.__wtFirebase?.enabled),
    lang: store.settings.language,
    t,
    onLangToggle: async () => {
      const nextLang = store.settings.language === 'ar' ? 'en' : 'ar';
      await store.saveSettings({ ...store.settings, language: nextLang });
      showAuth();
    },
    onLocalMode: async () => {
      localMode = true;
      sessionStorage.setItem('wt_local_mode', '1');
      syncEngine.setCloud(null, null);
      await store.loadLocal();
      renderAppShell();
    }
  });
}

async function boot() {
  await store.loadLocal();
  applyTheme(store.settings.theme);
  applyLocale(store.settings.language);

  // Register Service Worker (Phase 7 PWA)
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
    navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(() => { /* silent */ });
  }

  // Online / Offline listeners (Phase 1)
  window.addEventListener('online', async () => {
    if (syncEngine.isCloudReady()) {
      const res = await syncEngine.flushQueue();
      if (res.processed > 0) showToast(`Synced ${res.processed} offline change(s).`, 'ok');
    } else {
      await syncEngine.refreshState();
    }
  });
  window.addEventListener('offline', () => syncEngine.refreshState());

  window.__wtFirebase = await initFirebase();

  if (window.__wtFirebase.enabled) {
    fbFns.onAuthStateChanged(window.__wtFirebase.auth, async (user) => {
      if (user) {
        activeUser = user;
        localMode = false;
        sessionStorage.removeItem('wt_local_mode');
        syncEngine.setCloud(window.__wtFirebase.db, user.uid);
        if (!store.profile.email) {
          await store.saveProfile({ displayName: user.displayName || '', email: user.email || '' });
        }
        renderAppShell();
        await store.pullFromCloud();
        renderActiveView();
      } else if (sessionStorage.getItem('wt_local_mode') === '1' || localMode) {
        syncEngine.setCloud(null, null);
        renderAppShell();
      } else {
        showAuth();
      }
    });
  } else {
    // No firebase-config.js present — show login card with direct Local Offline Mode button,
    // or enter straight in if already chosen this session.
    if (sessionStorage.getItem('wt_local_mode') === '1') {
      localMode = true;
      renderAppShell();
    } else {
      showAuth();
    }
  }
}

boot();
