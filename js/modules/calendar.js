// js/modules/calendar.js — Phase 4 Interactive Attendance Calendar + Shift/OT Modal
import { escapeHtml, fmtMoney, fmtHours, showToast } from '../utils/dom.js';
import { toDateKey, todayDateKey, currentMonthKey, parseMonthKey, shiftMonthKey, formatMonthLabel, calcHoursFromShift } from '../utils/dates.js';
import { calculateEntryPay, computeMonthRollup } from '../utils/pay.js';

const ZERO_HOUR_STATUSES = new Set(['absent', 'rest']);
let activeMonthKey = currentMonthKey();

export function openDayModal({ dateKey, store, t, onAfterChange }) {
  const settings = store.settings;
  const existing = store.entries.find((e) => e.date === dateKey) || null;
  const initStatus = existing?.status || 'present';
  const initStart = existing?.shiftStart || settings.defaultShiftStart || '09:00';
  const initEnd = existing?.shiftEnd || settings.defaultShiftEnd || '17:00';
  const initBreak = existing?.breakMinutes ?? settings.breakMinutes ?? 0;
  const initHours = existing ? existing.hours : calcHoursFromShift(initStart, initEnd, initBreak);

  const backdrop = document.createElement('div');
  backdrop.className = 'wt-modal-backdrop';
  backdrop.innerHTML = `
    <div class="wt-modal" role="dialog" aria-modal="true">
      <div class="wt-modal-head">
        <h3>${escapeHtml(dateKey)}</h3>
        <button type="button" class="wt-btn wt-btn-sm" id="dm-close">✕</button>
      </div>
      <form id="dm-form">
        <label class="wt-field" style="margin-block-end:0.75rem;">
          <span>${escapeHtml(t.statusLabel)}</span>
          <select name="status">
            ${Object.entries(t.statusOptions).map(([val, lbl]) =>
              `<option value="${val}" ${val === initStatus ? 'selected' : ''}>${escapeHtml(lbl)}</option>`
            ).join('')}
          </select>
        </label>

        <div class="wt-form-grid" id="dm-time-fields">
          <label class="wt-field"><span>${escapeHtml(t.shiftStart)}</span><input type="time" name="shiftStart" value="${escapeHtml(initStart)}" /></label>
          <label class="wt-field"><span>${escapeHtml(t.shiftEnd)}</span><input type="time" name="shiftEnd" value="${escapeHtml(initEnd)}" /></label>
          <label class="wt-field"><span>${escapeHtml(t.breakMinutes)}</span><input type="number" name="breakMinutes" min="0" max="240" value="${initBreak}" /></label>
          <label class="wt-field"><span>${escapeHtml(t.hours)}</span><input type="number" name="hours" step="0.25" min="0" max="24" value="${initHours}" /></label>
        </div>
        <p class="wt-hint">${escapeHtml(t.autoCalcHint)}</p>

        <label class="wt-field" style="margin-block-end:0.85rem;">
          <span>${escapeHtml(t.notes)}</span>
          <textarea name="notes" rows="2" maxlength="500" placeholder="${escapeHtml(t.notesPlaceholder)}">${escapeHtml(existing?.notes || '')}</textarea>
        </label>

        <div class="wt-stat-card is-accent" style="margin-block-end:0.9rem;">
          <span>${escapeHtml(t.estPay)}</span>
          <strong id="dm-pay-preview" class="wt-num">0</strong>
        </div>

        <div class="wt-form-actions" style="justify-content:space-between;">
          <div>
            ${existing ? `<button type="button" class="wt-btn wt-btn-danger" id="dm-delete">${escapeHtml(t.deleteEntry)}</button>` : ''}
          </div>
          <div style="display:flex;gap:0.5rem;">
            <button type="button" class="wt-btn" id="dm-cancel">${escapeHtml(t.cancel)}</button>
            <button type="submit" class="wt-btn wt-btn-primary">${escapeHtml(t.saveEntry)}</button>
          </div>
        </div>
      </form>
    </div>
  `;

  document.body.appendChild(backdrop);
  const close = () => backdrop.remove();
  backdrop.addEventListener('click', (e) => { if (e.target === backdrop) close(); });
  backdrop.querySelector('#dm-close').addEventListener('click', close);
  backdrop.querySelector('#dm-cancel').addEventListener('click', close);

  const form = backdrop.querySelector('#dm-form');
  const timeWrap = backdrop.querySelector('#dm-time-fields');
  const payEl = backdrop.querySelector('#dm-pay-preview');

  const updatePreview = (recalc = false) => {
    const status = form.status.value;
    const hideTimes = ZERO_HOUR_STATUSES.has(status);
    timeWrap.hidden = hideTimes;
    if (recalc && !hideTimes) {
      form.hours.value = calcHoursFromShift(form.shiftStart.value, form.shiftEnd.value, form.breakMinutes.value);
    }
    const hrs = hideTimes ? 0 : Math.max(0, Number(form.hours.value) || 0);
    const pay = calculateEntryPay({ date: dateKey, status, hours: hrs }, settings);
    const otTag = pay.overtimeHours > 0 ? ` (${t.legendOt}: ${pay.overtimeHours.toFixed(1)}h)` : '';
    payEl.textContent = `${fmtMoney(pay.grossPay, settings.currency)}${otTag}`;
  };

  form.status.addEventListener('change', () => updatePreview(false));
  form.shiftStart.addEventListener('change', () => updatePreview(true));
  form.shiftEnd.addEventListener('change', () => updatePreview(true));
  form.breakMinutes.addEventListener('input', () => updatePreview(true));
  form.hours.addEventListener('input', () => updatePreview(false));
  updatePreview(false);

  backdrop.querySelector('#dm-delete')?.addEventListener('click', async () => {
    await store.deleteEntry(existing.id);
    showToast(t.deletedMsg, 'warn');
    close();
    if (onAfterChange) onAfterChange();
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const status = form.status.value;
    await store.saveEntry({
      date: dateKey,
      status,
      shiftStart: ZERO_HOUR_STATUSES.has(status) ? '' : form.shiftStart.value,
      shiftEnd: ZERO_HOUR_STATUSES.has(status) ? '' : form.shiftEnd.value,
      breakMinutes: ZERO_HOUR_STATUSES.has(status) ? 0 : Number(form.breakMinutes.value) || 0,
      hours: ZERO_HOUR_STATUSES.has(status) ? 0 : Number(form.hours.value) || 0,
      notes: form.notes.value
    }, existing);
    showToast(t.savedMsg, 'ok');
    close();
    if (onAfterChange) onAfterChange();
  });
}

export function renderCalendar(container, { store, t, onOpenDayModal }) {
  const settings = store.settings;
  const lang = settings.language;
  const { year, monthIndex } = parseMonthKey(activeMonthKey);
  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
  const weekStart = [0, 1, 6].includes(Number(settings.weekStart)) ? Number(settings.weekStart) : 6;
  const weekendSet = new Set(settings.weekendDays || [5, 6]);
  const firstDow = new Date(year, monthIndex, 1).getDay();
  const leadBlanks = (firstDow - weekStart + 7) % 7;
  const todayKey = todayDateKey();

  const entryMap = new Map();
  for (const e of store.entries) {
    if (e.date?.startsWith(activeMonthKey)) entryMap.set(e.date, e);
  }

  const rollup = computeMonthRollup(activeMonthKey, store.entries, store.advances, settings, store.months[activeMonthKey]);
  const orderedDays = Array.from({ length: 7 }, (_, i) => t.days[(weekStart + i) % 7]);

  const cellsHtml = [];
  for (let i = 0; i < leadBlanks; i += 1) cellsHtml.push('<div class="wt-cal-cell is-blank"></div>');
  for (let day = 1; day <= daysInMonth; day += 1) {
    const dk = toDateKey(year, monthIndex, day);
    const dow = new Date(year, monthIndex, day).getDay();
    const entry = entryMap.get(dk);
    const isToday = dk === todayKey;
    const isWeekend = weekendSet.has(dow);
    const pay = entry ? calculateEntryPay(entry, settings) : null;
    const cls = [
      'wt-cal-cell',
      isToday ? 'is-today' : '',
      isWeekend && !entry ? 'is-weekend' : '',
      entry ? `status-${entry.status}` : ''
    ].filter(Boolean).join(' ');

    cellsHtml.push(`
      <button type="button" class="${cls}" data-date="${dk}">
        <div class="wt-cal-day-top">
          <span class="wt-cal-day-num">${day}</span>
          ${pay?.overtimeHours > 0 ? `<span class="wt-cal-ot">${escapeHtml(t.legendOt)}</span>` : ''}
        </div>
        ${entry ? `
          <span class="wt-cal-badge">${escapeHtml(t.statusOptions[entry.status] || entry.status)}</span>
          ${entry.hours > 0 ? `<span class="wt-cal-hours">${fmtHours(entry.hours)}</span>` : ''}
        ` : (isWeekend ? `<span class="wt-cal-weekend">${escapeHtml(t.weekendTag)}</span>` : '')}
      </button>
    `);
  }

  container.innerHTML = `
    <div class="wt-card">
      <div class="wt-card-head">
        <h2>${escapeHtml(t.calTitle)}</h2>
        <div class="wt-cal-nav">
          <button type="button" class="wt-btn wt-btn-sm" id="cal-prev">‹ ${escapeHtml(t.prevMonth)}</button>
          <strong class="wt-cal-month-label">${escapeHtml(formatMonthLabel(activeMonthKey, lang))}</strong>
          <button type="button" class="wt-btn wt-btn-sm" id="cal-next">${escapeHtml(t.nextMonth)} ›</button>
          <button type="button" class="wt-btn wt-btn-sm wt-btn-primary" id="cal-today">${escapeHtml(t.today)}</button>
        </div>
      </div>

      <div class="wt-stats-grid">
        <div class="wt-stat-card"><span>${escapeHtml(t.summaryWorked)}</span><strong class="wt-num">${rollup.workedDays}</strong></div>
        <div class="wt-stat-card"><span>${escapeHtml(t.summaryAbsent)}</span><strong class="wt-num">${rollup.absentDays}</strong></div>
        <div class="wt-stat-card"><span>${escapeHtml(t.summaryLeave)}</span><strong class="wt-num">${rollup.leaveDays}</strong></div>
        <div class="wt-stat-card"><span>${escapeHtml(t.summaryHours)}</span><strong class="wt-num">${fmtHours(rollup.totalHours)}</strong></div>
        <div class="wt-stat-card"><span>${escapeHtml(t.summaryOvertime)}</span><strong class="wt-num">${fmtHours(rollup.totalOvertimeHours)}</strong></div>
        <div class="wt-stat-card"><span>${escapeHtml(t.summaryGross)}</span><strong class="wt-num">${escapeHtml(fmtMoney(rollup.totalSalary, settings.currency))}</strong></div>
        <div class="wt-stat-card is-accent"><span>${escapeHtml(t.summaryNet)}</span><strong class="wt-num">${escapeHtml(fmtMoney(rollup.netPay, settings.currency))}</strong></div>
      </div>

      <div class="wt-cal-legend">
        ${Object.entries(t.statusOptions).map(([k, lbl]) =>
          `<span class="wt-legend-item"><i class="wt-dot status-${k}"></i>${escapeHtml(lbl)}</span>`
        ).join('')}
      </div>

      <div class="wt-cal-grid wt-cal-weekdays">
        ${orderedDays.map((d) => `<div class="wt-cal-weekday">${escapeHtml(d)}</div>`).join('')}
      </div>
      <div class="wt-cal-grid">
        ${cellsHtml.join('')}
      </div>
      <p class="wt-hint">${escapeHtml(t.emptyDayHint)}</p>
    </div>
  `;

  container.querySelector('#cal-prev')?.addEventListener('click', () => {
    activeMonthKey = shiftMonthKey(activeMonthKey, -1);
    renderCalendar(container, { store, t, onOpenDayModal });
  });
  container.querySelector('#cal-next')?.addEventListener('click', () => {
    activeMonthKey = shiftMonthKey(activeMonthKey, 1);
    renderCalendar(container, { store, t, onOpenDayModal });
  });
  container.querySelector('#cal-today')?.addEventListener('click', () => {
    activeMonthKey = currentMonthKey();
    renderCalendar(container, { store, t, onOpenDayModal });
  });
  container.querySelectorAll('.wt-cal-cell[data-date]').forEach((cell) => {
    cell.addEventListener('click', () => onOpenDayModal(cell.dataset.date));
  });
}
