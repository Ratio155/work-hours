// js/modules/settings.js — Phase 3 Tabbed Settings + Phase 7 PWA Install + Phase 8 Alert Controls
import { escapeHtml, showToast } from '../utils/dom.js';
import { DEFAULT_SETTINGS, getEffectiveHourlyRate } from '../utils/pay.js';
import { exportJSON } from '../services/export.js';
import { requestBrowserNotifications } from '../services/notifications.js';

let activeTab = 'salary';

export function renderSettings(container, { store, t, onThemeOrLangChange, onSignOut, pwa }) {
  const paint = () => {
    const s = store.settings;
    const rate = getEffectiveHourlyRate(s).toFixed(2);
    const notifPerm = 'Notification' in window ? Notification.permission : 'unsupported';

    const tabs = [
      { id: 'salary', label: t.tabSalary },
      { id: 'attendance', label: t.tabAttendance },
      { id: 'display', label: t.tabDisplay },
      { id: 'alerts', label: t.tabAlerts },
      { id: 'data', label: t.tabData }
    ];

    container.innerHTML = `
      <div class="wt-card">
        <div class="wt-tabs">
          ${tabs.map((tab) => `
            <button type="button" class="wt-tab ${activeTab === tab.id ? 'is-active' : ''}" data-tab="${tab.id}">${escapeHtml(tab.label)}</button>
          `).join('')}
        </div>

        <form id="wt-settings-form">
          <div ${activeTab === 'salary' ? '' : 'hidden'}>
            <div class="wt-form-grid">
              <label class="wt-field">
                <span>${escapeHtml(t.salaryType)}</span>
                <select name="salaryType">
                  <option value="monthly" ${s.salaryType === 'monthly' ? 'selected' : ''}>${escapeHtml(t.monthly)}</option>
                  <option value="hourly" ${s.salaryType === 'hourly' ? 'selected' : ''}>${escapeHtml(t.hourly)}</option>
                </select>
              </label>
              <label class="wt-field">
                <span>${escapeHtml(t.currency)}</span>
                <select name="currency">
                  ${['EGP', 'USD', 'SAR', 'EUR'].map((c) => `<option value="${c}" ${s.currency === c ? 'selected' : ''}>${c}</option>`).join('')}
                </select>
              </label>
              <label class="wt-field">
                <span>${escapeHtml(t.monthlySalary)}</span>
                <input type="number" name="monthlySalary" min="0" step="0.01" value="${s.monthlySalary}" />
              </label>
              <label class="wt-field">
                <span>${escapeHtml(t.hourlyRate)}</span>
                <input type="number" name="hourlyRate" min="0" step="0.01" value="${s.hourlyRate}" />
              </label>
              <label class="wt-field">
                <span>${escapeHtml(t.workingDaysPerMonth)}</span>
                <input type="number" name="workingDaysPerMonth" min="1" max="31" value="${s.workingDaysPerMonth}" />
              </label>
              <label class="wt-field">
                <span>${escapeHtml(t.standardHoursPerDay)}</span>
                <input type="number" name="standardHoursPerDay" min="0.5" max="24" step="0.5" value="${s.standardHoursPerDay}" />
              </label>
            </div>

            <label class="wt-toggle">
              <input type="checkbox" name="overtimeEnabled" ${s.overtimeEnabled ? 'checked' : ''} />
              <span>${escapeHtml(t.overtimeEnabled)}</span>
            </label>

            <div class="wt-form-grid">
              <label class="wt-field">
                <span>${escapeHtml(t.overtimeMultiplier)}</span>
                <input type="number" name="overtimeMultiplier" min="1" max="5" step="0.25" value="${s.overtimeMultiplier}" />
              </label>
              <label class="wt-field">
                <span>${escapeHtml(t.weekendOvertimeMultiplier)}</span>
                <input type="number" name="weekendOvertimeMultiplier" min="1" max="5" step="0.25" value="${s.weekendOvertimeMultiplier}" />
              </label>
              <label class="wt-field">
                <span>${escapeHtml(t.monthlyTarget)}</span>
                <input type="number" name="monthlyHoursTarget" min="1" max="400" value="${s.monthlyHoursTarget}" />
              </label>
            </div>

            <div class="wt-stat-card is-accent" style="max-inline-size:320px;">
              <span>${escapeHtml(t.effectiveRatePreview)}</span>
              <strong class="wt-num">${rate} ${escapeHtml(s.currency)} / h</strong>
            </div>
          </div>

          <div ${activeTab === 'attendance' ? '' : 'hidden'}>
            <div class="wt-form-grid">
              <label class="wt-field">
                <span>${escapeHtml(t.defaultShiftStart)}</span>
                <input type="time" name="defaultShiftStart" value="${escapeHtml(s.defaultShiftStart)}" />
              </label>
              <label class="wt-field">
                <span>${escapeHtml(t.defaultShiftEnd)}</span>
                <input type="time" name="defaultShiftEnd" value="${escapeHtml(s.defaultShiftEnd)}" />
              </label>
              <label class="wt-field">
                <span>${escapeHtml(t.breakMinutesSet)}</span>
                <input type="number" name="breakMinutes" min="0" max="240" value="${s.breakMinutes}" />
              </label>
              <label class="wt-field">
                <span>${escapeHtml(t.gracePeriodMinutes)}</span>
                <input type="number" name="gracePeriodMinutes" min="0" max="120" value="${s.gracePeriodMinutes}" />
              </label>
            </div>

            <div class="wt-field">
              <span>${escapeHtml(t.weekendDays)}</span>
              <div class="wt-chip-group">
                ${t.days.map((lbl, idx) => `
                  <label class="wt-chip">
                    <input type="checkbox" name="weekendDays" value="${idx}" ${(s.weekendDays || []).includes(idx) ? 'checked' : ''} />
                    <span>${escapeHtml(lbl)}</span>
                  </label>
                `).join('')}
              </div>
            </div>
          </div>

          <div ${activeTab === 'display' ? '' : 'hidden'}>
            <div class="wt-form-grid">
              <label class="wt-field">
                <span>${escapeHtml(t.language)}</span>
                <select name="language">
                  <option value="en" ${s.language === 'en' ? 'selected' : ''}>English (LTR)</option>
                  <option value="ar" ${s.language === 'ar' ? 'selected' : ''}>العربية (RTL)</option>
                </select>
              </label>
              <label class="wt-field">
                <span>${escapeHtml(t.theme)}</span>
                <select name="theme">
                  <option value="dark" ${s.theme === 'dark' ? 'selected' : ''}>${escapeHtml(t.themeDark)}</option>
                  <option value="light" ${s.theme === 'light' ? 'selected' : ''}>${escapeHtml(t.themeLight)}</option>
                  <option value="system" ${s.theme === 'system' ? 'selected' : ''}>${escapeHtml(t.themeSystem)}</option>
                </select>
              </label>
              <label class="wt-field">
                <span>${escapeHtml(t.weekStart)}</span>
                <select name="weekStart">
                  <option value="6" ${Number(s.weekStart) === 6 ? 'selected' : ''}>${escapeHtml(t.days[6])}</option>
                  <option value="0" ${Number(s.weekStart) === 0 ? 'selected' : ''}>${escapeHtml(t.days[0])}</option>
                  <option value="1" ${Number(s.weekStart) === 1 ? 'selected' : ''}>${escapeHtml(t.days[1])}</option>
                </select>
              </label>
            </div>
          </div>

          <div ${activeTab === 'alerts' ? '' : 'hidden'}>
            <label class="wt-toggle"><input type="checkbox" name="notifyMissingLog" ${s.notifyMissingLog ? 'checked' : ''} /><span>${escapeHtml(t.notifyMissingLog)}</span></label><br/>
            <label class="wt-toggle"><input type="checkbox" name="notifyHighOvertime" ${s.notifyHighOvertime ? 'checked' : ''} /><span>${escapeHtml(t.notifyHighOvertime)}</span></label><br/>
            <label class="wt-toggle"><input type="checkbox" name="notifyMonthEnd" ${s.notifyMonthEnd ? 'checked' : ''} /><span>${escapeHtml(t.notifyMonthEnd)}</span></label>
            <div class="wt-form-grid" style="max-inline-size:280px;">
              <label class="wt-field">
                <span>${escapeHtml(t.notifyAdvanceThreshold)}</span>
                <input type="number" name="notifyAdvanceThreshold" min="10" max="100" value="${s.notifyAdvanceThreshold}" />
              </label>
            </div>
            <div class="wt-form-actions" style="margin-block-end:1rem;">
              <button type="button" class="wt-btn ${notifPerm === 'granted' ? 'wt-btn-ok' : ''}" id="set-notif-btn">
                ${escapeHtml(notifPerm === 'granted' ? t.browserNotifsOn : t.enableBrowserNotifs)}
              </button>
              ${pwa.canInstall ? `<button type="button" class="wt-btn wt-btn-primary" id="set-install-btn">${escapeHtml(t.installApp)}</button>` : ''}
            </div>
            <p class="wt-hint">${escapeHtml(t.installIosHint)}</p>
          </div>

          <div ${activeTab === 'data' ? '' : 'hidden'}>
            <p class="wt-muted" style="margin-block-end:0.85rem;">
              ${escapeHtml(t.lastSynced)}: <strong>${store.sync.lastSyncAt ? new Date(store.sync.lastSyncAt).toLocaleString() : escapeHtml(t.notSynced)}</strong>
            </p>
            <div class="wt-form-actions">
              <button type="button" class="wt-btn" id="set-export-btn">${escapeHtml(t.exportBackup)}</button>
              <label class="wt-btn" style="cursor:pointer;">
                ${escapeHtml(t.importBackup)}
                <input type="file" id="set-import-file" accept=".json,application/json" hidden />
              </label>
              <button type="button" class="wt-btn wt-btn-danger" id="set-signout-btn">${escapeHtml(t.signOut)}</button>
            </div>
          </div>

          ${activeTab !== 'data' ? `
            <div class="wt-form-actions" style="margin-block-start:1.25rem;padding-block-start:0.9rem;border-block-start:1px solid var(--border);">
              <button type="submit" class="wt-btn wt-btn-primary">${escapeHtml(t.saveSettings)}</button>
              <button type="button" class="wt-btn" id="set-reset-btn">${escapeHtml(t.resetDefaults)}</button>
            </div>
          ` : ''}
        </form>
      </div>
    `;

    container.querySelectorAll('.wt-tab[data-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeTab = btn.dataset.tab;
        paint();
      });
    });

    const form = container.querySelector('#wt-settings-form');
    form?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(form);
      const next = {
        salaryType: fd.get('salaryType'),
        currency: fd.get('currency'),
        monthlySalary: fd.get('monthlySalary'),
        hourlyRate: fd.get('hourlyRate'),
        workingDaysPerMonth: fd.get('workingDaysPerMonth'),
        standardHoursPerDay: fd.get('standardHoursPerDay'),
        overtimeEnabled: form.overtimeEnabled.checked,
        overtimeMultiplier: fd.get('overtimeMultiplier'),
        weekendOvertimeMultiplier: fd.get('weekendOvertimeMultiplier'),
        monthlyHoursTarget: fd.get('monthlyHoursTarget'),
        defaultShiftStart: fd.get('defaultShiftStart'),
        defaultShiftEnd: fd.get('defaultShiftEnd'),
        breakMinutes: fd.get('breakMinutes'),
        gracePeriodMinutes: fd.get('gracePeriodMinutes'),
        weekendDays: [...form.querySelectorAll('input[name="weekendDays"]:checked')].map((el) => Number(el.value)),
        language: fd.get('language'),
        theme: fd.get('theme'),
        weekStart: Number(fd.get('weekStart')),
        notifyMissingLog: form.notifyMissingLog.checked,
        notifyHighOvertime: form.notifyHighOvertime.checked,
        notifyMonthEnd: form.notifyMonthEnd.checked,
        notifyAdvanceThreshold: Number(fd.get('notifyAdvanceThreshold')) || 50
      };
      await store.saveSettings(next);
      await store.rebuildAllMonths();
      showToast(t.settingsSaved, 'ok');
      onThemeOrLangChange();
    });

    container.querySelector('#set-reset-btn')?.addEventListener('click', async () => {
      await store.saveSettings({ ...DEFAULT_SETTINGS });
      await store.rebuildAllMonths();
      showToast(t.settingsSaved, 'ok');
      onThemeOrLangChange();
    });

    container.querySelector('#set-notif-btn')?.addEventListener('click', async () => {
      const res = await requestBrowserNotifications();
      showToast(`Notification permission: ${res}`, res === 'granted' ? 'ok' : 'warn');
      paint();
    });

    container.querySelector('#set-install-btn')?.addEventListener('click', async () => {
      await pwa.promptInstall();
      paint();
    });

    container.querySelector('#set-export-btn')?.addEventListener('click', () => {
      exportJSON(store.getExportPayload());
      showToast('JSON backup exported.', 'ok');
    });

    container.querySelector('#set-import-file')?.addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        const parsed = JSON.parse(await file.text());
        await store.importWorkspace(parsed);
        showToast('Backup imported successfully.', 'ok');
        onThemeOrLangChange();
      } catch {
        showToast('Invalid JSON backup file.', 'err');
      }
      e.target.value = '';
    });

    container.querySelector('#set-signout-btn')?.addEventListener('click', onSignOut);
  };

  paint();
}
