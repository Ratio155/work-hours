// js/modules/profile.js — Phase 3 User Profile & All-Time KPIs
import { escapeHtml, fmtMoney, fmtHours, showToast } from '../utils/dom.js';
import { computeAllTimeStats } from '../utils/pay.js';

export function renderProfile(container, { store, t, user }) {
  const s = store.settings;
  const stats = computeAllTimeStats(store.entries, store.advances, s);
  const displayName = store.profile?.displayName || user?.displayName || 'WorkTrack Owner';
  const email = store.profile?.email || user?.email || 'local-offline@worktrack';
  const initials = displayName.trim().split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase() || 'WT';

  container.innerHTML = `
    <div class="wt-card">
      <div class="wt-profile-header">
        <div class="wt-avatar">${escapeHtml(initials)}</div>
        <div>
          <h2>${escapeHtml(displayName)}</h2>
          <p class="wt-muted">${escapeHtml(email)}</p>
          <span class="wt-pill ${store.sync.isCloudReady() ? 'is-ok' : 'is-warn'}" style="margin-block-start:0.35rem;">
            ${escapeHtml(store.sync.isCloudReady() ? 'Firebase Cloud Sync' : t.syncLocal)}
          </span>
        </div>
      </div>

      <form id="wt-profile-form">
        <div class="wt-form-grid">
          <label class="wt-field">
            <span>${escapeHtml(t.displayName)}</span>
            <input type="text" name="displayName" maxlength="100" value="${escapeHtml(displayName)}" required />
          </label>
          <label class="wt-field">
            <span>${escapeHtml(t.email)}</span>
            <input type="email" value="${escapeHtml(email)}" disabled />
          </label>
        </div>
        <button type="submit" class="wt-btn wt-btn-primary">${escapeHtml(t.saveProfile)}</button>
      </form>
    </div>

    <div class="wt-stats-grid">
      <div class="wt-stat-card"><span>${escapeHtml(t.statDays)}</span><strong class="wt-num">${stats.loggedDays}</strong></div>
      <div class="wt-stat-card"><span>${escapeHtml(t.statHours)}</span><strong class="wt-num">${fmtHours(stats.totalHours)}</strong></div>
      <div class="wt-stat-card"><span>${escapeHtml(t.statOvertime)}</span><strong class="wt-num">${fmtHours(stats.totalOvertime)}</strong></div>
      <div class="wt-stat-card"><span>${escapeHtml(t.statEarnings)}</span><strong class="wt-num">${escapeHtml(fmtMoney(stats.grossEarnings, s.currency))}</strong></div>
      <div class="wt-stat-card"><span>${escapeHtml(t.statAdvances)}</span><strong class="wt-num wt-neg">${escapeHtml(fmtMoney(stats.totalAdvances, s.currency))}</strong></div>
      <div class="wt-stat-card is-accent"><span>${escapeHtml(t.statNet)}</span><strong class="wt-num">${escapeHtml(fmtMoney(stats.netEarnings, s.currency))}</strong></div>
      <div class="wt-stat-card"><span>${escapeHtml(t.statMonths)}</span><strong class="wt-num">${stats.activeMonths}</strong></div>
    </div>
  `;

  container.querySelector('#wt-profile-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = new FormData(e.currentTarget).get('displayName');
    await store.saveProfile({ displayName: name, email });
    showToast(t.profileSaved, 'ok');
    renderProfile(container, { store, t, user });
  });
}
