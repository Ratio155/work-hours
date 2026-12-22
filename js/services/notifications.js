// js/services/notifications.js — Phase 8 Smart Alerts (in-app + optional Browser Notification API)
import { todayDateKey, currentMonthKey, daysRemainingInMonth, parseTimeToMinutes } from '../utils/dates.js';
import { computeMonthRollup } from '../utils/pay.js';

export function buildSmartAlerts(store, lang = 'en') {
  const alerts = [];
  const s = store.settings;
  const now = new Date();
  const todayKey = todayDateKey();
  const monthKey = currentMonthKey();
  const rollup = computeMonthRollup(monthKey, store.entries, store.advances, s, store.months[monthKey]);

  // 1. Missing today log reminder (if workday & past shift end)
  if (s.notifyMissingLog) {
    const isWeekend = (s.weekendDays || [5, 6]).includes(now.getDay());
    const hasToday = store.entries.some((e) => e.date === todayKey);
    const nowMins = now.getHours() * 60 + now.getMinutes();
    const endMins = parseTimeToMinutes(s.defaultShiftEnd || '17:00');
    if (!isWeekend && !hasToday && nowMins >= endMins) {
      alerts.push({
        id: 'missing-today',
        severity: 'warn',
        title: lang === 'ar' ? 'لم يتم تسجيل وردية اليوم' : "Today's shift isn't logged yet",
        body: lang === 'ar'
          ? `انتهى وقت الوردية (${s.defaultShiftEnd}). سجّل حضورك للحفاظ على دقة راتبك.`
          : `It's past your shift end (${s.defaultShiftEnd}). Log today to keep payroll accurate.`
      });
    }
  }

  // 2. Unsynced offline operations
  if (store.sync.pendingCount > 0) {
    alerts.push({
      id: 'pending-sync',
      severity: 'warn',
      title: lang === 'ar' ? 'تعديلات بانتظار المزامنة' : 'Pending offline changes',
      body: lang === 'ar'
        ? `هناك ${store.sync.pendingCount} عمليات محفوظة محلياً بانتظار الاتصال.`
        : `${store.sync.pendingCount} local change(s) queued for cloud sync.`
    });
  }

  // 3. High advance-to-gross ratio
  if (rollup.totalSalary > 0) {
    const advRatio = (rollup.totalAdvances / rollup.totalSalary) * 100;
    if (advRatio >= (s.notifyAdvanceThreshold || 50)) {
      alerts.push({
        id: 'high-advance',
        severity: advRatio >= 85 ? 'err' : 'warn',
        title: lang === 'ar' ? 'نسبة السلف مرتفعة' : 'High advance ratio',
        body: lang === 'ar'
          ? `السلف وصلت إلى ${advRatio.toFixed(0)}% من إجمالي راتب الشهر التقديري.`
          : `Advances have reached ${advRatio.toFixed(0)}% of estimated gross pay this month.`
      });
    }
  }

  // 4. High overtime share (> 20%)
  if (s.notifyHighOvertime && rollup.totalHours >= 16) {
    const otRatio = (rollup.totalOvertimeHours / rollup.totalHours) * 100;
    if (otRatio > 20) {
      alerts.push({
        id: 'high-ot',
        severity: 'info',
        title: lang === 'ar' ? 'نسبة عمل إضافي عالية' : 'Elevated overtime ratio',
        body: lang === 'ar'
          ? `العمل الإضافي يشكل ${otRatio.toFixed(0)}% (${rollup.totalOvertimeHours.toFixed(1)} س) هذا الشهر.`
          : `Overtime accounts for ${otRatio.toFixed(0)}% (${rollup.totalOvertimeHours.toFixed(1)}h) of your hours this month.`
      });
    }
  }

  // 5. Month-end payroll close reminder
  if (s.notifyMonthEnd) {
    const rem = daysRemainingInMonth(now);
    if (rem <= 3 && (!store.months[monthKey] || store.months[monthKey].status === 'open')) {
      alerts.push({
        id: 'month-end',
        severity: 'info',
        title: lang === 'ar' ? 'اقتراب إغلاق راتب الشهر' : 'Month-end payroll approaching',
        body: lang === 'ar'
          ? `متبقي ${rem} يوم لنهاية ${monthKey}. راجع الساعات وأغلق الشهر من صفحة الرواتب.`
          : `${rem} day(s) left in ${monthKey}. Review logs and close the month in Payroll.`
      });
    }
  }

  return alerts;
}

export async function requestBrowserNotifications() {
  if (!('Notification' in window)) return 'unsupported';
  if (Notification.permission === 'granted') return 'granted';
  return Notification.requestPermission();
}

export function maybeNotifyBrowser(alerts) {
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  const shownKey = `wt_notif_shown_${todayDateKey()}`;
  if (sessionStorage.getItem(shownKey)) return;
  const firstUrgent = alerts.find((a) => a.id === 'missing-today' || a.severity === 'err');
  if (firstUrgent) {
    new Notification(`WorkTrack — ${firstUrgent.title}`, {
      body: firstUrgent.body,
      icon: './assets/icons/icon-192.png'
    });
    sessionStorage.setItem(shownKey, '1');
  }
}
