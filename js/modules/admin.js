// js/modules/admin.js — Phase 6 Personal Owner Admin, Security Audit, Data Integrity & Sync Queue
import { escapeHtml, showToast } from '../utils/dom.js';
import { idbGetAll } from '../services/idb.js';
import { computeMonthRollup } from '../utils/pay.js';

export async function renderAdmin(container, { store, t, onAfterAction }) {
  const queue = (await idbGetAll('syncQueue')).sort((a, b) => b.createdAt - a.createdAt);

  // Integrity checks
  const seenDates = new Set();
  const duplicateDates = [];
  let anomalousHours = 0;
  for (const e of store.entries) {
    if (seenDates.has(e.date)) duplicateDates.push(e.date);
    else seenDates.add(e.date);
    if (Number(e.hours) > 16 || Number(e.hours) < 0) anomalousHours += 1;
  }

  let rollupDrift = 0;
  const allMonthKeys = new Set(Object.keys(store.months));
  for (const e of store.entries) if (e.date?.length >= 7) allMonthKeys.add(e.date.slice(0, 7));
  for (const a of store.advances) if (a.date?.length >= 7) allMonthKeys.add(a.date.slice(0, 7));
  for (const mk of allMonthKeys) {
    const stored = store.months[mk];
    const calc = computeMonthRollup(mk, store.entries, store.advances, store.settings, stored);
    if (!stored || Math.abs((Number(stored.totalHours) || 0) - calc.totalHours) > 0.01
      || Math.abs((Number(stored.totalAdvances) || 0) - calc.totalAdvances) > 0.01) {
      rollupDrift += 1;
    }
  }

  const swActive = Boolean(navigator.serviceWorker?.controller);
  const httpsOk = location.protocol === 'https:' || location.hostname === 'localhost';

  container.innerHTML = `
    <div class="wt-card">
      <div class="wt-card-head">
        <h2>${escapeHtml(t.adminTitle)}</h2>
        <span class="wt-pill is-accent">Owner 1A · 2A</span>
      </div>
      <p class="wt-muted">${escapeHtml(t.adminScopeNote)}</p>
    </div>

    <div class="wt-grid-2">
      <div class="wt-card">
        <div class="wt-card-head"><h3>${escapeHtml(t.secAuditTitle)}</h3></div>
        <div class="wt-check-row">
          <span>Firebase Cloud Connection</span>
          <span class="wt-pill ${store.sync.isCloudReady() ? 'is-ok' : 'is-warn'}">${store.sync.isCloudReady() ? 'Connected' : 'Local Mode'}</span>
        </div>
        <div class="wt-check-row">
          <span>Owner UID</span>
          <code class="wt-code">${escapeHtml(store.uid || 'local-offline')}</code>
        </div>
        <div class="wt-check-row">
          <span>Secure Context (HTTPS / localhost)</span>
          <span class="wt-pill ${httpsOk ? 'is-ok' : 'is-err'}">${httpsOk ? 'OK' : 'HTTP'}</span>
        </div>
        <div class="wt-check-row">
          <span>Service Worker (PWA Offline Shell)</span>
          <span class="wt-pill ${swActive ? 'is-ok' : 'is-warn'}">${swActive ? 'Active' : 'Registering / Off'}</span>
        </div>
        <div class="wt-check-row">
          <span>Protected Field Guard</span>
          <span class="wt-pill is-ok">Client strips role/isAdmin</span>
        </div>
        <p class="wt-hint">Deploy <code class="wt-code">firestore.rules</code> via Firebase CLI and restrict your API key by HTTP referrer in Google Cloud Console.</p>
      </div>

      <div class="wt-card">
        <div class="wt-card-head">
          <h3>${escapeHtml(t.integrityTitle)}</h3>
          <button type="button" class="wt-btn wt-btn-sm wt-btn-primary" id="adm-rebuild">${escapeHtml(t.rebuildRollups)}</button>
        </div>
        <div class="wt-check-row">
          <span>Duplicate Entry Dates</span>
          <span class="wt-pill ${duplicateDates.length === 0 ? 'is-ok' : 'is-err'}">${duplicateDates.length}</span>
        </div>
        <div class="wt-check-row">
          <span>Anomalous Shift Hours (&lt;0 or &gt;16h)</span>
          <span class="wt-pill ${anomalousHours === 0 ? 'is-ok' : 'is-warn'}">${anomalousHours}</span>
        </div>
        <div class="wt-check-row">
          <span>Out-of-Sync Monthly Rollups</span>
          <span class="wt-pill ${rollupDrift === 0 ? 'is-ok' : 'is-warn'}">${rollupDrift}</span>
        </div>
        <div class="wt-check-row">
          <span>IndexedDB Records</span>
          <span class="wt-num wt-muted">${store.entries.length} entries · ${store.advances.length} adv · ${Object.keys(store.months).length} months</span>
        </div>
      </div>
    </div>

    <div class="wt-card">
      <div class="wt-card-head">
        <h3>${escapeHtml(t.queueTitle)} (${queue.length})</h3>
        <div style="display:flex;flex-wrap:wrap;gap:0.45rem;">
          <button type="button" class="wt-btn wt-btn-sm wt-btn-primary" id="adm-retry">${escapeHtml(t.retryQueue)}</button>
          <button type="button" class="wt-btn wt-btn-sm" id="adm-pull">${escapeHtml(t.forcePull)}</button>
          <button type="button" class="wt-btn wt-btn-sm wt-btn-danger" id="adm-clear-q">${escapeHtml(t.clearQueue)}</button>
        </div>
      </div>
      ${queue.length ? `
        <div class="wt-list">
          ${queue.map((q) => `
            <div class="wt-list-row">
              <div>
                <code class="wt-code">${escapeHtml(q.op.toUpperCase())} ${escapeHtml(q.path)}</code>
                <div class="wt-muted" style="font-size:0.78rem;">Attempts: ${q.attempts || 0}${q.lastError ? ` · ${escapeHtml(q.lastError)}` : ''}</div>
              </div>
              <span class="wt-muted" style="font-size:0.76rem;">${new Date(q.createdAt).toLocaleTimeString()}</span>
            </div>
          `).join('')}
        </div>
      ` : `<div class="wt-empty">${escapeHtml(t.noQueueItems)}</div>`}
    </div>

    <div class="wt-grid-2">
      <div class="wt-card">
        <div class="wt-card-head"><h3>${escapeHtml(t.demoToolsTitle)}</h3></div>
        <div style="display:flex;flex-direction:column;gap:0.55rem;">
          <button type="button" class="wt-btn" id="adm-load-demo">${escapeHtml(t.loadDemoData)}</button>
          <button type="button" class="wt-btn wt-btn-danger" id="adm-wipe">${escapeHtml(t.wipeEntries)}</button>
          <button type="button" class="wt-btn wt-btn-danger" id="adm-reset-cache">${escapeHtml(t.clearCache)}</button>
        </div>
      </div>

      <div class="wt-card">
        <div class="wt-card-head"><h3>${escapeHtml(t.auditLogTitle)}</h3></div>
        ${store.auditLog.length ? `
          <div class="wt-list" style="max-block-size:260px;overflow-y:auto;">
            ${store.auditLog.slice(0, 15).map((log) => `
              <div class="wt-list-row" style="padding:0.45rem 0.7rem;">
                <div>
                  <strong style="font-size:0.82rem;">${escapeHtml(log.action)}</strong>
                  <div class="wt-muted" style="font-size:0.74rem;">${escapeHtml(log.detail)}</div>
                </div>
                <span class="wt-muted wt-num" style="font-size:0.72rem;">${new Date(log.at).toLocaleTimeString()}</span>
              </div>
            `).join('')}
          </div>
        ` : `<div class="wt-empty">${escapeHtml(t.noAuditItems)}</div>`}
      </div>
    </div>
  `;

  container.querySelector('#adm-rebuild')?.addEventListener('click', async () => {
    const n = await store.rebuildAllMonths();
    showToast(`Rebuilt ${n} monthly rollup(s).`, 'ok');
    onAfterAction();
  });
  container.querySelector('#adm-retry')?.addEventListener('click', async () => {
    const res = await store.sync.flushQueue();
    showToast(`Synced: ${res.processed}, Failed: ${res.failed}`, res.failed ? 'warn' : 'ok');
    onAfterAction();
  });
  container.querySelector('#adm-pull')?.addEventListener('click', async () => {
    const ok = await store.pullFromCloud();
    showToast(ok ? 'Cloud pull completed.' : 'Cloud pull unavailable (offline or local mode).', ok ? 'ok' : 'warn');
    onAfterAction();
  });
  container.querySelector('#adm-clear-q')?.addEventListener('click', async () => {
    await store.sync.clearQueue();
    showToast('Sync queue cleared.', 'warn');
    onAfterAction();
  });
  container.querySelector('#adm-load-demo')?.addEventListener('click', async () => {
    await store.loadSampleMonth();
    showToast('Sample month loaded.', 'ok');
    onAfterAction();
  });
  container.querySelector('#adm-wipe')?.addEventListener('click', async () => {
    if (!confirm('Delete ALL entries and advances? Export a JSON backup first!')) return;
    await store.wipeAllRecords();
    showToast('Records cleared.', 'warn');
    onAfterAction();
  });
  container.querySelector('#adm-reset-cache')?.addEventListener('click', async () => {
    if (!confirm('Clear local IndexedDB cache on this device?')) return;
    await store.resetLocalCache();
    showToast('Local cache reset.', 'warn');
    onAfterAction();
  });
}
