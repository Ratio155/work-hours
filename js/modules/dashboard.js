// js/modules/dashboard.js — Unified overview tying all 8 phases together
import { escapeHtml, fmtMoney, fmtHours } from '../utils/dom.js';
import { todayDateKey, currentMonthKey, formatMonthLabel } from '../utils/dates.js';
import { computeMonthRollup, calculateEntryPay } from '../utils/pay.js';
import { buildSmartAlerts } from '../services/notifications.js';

export function renderDashboard(container, { store, t, onNavigate, onOpenDayModal }) {
  const s = store.settings;
  const lang = s.language;
  const mk = currentMonthKey();
  const today = todayDateKey();
  const rollup = computeMonthRollup(mk, store.entries, store.advances, s, store.months[mk]);
  const todayEntry = store.entries.find((e) => e.date === today);
  const targetHours = Math.max(1, Number(s.monthlyHoursTarget) || 176);
  const pct = Math.min(100, Math.round((rollup.totalHours / targetHours) * 100));
  const alerts = buildSmartAlerts(store, lang);
  const recentEntries = store.entries.slice(0, 5);
  const recentAdv = store.advances.slice(0, 4);
  const name = store.profile?.displayName || (lang === 'ar' ? 'صديقي' : 'there');

  container.innerHTML = `
    <div class="wt-hero">
      <div>
        <h2>${escapeHtml(t.welcomeBack)}, ${escapeHtml(name)}</h2>
        <p class="wt-muted">${escapeHtml(t.heroSubtitle)} <strong>${escapeHtml(formatMonthLabel(mk, lang))}</strong></p>
        <div style="margin-block-start:0.5rem;display:flex;flex-wrap:wrap;gap:0.4rem;">
          <span class="wt-pill ${todayEntry ? 'is-ok' : 'is-warn'}">
            <span class="wt-pill-dot"></span>
            ${escapeHtml(todayEntry ? `${t.todayLogged} (${fmtHours(todayEntry.hours)})` : t.todayNotLogged)}
          </span>
          <span class="wt-pill is-accent">${escapeHtml(s.salaryType === 'hourly' ? t.hourly : t.monthly)}</span>
        </div>
      </div>
      <div class="wt-hero-actions">
        <button type="button" class="wt-btn wt-btn-primary" id="dash-log-today">${escapeHtml(todayEntry ? t.editToday : t.quickLogToday)}</button>
        <button type="button" class="wt-btn" data-nav="payroll">${escapeHtml(t.addAdvance)}</button>
        <button type="button" class="wt-btn" data-nav="calendar">${escapeHtml(t.openCalendar)}</button>
      </div>
    </div>

    ${alerts.length ? `
      <div class="wt-banner is-warn">
        <div>
          <strong>${escapeHtml(alerts[0].title)}:</strong> ${escapeHtml(alerts[0].body)}
        </div>
        ${alerts.length > 1 ? `<span class="wt-pill is-warn">+${alerts.length - 1}</span>` : ''}
      </div>
    ` : ''}

    <div class="wt-stats-grid">
      <div class="wt-stat-card is-accent">
        <span>${escapeHtml(t.thisMonthNet)}</span>
        <strong class="wt-num ${rollup.netPay < 0 ? 'wt-neg' : ''}">${escapeHtml(fmtMoney(rollup.netPay, s.currency))}</strong>
        <small>${escapeHtml(t.thisMonthGross)}: ${escapeHtml(fmtMoney(rollup.totalSalary, s.currency))}</small>
      </div>
      <div class="wt-stat-card">
        <span>${escapeHtml(t.thisMonthHours)}</span>
        <strong class="wt-num">${escapeHtml(fmtHours(rollup.totalHours))}</strong>
        <small>${escapeHtml(t.thisMonthOt)}: ${escapeHtml(fmtHours(rollup.totalOvertimeHours))}</small>
      </div>
      <div class="wt-stat-card is-ok">
        <span>${escapeHtml(t.thisMonthDays)}</span>
        <strong class="wt-num">${rollup.workedDays}</strong>
        <small>${escapeHtml(t.summaryAbsent)}: ${rollup.absentDays} · ${escapeHtml(t.summaryLeave)}: ${rollup.leaveDays}</small>
      </div>
      <div class="wt-stat-card ${rollup.totalAdvances > 0 ? 'is-warn' : ''}">
        <span>${escapeHtml(t.thisMonthAdvances)}</span>
        <strong class="wt-num">${escapeHtml(fmtMoney(rollup.totalAdvances, s.currency))}</strong>
        <small>${escapeHtml(t.statusCol)}: ${escapeHtml(t[`status${rollup.status[0].toUpperCase()}${rollup.status.slice(1)}`] || rollup.status)}</small>
      </div>
    </div>

    <div class="wt-card">
      <div class="wt-card-head">
        <h3>${escapeHtml(t.monthlyTarget)}</h3>
        <span class="wt-num wt-muted">${escapeHtml(fmtHours(rollup.totalHours))} / ${escapeHtml(fmtHours(targetHours))} (${pct}%)</span>
      </div>
      <div class="wt-progress">
        <div class="wt-progress-bar ${pct >= 100 ? 'is-ok' : ''}" style="width:${pct}%"></div>
      </div>
    </div>

    <div class="wt-grid-2">
      <div class="wt-card">
        <div class="wt-card-head">
          <h3>${escapeHtml(t.recentEntries)}</h3>
          <button type="button" class="wt-btn wt-btn-sm" data-nav="calendar">${escapeHtml(t.openCalendar)}</button>
        </div>
        ${recentEntries.length ? `
          <div class="wt-list">
            ${recentEntries.map((e) => {
              const p = calculateEntryPay(e, s);
              return `
                <button type="button" class="wt-list-row" data-edit-day="${escapeHtml(e.date)}" style="cursor:pointer;inline-size:100%;text-align:start;">
                  <div>
                    <strong class="wt-num">${escapeHtml(e.date)}</strong>
                    <div class="wt-muted" style="font-size:0.78rem;">
                      ${escapeHtml(t.statusOptions[e.status] || e.status)}
                      ${e.notes ? ` · ${escapeHtml(e.notes)}` : ''}
                    </div>
                  </div>
                  <div style="text-align:end;">
                    <div class="wt-num" style="font-weight:700;">${escapeHtml(fmtHours(e.hours))}</div>
                    <div class="wt-muted wt-num" style="font-size:0.76rem;">${escapeHtml(fmtMoney(p.grossPay, s.currency))}</div>
                  </div>
                </button>
              `;
            }).join('')}
          </div>
        ` : `<div class="wt-empty">${escapeHtml(t.noEntriesYet)}</div>`}
      </div>

      <div class="wt-card">
        <div class="wt-card-head">
          <h3>${escapeHtml(t.recentAdvances)}</h3>
          <button type="button" class="wt-btn wt-btn-sm" data-nav="payroll">${escapeHtml(t.addAdvance)}</button>
        </div>
        ${recentAdv.length ? `
          <div class="wt-list">
            ${recentAdv.map((a) => `
              <div class="wt-list-row">
                <div>
                  <strong class="wt-num">${escapeHtml(a.date)}</strong>
                  <div class="wt-muted" style="font-size:0.78rem;">${escapeHtml(a.reason || a.category)}</div>
                </div>
                <strong class="wt-num wt-neg">−${escapeHtml(fmtMoney(a.amount, s.currency))}</strong>
              </div>
            `).join('')}
          </div>
        ` : `<div class="wt-empty">${escapeHtml(t.noAdvancesYet)}</div>`}
      </div>
    </div>
  `;

  container.querySelector('#dash-log-today')?.addEventListener('click', () => onOpenDayModal(today));
  container.querySelectorAll('[data-nav]').forEach((btn) => {
    btn.addEventListener('click', () => onNavigate(btn.dataset.nav));
  });
  container.querySelectorAll('[data-edit-day]').forEach((btn) => {
    btn.addEventListener('click', () => onOpenDayModal(btn.dataset.editDay));
  });
}
