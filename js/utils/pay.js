// js/utils/pay.js — Salary, hourly, overtime, and monthly rollup calculations
export const DEFAULT_SETTINGS = Object.freeze({
  // Salary (Monthly, Hourly & Overtime)
  salaryType: 'monthly',
  currency: 'EGP',
  monthlySalary: 6000,
  hourlyRate: 40,
  workingDaysPerMonth: 22,
  standardHoursPerDay: 8,
  overtimeEnabled: true,
  overtimeMultiplier: 1.5,
  weekendOvertimeMultiplier: 2.0,
  // Attendance defaults
  defaultShiftStart: '09:00',
  defaultShiftEnd: '17:00',
  breakMinutes: 0,
  gracePeriodMinutes: 15,
  weekendDays: [5, 6],
  // Display & locale
  language: 'en',
  theme: 'dark',
  weekStart: 6,
  // Targets & Smart notifications (Phase 8)
  monthlyHoursTarget: 176,
  notifyMissingLog: true,
  notifyHighOvertime: true,
  notifyAdvanceThreshold: 50,
  notifyMonthEnd: true
});

export const toNonNegNumber = (val, fallback = 0) => {
  const n = Number(val);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
};

export function sanitizeSettings(raw = {}) {
  return {
    salaryType: raw.salaryType === 'hourly' ? 'hourly' : 'monthly',
    currency: ['EGP', 'USD', 'SAR', 'EUR'].includes(raw.currency) ? raw.currency : 'EGP',
    monthlySalary: toNonNegNumber(raw.monthlySalary, DEFAULT_SETTINGS.monthlySalary),
    hourlyRate: toNonNegNumber(raw.hourlyRate, DEFAULT_SETTINGS.hourlyRate),
    workingDaysPerMonth: Math.max(1, Math.min(31, toNonNegNumber(raw.workingDaysPerMonth, 22))),
    standardHoursPerDay: Math.max(0.5, Math.min(24, toNonNegNumber(raw.standardHoursPerDay, 8))),
    overtimeEnabled: raw.overtimeEnabled !== false,
    overtimeMultiplier: Math.max(1, Math.min(5, toNonNegNumber(raw.overtimeMultiplier, 1.5))),
    weekendOvertimeMultiplier: Math.max(1, Math.min(5, toNonNegNumber(raw.weekendOvertimeMultiplier, 2.0))),
    defaultShiftStart: typeof raw.defaultShiftStart === 'string' && raw.defaultShiftStart ? raw.defaultShiftStart.slice(0, 5) : '09:00',
    defaultShiftEnd: typeof raw.defaultShiftEnd === 'string' && raw.defaultShiftEnd ? raw.defaultShiftEnd.slice(0, 5) : '17:00',
    breakMinutes: Math.min(240, toNonNegNumber(raw.breakMinutes, 0)),
    gracePeriodMinutes: Math.min(120, toNonNegNumber(raw.gracePeriodMinutes, 15)),
    weekendDays: Array.isArray(raw.weekendDays)
      ? [...new Set(raw.weekendDays.map(Number).filter((d) => d >= 0 && d <= 6))]
      : [5, 6],
    language: raw.language === 'ar' ? 'ar' : 'en',
    theme: ['dark', 'light', 'system'].includes(raw.theme) ? raw.theme : 'dark',
    weekStart: [0, 1, 6].includes(Number(raw.weekStart)) ? Number(raw.weekStart) : 6,
    monthlyHoursTarget: Math.max(1, Math.min(400, toNonNegNumber(raw.monthlyHoursTarget, 176))),
    notifyMissingLog: raw.notifyMissingLog !== false,
    notifyHighOvertime: raw.notifyHighOvertime !== false,
    notifyAdvanceThreshold: Math.max(10, Math.min(100, toNonNegNumber(raw.notifyAdvanceThreshold, 50))),
    notifyMonthEnd: raw.notifyMonthEnd !== false
  };
}

export function getEffectiveHourlyRate(settings) {
  if (settings.salaryType === 'hourly') return toNonNegNumber(settings.hourlyRate, 0);
  const monthlyHours = toNonNegNumber(settings.workingDaysPerMonth, 22) * toNonNegNumber(settings.standardHoursPerDay, 8);
  return monthlyHours > 0 ? toNonNegNumber(settings.monthlySalary, 0) / monthlyHours : 0;
}

export function calculateEntryPay(entry, settings) {
  const status = entry?.status || 'present';
  if (status === 'absent' || status === 'rest') {
    return { regularHours: 0, overtimeHours: 0, regularPay: 0, overtimePay: 0, grossPay: 0, isWeekend: false };
  }

  const hours = toNonNegNumber(entry?.hours, 0);
  const baseRate = getEffectiveHourlyRate(settings);
  const dateObj = entry?.date ? new Date(`${entry.date}T00:00:00`) : null;
  const isWeekend = dateObj ? (settings.weekendDays || [5, 6]).includes(dateObj.getDay()) : false;

  if (hours === 0) {
    return { regularHours: 0, overtimeHours: 0, regularPay: 0, overtimePay: 0, grossPay: 0, isWeekend };
  }

  if (isWeekend && settings.overtimeEnabled) {
    const otPay = hours * baseRate * settings.weekendOvertimeMultiplier;
    return { regularHours: 0, overtimeHours: hours, regularPay: 0, overtimePay: otPay, grossPay: otPay, isWeekend: true };
  }

  const regularHours = settings.overtimeEnabled ? Math.min(hours, settings.standardHoursPerDay) : hours;
  const overtimeHours = settings.overtimeEnabled ? Math.max(0, hours - settings.standardHoursPerDay) : 0;
  const regularPay = regularHours * baseRate;
  const overtimePay = overtimeHours * baseRate * settings.overtimeMultiplier;
  return {
    regularHours,
    overtimeHours,
    regularPay,
    overtimePay,
    grossPay: regularPay + overtimePay,
    isWeekend
  };
}

export function computeMonthRollup(monthKey, entries = [], advances = [], settings = DEFAULT_SETTINGS, existingMonth = null) {
  let workedDays = 0;
  let absentDays = 0;
  let leaveDays = 0;
  let holidayDays = 0;
  let totalHours = 0;
  let totalRegularHours = 0;
  let totalOvertimeHours = 0;
  let totalRegularPay = 0;
  let totalOvertimePay = 0;
  let totalSalary = 0;

  for (const e of entries) {
    if (typeof e?.date !== 'string' || !e.date.startsWith(monthKey)) continue;
    if (e.status === 'present') workedDays += 1;
    else if (e.status === 'absent') absentDays += 1;
    else if (e.status === 'leave' || e.status === 'sick') leaveDays += 1;
    else if (e.status === 'holiday') holidayDays += 1;

    totalHours += toNonNegNumber(e.hours, 0);
    const pay = calculateEntryPay(e, settings);
    totalRegularHours += pay.regularHours;
    totalOvertimeHours += pay.overtimeHours;
    totalRegularPay += pay.regularPay;
    totalOvertimePay += pay.overtimePay;
    totalSalary += pay.grossPay;
  }

  const totalAdvances = advances
    .filter((a) => typeof a?.date === 'string' && a.date.startsWith(monthKey))
    .reduce((sum, a) => sum + toNonNegNumber(a.amount, 0), 0);

  const round2 = (n) => Math.round(n * 100) / 100;
  const status = ['open', 'closed', 'paid'].includes(existingMonth?.status) ? existingMonth.status : 'open';

  return {
    workedDays,
    absentDays,
    leaveDays,
    holidayDays,
    totalHours: round2(totalHours),
    totalRegularHours: round2(totalRegularHours),
    totalOvertimeHours: round2(totalOvertimeHours),
    totalRegularPay: round2(totalRegularPay),
    totalOvertimePay: round2(totalOvertimePay),
    totalSalary: round2(totalSalary),
    totalAdvances: round2(totalAdvances),
    netPay: round2(totalSalary - totalAdvances),
    status,
    closedAt: existingMonth?.closedAt ?? null,
    updatedAt: Date.now()
  };
}

export function computeAllTimeStats(entries = [], advances = [], settings = DEFAULT_SETTINGS) {
  let totalHours = 0;
  let totalOvertime = 0;
  let grossEarnings = 0;
  const activeMonths = new Set();

  for (const e of entries) {
    totalHours += toNonNegNumber(e?.hours, 0);
    const pay = calculateEntryPay(e, settings);
    totalOvertime += pay.overtimeHours;
    grossEarnings += pay.grossPay;
    if (typeof e?.date === 'string' && e.date.length >= 7) activeMonths.add(e.date.slice(0, 7));
  }

  const totalAdvances = advances.reduce((sum, a) => sum + toNonNegNumber(a?.amount, 0), 0);
  return {
    loggedDays: entries.length,
    totalHours: Math.round(totalHours * 100) / 100,
    totalOvertime: Math.round(totalOvertime * 100) / 100,
    grossEarnings: Math.round(grossEarnings * 100) / 100,
    totalAdvances: Math.round(totalAdvances * 100) / 100,
    netEarnings: Math.round((grossEarnings - totalAdvances) * 100) / 100,
    activeMonths: activeMonths.size
  };
}
