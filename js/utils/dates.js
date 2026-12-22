// js/utils/dates.js — Date formatting & shift duration helpers
export function toDateKey(year, monthIndex, day) {
  return `${year}-${String(monthIndex + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function todayDateKey() {
  const d = new Date();
  return toDateKey(d.getFullYear(), d.getMonth(), d.getDate());
}

export function toMonthKey(year, monthIndex) {
  return `${year}-${String(monthIndex + 1).padStart(2, '0')}`;
}

export function currentMonthKey() {
  const d = new Date();
  return toMonthKey(d.getFullYear(), d.getMonth());
}

export function parseMonthKey(monthKey) {
  const [y, m] = String(monthKey || currentMonthKey()).split('-').map(Number);
  return { year: y || new Date().getFullYear(), monthIndex: (m || 1) - 1 };
}

export function shiftMonthKey(monthKey, delta) {
  const { year, monthIndex } = parseMonthKey(monthKey);
  const d = new Date(year, monthIndex + delta, 1);
  return toMonthKey(d.getFullYear(), d.getMonth());
}

export function lastNMonthKeys(count, endMonthKey = currentMonthKey()) {
  const out = [];
  for (let i = count - 1; i >= 0; i -= 1) {
    out.push(shiftMonthKey(endMonthKey, -i));
  }
  return out;
}

export function formatMonthLabel(monthKey, lang = 'en', style = 'long') {
  const { year, monthIndex } = parseMonthKey(monthKey);
  return new Intl.DateTimeFormat(lang === 'ar' ? 'ar-EG' : 'en-US', {
    month: style,
    year: 'numeric'
  }).format(new Date(year, monthIndex, 1));
}

export function calcHoursFromShift(start, end, breakMinutes = 0) {
  if (!start || !end) return 0;
  const [sh, sm] = String(start).split(':').map(Number);
  const [eh, em] = String(end).split(':').map(Number);
  if ([sh, sm, eh, em].some((n) => !Number.isFinite(n))) return 0;
  let diff = (eh * 60 + em) - (sh * 60 + sm);
  if (diff < 0) diff += 1440; // overnight shift support
  const net = Math.max(0, diff - Math.max(0, Number(breakMinutes) || 0));
  return Math.round((net / 60) * 100) / 100;
}

export function daysRemainingInMonth(dateObj = new Date()) {
  const total = new Date(dateObj.getFullYear(), dateObj.getMonth() + 1, 0).getDate();
  return total - dateObj.getDate();
}

export function parseTimeToMinutes(hhmm) {
  if (!hhmm || !hhmm.includes(':')) return 0;
  const [h, m] = hhmm.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}
