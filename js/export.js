import { MONTHS, MONTHS_AR } from './config.js';
import { calcSalary, effectiveHourlyRate, advanceTotal } from './utils.js';

export function exportCSV(state, mData, tx, toast) {
  const rows = [[tx('Day'), tx('Clock In'), tx('Clock Out'), tx('Hours'), `${tx('Salary')} (${state.currency})`]];
  [...mData.entries].sort((a, b) => b.day - a.day).forEach((e) => {
    rows.push([e.day, e.clockIn || '', e.clockOut || '', e.hours.toFixed(2), calcSalary(state, e.hours).toFixed(2)]);
  });
  const blob = new Blob(['\ufeff' + rows.map((r) => r.join(',')).join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `worktrack-${state.year}-${state.month + 1}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  toast('Exported CSV file');
}

export function exportXLSX(state, mData, tx, toast) {
  if (!window.XLSX) {
    toast('The Excel library did not load. Exporting CSV instead.');
    exportCSV(state, mData, tx, toast);
    return;
  }
  const cur = state.currency;
  const entries = [...mData.entries].sort((a, b) => a.day - b.day);
  const advances = [...(mData.advances || [])].sort((a, b) => a.day - b.day);
  const r2 = (n) => Number((Number(n) || 0).toFixed(2));
  const totalHours = entries.reduce((s, e) => s + e.hours, 0);
  const salary = calcSalary(state, totalHours);
  const advTotal = advanceTotal(mData);
  const monthName = `${state.lang === 'ar' ? MONTHS_AR[state.month] : MONTHS[state.month]} ${state.year}`;

  const days = [[tx('Day'), tx('Clock In'), tx('Clock Out'), tx('Hours'), `${tx('Salary')} (${cur})`]];
  entries.forEach((e) => days.push([e.day, e.clockIn || '', e.clockOut || '', r2(e.hours), r2(calcSalary(state, e.hours))]));
  days.push([]);
  days.push([tx('Total'), '', '', r2(totalHours), r2(salary)]);

  const modeLabel = state.formulaMode === 'hourly'
    ? tx('per hour')
    : (state.formulaMode === 'monthly' ? tx('Fixed monthly salary + overtime') : tx('monthly salary (÷ 26)'));

  const sum = [
    ['WorkTrack', monthName],
    [],
    [tx('Days worked'), entries.length],
    [tx('Total hours'), r2(totalHours)],
    [tx('Rate'), Number(state.rate) || 0, modeLabel],
    [tx('Hourly rate'), r2(effectiveHourlyRate(state))],
    [`${tx('Salary')} (${cur})`, r2(salary)],
    [`${tx('Advances')} (${cur})`, r2(advTotal)],
    [`${tx('Net to Receive')} (${cur})`, r2(salary - advTotal)],
    [],
    [tx('Salary advances')],
    [tx('Day'), `${tx('Amount')} (${cur})`, tx('Note')]
  ];
  advances.forEach((a) => sum.push([a.day, r2(a.amount), a.note || '']));
  if (advances.length === 0) sum.push([tx('None')]);

  const wsDays = window.XLSX.utils.aoa_to_sheet(days);
  wsDays['!cols'] = [{ wch: 8 }, { wch: 12 }, { wch: 12 }, { wch: 10 }, { wch: 16 }];
  const wsSum = window.XLSX.utils.aoa_to_sheet(sum);
  wsSum['!cols'] = [{ wch: 26 }, { wch: 18 }, { wch: 26 }];
  const wb = window.XLSX.utils.book_new();
  if (state.lang === 'ar') wb.Workbook = { Views: [{ RTL: true }] };
  window.XLSX.utils.book_append_sheet(wb, wsDays, tx('Days'));
  window.XLSX.utils.book_append_sheet(wb, wsSum, tx('Summary'));
  window.XLSX.writeFile(wb, `worktrack-${state.year}-${String(state.month + 1).padStart(2, '0')}.xlsx`);
  toast('Exported Excel file');
}
