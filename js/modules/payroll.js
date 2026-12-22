// js/modules/payroll.js — Phase 5 Financial Reporting, Advances CRUD, Payslip PDF/Print & CSV Export
import { escapeHtml, fmtMoney, fmtHours, showToast, ICONS } from '../utils/dom.js';
import { todayDateKey, formatMonthLabel } from '../utils/dates.js';
import { computeMonthRollup } from '../utils/pay.js';
import { exportCSV } from '../services/export.js';

function openPayslipModal(monthKey, store, t) {
  const s = store.settings;
  const rollup = computeMonthRollup(monthKey, store.entries, store.advances, s, store.months[monthKey]);
  const monthAdvs = store.advances.filter((a) => a.date?.startsWith(monthKey));
  const statusLabel = t[`status${rollup.status[0].toUpperCase()}${rollup.status.slice(1)}`] || rollup.status;

  const backdrop = document.createElement('div');
  backdrop.className = 'wt-modal-backdrop';
  backdrop.innerHTML = `
    <div class="wt-modal wt-modal-lg" role="dialog" aria-modal="true">
      <div class="wt-modal-head wt-no-print">
        <h3>${escapeHtml(t.payslipTitle)} — ${escapeHtml(formatMonthLabel(monthKey, s.language))}</h3>
        <button type="button" class="wt-btn wt-btn-sm" id="ps-close">✕</button>
      </div>

      <div class="wt-payslip">
        <div class="wt-payslip-head">
          <div>
            <h2 style="font-size:1.25rem;">WorkTrack — ${escapeHtml(t.payslipTitle)}</h2>
            <p class="wt-muted">${escapeHtml(store.profile?.displayName || 'Employee')} · ${escapeHtml(formatMonthLabel(monthKey, s.language))}</p>
          </div>
          <span class="wt-pill ${rollup.status === 'paid' ? 'is-ok' : rollup.status === 'closed' ? 'is-accent' : 'is-warn'}">${escapeHtml(statusLabel)}</span>
        </div>

        <div class="wt-payslip-row"><span>${escapeHtml(t.summaryWorked)}</span><strong class="wt-num">${rollup.workedDays}</strong></div>
        <div class="wt-payslip-row"><span>${escapeHtml(t.summaryAbsent)} / ${escapeHtml(t.summaryLeave)}</span><strong class="wt-num">${rollup.absentDays} / ${rollup.leaveDays}</strong></div>
        <div class="wt-payslip-row"><span>${escapeHtml(t.summaryHours)}</span><strong class="wt-num">${fmtHours(rollup.totalHours)} (${fmtHours(rollup.totalRegularHours)} + ${fmtHours(rollup.totalOvertimeHours)} ${escapeHtml(t.legendOt)})</strong></div>
        <div class="wt-payslip-row"><span>${escapeHtml(t.regularPay)}</span><strong class="wt-num">${escapeHtml(fmtMoney(rollup.totalRegularPay, s.currency))}</strong></div>
        <div class="wt-payslip-row"><span>${escapeHtml(t.overtimePay)}</span><strong class="wt-num">${escapeHtml(fmtMoney(rollup.totalOvertimePay, s.currency))}</strong></div>
        <div class="wt-payslip-row"><span><strong>${escapeHtml(t.summaryGross)}</strong></span><strong class="wt-num">${escapeHtml(fmtMoney(rollup.totalSalary, s.currency))}</strong></div>

        ${monthAdvs.length ? `
          <div style="margin-block:0.75rem 0.25rem;font-weight:600;font-size:0.85rem;color:var(--muted);">${escapeHtml(t.advancesTitle)}</div>
          ${monthAdvs.map((a) => `
            <div class="wt-payslip-row">
              <span>${escapeHtml(a.date)} — ${escapeHtml(a.reason || a.category)}</span>
              <span class="wt-num wt-neg">−${escapeHtml(fmtMoney(a.amount, s.currency))}</span>
            </div>
          `).join('')}
        ` : ''}

        <div class="wt-payslip-row"><span>${escapeHtml(t.totalAdvances)}</span><strong class="wt-num wt-neg">−${escapeHtml(fmtMoney(rollup.totalAdvances, s.currency))}</strong></div>
        <div class="wt-payslip-total">
          <span>${escapeHtml(t.netPayable)}</span>
          <span class="wt-num ${rollup.netPay < 0 ? 'wt-neg' : 'wt-pos'}">${escapeHtml(fmtMoney(rollup.netPay, s.currency))}</span>
        </div>
      </div>

      <div class="wt-form-actions wt-no-print" style="justify-content:flex-end;margin-block-start:1rem;">
        <button type="button" class="wt-btn" id="ps-close-2">${escapeHtml(t.cancel)}</button>
        <button type="button" class="wt-btn wt-btn-primary" id="ps-print">${escapeHtml(t.printPayslip)}</button>
      </div>
    </div>
  `;

  document.body.appendChild(backdrop);
  const close = () => backdrop.remove();
  backdrop.addEventListener('click', (e) => { if (e.target === backdrop) close(); });
  backdrop.querySelector('#ps-close').addEventListener('click', close);
  backdrop.querySelector('#ps-close-2').addEventListener('click', close);
  backdrop.querySelector('#ps-print').addEventListener('click', () => window.print());
}

export function renderPayroll(container, { store, t }) {
  const s = store.settings;
  let editingAdvId = null;

  const paint = () => {
    const monthKeys = new Set(Object.keys(store.months));
    for (const e of store.entries) if (e.date?.length >= 7) monthKeys.add(e.date.slice(0, 7));
    for (const a of store.advances) if (a.date?.length >= 7) monthKeys.add(a.date.slice(0, 7));
    const sortedMonths = [...monthKeys].filter((k) => /^[0-9]{4}-[0-9]{2}$/.test(k)).sort().reverse();
    const editingAdv = editingAdvId ? store.advances.find((a) => a.id === editingAdvId) : null;

    container.innerHTML = `
      <div class="wt-card">
        <div class="wt-card-head">
          <h2>${escapeHtml(t.payrollTitle)}</h2>
          <div style="display:flex;flex-wrap:wrap;gap:0.45rem;">
            <button type="button" class="wt-btn wt-btn-sm" id="exp-entries">${ICONS.download} ${escapeHtml(t.exportEntriesCsv)}</button>
            <button type="button" class="wt-btn wt-btn-sm" id="exp-adv">${ICONS.download} ${escapeHtml(t.exportAdvancesCsv)}</button>
            <button type="button" class="wt-btn wt-btn-sm wt-btn-primary" id="exp-payroll">${ICONS.download} ${escapeHtml(t.exportPayrollCsv)}</button>
          </div>
        </div>
      </div>

      <div class="wt-card">
        <div class="wt-card-head"><h3>${escapeHtml(t.advancesTitle)}</h3></div>
        <form id="adv-form">
          <div class="wt-form-grid">
            <label class="wt-field">
              <span>${escapeHtml(t.amount)} (${escapeHtml(s.currency)})</span>
              <input type="number" name="amount" min="0" step="0.01" required value="${editingAdv ? editingAdv.amount : ''}" />
            </label>
            <label class="wt-field">
              <span>${escapeHtml(t.date)}</span>
              <input type="date" name="date" required value="${escapeHtml(editingAdv?.date || todayDateKey())}" />
            </label>
            <label class="wt-field">
              <span>${escapeHtml(t.category)}</span>
              <select name="category">
                <option value="advance" ${editingAdv?.category === 'advance' ? 'selected' : ''}>${escapeHtml(t.catAdvance)}</option>
                <option value="deduction" ${editingAdv?.category === 'deduction' ? 'selected' : ''}>${escapeHtml(t.catDeduction)}</option>
                <option value="bonus" ${editingAdv?.category === 'bonus' ? 'selected' : ''}>${escapeHtml(t.catBonus)}</option>
              </select>
            </label>
            <label class="wt-field">
              <span>${escapeHtml(t.reason)}</span>
              <input type="text" name="reason" maxlength="300" value="${escapeHtml(editingAdv?.reason || '')}" />
            </label>
          </div>
          <div class="wt-form-actions">
            <button type="submit" class="wt-btn wt-btn-primary">${escapeHtml(t.saveAdvance)}</button>
            ${editingAdv ? `<button type="button" class="wt-btn" id="adv-cancel-edit">${escapeHtml(t.cancel)}</button>` : ''}
          </div>
        </form>

        ${store.advances.length ? `
          <div class="wt-table-wrap" style="margin-block-start:1rem;">
            <table class="wt-table">
              <thead>
                <tr>
                  <th>${escapeHtml(t.date)}</th>
                  <th>${escapeHtml(t.category)}</th>
                  <th>${escapeHtml(t.reason)}</th>
                  <th>${escapeHtml(t.amount)}</th>
                  <th>${escapeHtml(t.actionsCol)}</th>
                </tr>
              </thead>
              <tbody>
                ${store.advances.map((a) => `
                  <tr>
                    <td class="wt-num">${escapeHtml(a.date)}</td>
                    <td><span class="wt-pill">${escapeHtml(a.category === 'deduction' ? t.catDeduction : a.category === 'bonus' ? t.catBonus : t.catAdvance)}</span></td>
                    <td>${escapeHtml(a.reason || '—')}</td>
                    <td class="wt-num wt-neg">−${escapeHtml(fmtMoney(a.amount, s.currency))}</td>
                    <td>
                      <button type="button" class="wt-btn wt-btn-sm" data-edit-adv="${escapeHtml(a.id)}">✎</button>
                      <button type="button" class="wt-btn wt-btn-sm wt-btn-danger" data-del-adv="${escapeHtml(a.id)}">✕</button>
                    </td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        ` : `<div class="wt-empty">${escapeHtml(t.noAdvancesYet)}</div>`}
      </div>

      <div class="wt-card">
        <div class="wt-card-head"><h3>${escapeHtml(t.historyTitle)}</h3></div>
        ${sortedMonths.length ? `
          <div class="wt-table-wrap">
            <table class="wt-table">
              <thead>
                <tr>
                  <th>${escapeHtml(t.monthCol)}</th>
                  <th>${escapeHtml(t.daysCol)}</th>
                  <th>${escapeHtml(t.hoursCol)}</th>
                  <th>${escapeHtml(t.otCol)}</th>
                  <th>${escapeHtml(t.grossCol)}</th>
                  <th>${escapeHtml(t.advCol)}</th>
                  <th>${escapeHtml(t.netCol)}</th>
                  <th>${escapeHtml(t.statusCol)}</th>
                  <th>${escapeHtml(t.actionsCol)}</th>
                </tr>
              </thead>
              <tbody>
                ${sortedMonths.map((mk) => {
                  const r = computeMonthRollup(mk, store.entries, store.advances, s, store.months[mk]);
                  const stLbl = t[`status${r.status[0].toUpperCase()}${r.status.slice(1)}`] || r.status;
                  return `
                    <tr>
                      <td><strong>${escapeHtml(formatMonthLabel(mk, s.language, 'short'))}</strong><div class="wt-muted wt-num" style="font-size:0.74rem;">${mk}</div></td>
                      <td class="wt-num">${r.workedDays}</td>
                      <td class="wt-num">${fmtHours(r.totalHours)}</td>
                      <td class="wt-num">${fmtHours(r.totalOvertimeHours)}</td>
                      <td class="wt-num">${escapeHtml(fmtMoney(r.totalSalary, s.currency))}</td>
                      <td class="wt-num wt-neg">−${escapeHtml(fmtMoney(r.totalAdvances, s.currency))}</td>
                      <td class="wt-num ${r.netPay < 0 ? 'wt-neg' : 'wt-pos'}"><strong>${escapeHtml(fmtMoney(r.netPay, s.currency))}</strong></td>
                      <td><span class="wt-pill ${r.status === 'paid' ? 'is-ok' : r.status === 'closed' ? 'is-accent' : 'is-warn'}">${escapeHtml(stLbl)}</span></td>
                      <td style="display:flex;gap:0.35rem;">
                        <button type="button" class="wt-btn wt-btn-sm" data-payslip="${mk}">${escapeHtml(t.viewPayslip)}</button>
                        ${r.status === 'open' ? `<button type="button" class="wt-btn wt-btn-sm" data-month-status="${mk}:closed">${escapeHtml(t.closeMonth)}</button>` : ''}
                        ${r.status === 'closed' ? `<button type="button" class="wt-btn wt-btn-sm wt-btn-ok" data-month-status="${mk}:paid">${escapeHtml(t.markPaid)}</button>` : ''}
                        ${r.status !== 'open' ? `<button type="button" class="wt-btn wt-btn-sm" data-month-status="${mk}:open">${escapeHtml(t.reopenMonth)}</button>` : ''}
                      </td>
                    </tr>
                  `;
                }).join('')}
              </tbody>
            </table>
          </div>
        ` : `<div class="wt-empty">${escapeHtml(t.noPayrollHistory)}</div>`}
      </div>
    `;

    container.querySelector('#adv-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.currentTarget);
      await store.saveAdvance({
        amount: fd.get('amount'),
        date: fd.get('date'),
        category: fd.get('category'),
        reason: fd.get('reason')
      }, editingAdv);
      editingAdvId = null;
      showToast(t.savedMsg, 'ok');
      paint();
    });

    container.querySelector('#adv-cancel-edit')?.addEventListener('click', () => {
      editingAdvId = null;
      paint();
    });

    container.querySelectorAll('[data-edit-adv]').forEach((btn) => {
      btn.addEventListener('click', () => {
        editingAdvId = btn.dataset.editAdv;
        paint();
      });
    });

    container.querySelectorAll('[data-del-adv]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        await store.deleteAdvance(btn.dataset.delAdv);
        showToast(t.deletedMsg, 'warn');
        paint();
      });
    });

    container.querySelectorAll('[data-payslip]').forEach((btn) => {
      btn.addEventListener('click', () => openPayslipModal(btn.dataset.payslip, store, t));
    });

    container.querySelectorAll('[data-month-status]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const [mk, st] = btn.dataset.monthStatus.split(':');
        await store.rebuildMonth(mk, st);
        showToast(`${mk} → ${st}`, 'ok');
        paint();
      });
    });

    container.querySelector('#exp-entries')?.addEventListener('click', () => {
      exportCSV(
        `worktrack-entries-${todayDateKey()}.csv`,
        ['Date', 'Status', 'Start', 'End', 'BreakMin', 'Hours', 'RegularHours', 'OvertimeHours', 'Notes'],
        store.entries.map((e) => [e.date, e.status, e.shiftStart || '', e.shiftEnd || '', e.breakMinutes || 0, e.hours, e.regularHours || 0, e.overtimeHours || 0, e.notes || ''])
      );
    });
    container.querySelector('#exp-adv')?.addEventListener('click', () => {
      exportCSV(
        `worktrack-advances-${todayDateKey()}.csv`,
        ['Date', 'Category', 'Amount', 'Currency', 'Reason'],
        store.advances.map((a) => [a.date, a.category, a.amount, s.currency, a.reason || ''])
      );
    });
    container.querySelector('#exp-payroll')?.addEventListener('click', () => {
      exportCSV(
        `worktrack-payroll-${todayDateKey()}.csv`,
        ['Month', 'WorkedDays', 'AbsentDays', 'LeaveDays', 'Hours', 'OvertimeHours', 'Gross', 'Advances', 'NetPay', 'Currency', 'Status'],
        sortedMonths.map((mk) => {
          const r = computeMonthRollup(mk, store.entries, store.advances, s, store.months[mk]);
          return [mk, r.workedDays, r.absentDays, r.leaveDays, r.totalHours, r.totalOvertimeHours, r.totalSalary, r.totalAdvances, r.netPay, s.currency, r.status];
        })
      );
    });
  };

  paint();
}
