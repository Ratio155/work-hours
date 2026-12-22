// js/modules/analytics.js — Phase 8 Dependency-Free Responsive SVG Charts & Productivity Insights
import { escapeHtml, fmtMoney, fmtHours } from '../utils/dom.js';
import { currentMonthKey, lastNMonthKeys, formatMonthLabel } from '../utils/dates.js';
import { computeMonthRollup } from '../utils/pay.js';

function buildGroupedBarSvg(monthsData) {
  const W = 580, H = 220, padL = 48, padR = 14, padT = 16, padB = 34;
  const chartW = W - padL - padR;
  const chartH = H - padT - padB;
  const maxVal = Math.max(100, ...monthsData.flatMap((m) => [m.gross, m.adv, Math.max(0, m.net)]));
  const groupW = chartW / monthsData.length;
  const barW = Math.min(18, (groupW - 14) / 3);

  const gridLines = [0, 0.25, 0.5, 0.75, 1].map((frac) => {
    const y = padT + chartH * (1 - frac);
    const val = Math.round(maxVal * frac);
    return `<line x1="${padL}" y1="${y}" x2="${W - padR}" y2="${y}" stroke="var(--border)" stroke-dasharray="3,3"/>
            <text x="${padL - 6}" y="${y + 4}" text-anchor="end" fill="var(--muted)" font-size="10">${val}</text>`;
  }).join('');

  const bars = monthsData.map((m, i) => {
    const gx = padL + i * groupW + (groupW - barW * 3 - 4) / 2;
    const hGross = (m.gross / maxVal) * chartH;
    const hAdv = (m.adv / maxVal) * chartH;
    const hNet = (Math.max(0, m.net) / maxVal) * chartH;
    const labelX = padL + i * groupW + groupW / 2;
    return `
      <rect x="${gx}" y="${padT + chartH - hGross}" width="${barW}" height="${Math.max(0, hGross)}" rx="3" fill="#3b82f6"><title>${escapeHtml(m.label)}: ${m.gross.toFixed(0)}</title></rect>
      <rect x="${gx + barW + 2}" y="${padT + chartH - hAdv}" width="${barW}" height="${Math.max(0, hAdv)}" rx="3" fill="#f59e0b"><title>${escapeHtml(m.label)}: ${m.adv.toFixed(0)}</title></rect>
      <rect x="${gx + (barW + 2) * 2}" y="${padT + chartH - hNet}" width="${barW}" height="${Math.max(0, hNet)}" rx="3" fill="#22c55e"><title>${escapeHtml(m.label)}: ${m.net.toFixed(0)}</title></rect>
      <text x="${labelX}" y="${H - 10}" text-anchor="middle" fill="var(--muted)" font-size="10">${escapeHtml(m.label)}</text>
    `;
  }).join('');

  return `<svg class="wt-chart-svg" viewBox="0 0 ${W} ${H}">${gridLines}${bars}</svg>`;
}

function buildWeeklyHoursSvg(weeks) {
  const W = 580, H = 210, padL = 42, padR = 16, padT = 18, padB = 34;
  const chartW = W - padL - padR;
  const chartH = H - padT - padB;
  const maxH = Math.max(10, ...weeks.map((w) => w.hours));
  const stepX = weeks.length > 1 ? chartW / (weeks.length - 1) : chartW;

  const grid = [0, 0.5, 1].map((frac) => {
    const y = padT + chartH * (1 - frac);
    return `<line x1="${padL}" y1="${y}" x2="${W - padR}" y2="${y}" stroke="var(--border)" stroke-dasharray="3,3"/>
            <text x="${padL - 6}" y="${y + 4}" text-anchor="end" fill="var(--muted)" font-size="10">${(maxH * frac).toFixed(0)}h</text>`;
  }).join('');

  const pts = weeks.map((w, i) => {
    const x = padL + i * stepX;
    const y = padT + chartH - (w.hours / maxH) * chartH;
    return { x, y, ...w };
  });
  const lineD = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  const areaD = `${lineD} L${pts[pts.length - 1].x.toFixed(1)},${padT + chartH} L${pts[0].x.toFixed(1)},${padT + chartH} Z`;
  const dots = pts.map((p) => `
    <circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="4" fill="#38bdf8" stroke="var(--surface)" stroke-width="2"><title>${escapeHtml(p.label)}: ${p.hours.toFixed(1)}h</title></circle>
    <text x="${p.x.toFixed(1)}" y="${H - 10}" text-anchor="middle" fill="var(--muted)" font-size="10">${escapeHtml(p.label)}</text>
  `).join('');

  return `<svg class="wt-chart-svg" viewBox="0 0 ${W} ${H}">${grid}<path d="${areaD}" fill="rgba(56,189,248,0.18)"/><path d="${lineD}" fill="none" stroke="#38bdf8" stroke-width="2.5" stroke-linejoin="round"/>${dots}</svg>`;
}

function buildDonutSvg(segments) {
  const total = segments.reduce((s, x) => s + x.value, 0);
  if (total === 0) return '<div class="wt-muted">—</div>';
  const r = 64, cx = 86, cy = 86, circ = 2 * Math.PI * r;
  let offset = 0;
  const arcs = segments.filter((s) => s.value > 0).map((s) => {
    const len = (s.value / total) * circ;
    const arc = `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${s.color}" stroke-width="22"
      stroke-dasharray="${len.toFixed(2)} ${circ.toFixed(2)}" stroke-dashoffset="${(-offset).toFixed(2)}" transform="rotate(-90 ${cx} ${cy})"/>`;
    offset += len;
    return arc;
  }).join('');
  return `<svg width="172" height="172" viewBox="0 0 172 172">${arcs}<text x="${cx}" y="${cy + 5}" text-anchor="middle" fill="var(--text)" font-size="18" font-weight="800">${total}</text></svg>`;
}

export function renderAnalytics(container, { store, t }) {
  const s = store.settings;
  const lang = s.language;
  const mKeys = lastNMonthKeys(6, currentMonthKey());
  const monthsData = mKeys.map((mk) => {
    const r = computeMonthRollup(mk, store.entries, store.advances, s, store.months[mk]);
    return {
      mk,
      label: formatMonthLabel(mk, lang, 'short').split(' ')[0],
      gross: r.totalSalary,
      adv: r.totalAdvances,
      net: r.netPay
    };
  });

  // Last 8 weeks hours trend
  const now = new Date();
  const weeks = [];
  for (let w = 7; w >= 0; w -= 1) {
    const end = new Date(now.getFullYear(), now.getMonth(), now.getDate() - w * 7);
    const start = new Date(end.getFullYear(), end.getMonth(), end.getDate() - 6);
    const startStr = start.toISOString().slice(0, 10);
    const endStr = end.toISOString().slice(0, 10);
    const hrs = store.entries
      .filter((e) => e.date >= startStr && e.date <= endStr)
      .reduce((sum, e) => sum + (Number(e.hours) || 0), 0);
    weeks.push({ label: `${end.getMonth() + 1}/${end.getDate()}`, hours: Math.round(hrs * 10) / 10 });
  }

  // Status breakdown
  const statusColors = { present: '#22c55e', absent: '#ef4444', leave: '#3b82f6', sick: '#a855f7', holiday: '#f59e0b', rest: '#64748b' };
  const counts = {};
  for (const e of store.entries) counts[e.status] = (counts[e.status] || 0) + 1;
  const segments = Object.entries(t.statusOptions).map(([k, lbl]) => ({
    label: lbl, value: counts[k] || 0, color: statusColors[k] || '#94a3b8'
  }));

  // Insights
  const worked = store.entries.filter((e) => e.hours > 0);
  const avgShift = worked.length ? worked.reduce((sum, e) => sum + Number(e.hours), 0) / worked.length : 0;
  const dowTotals = [0, 0, 0, 0, 0, 0, 0];
  for (const e of worked) dowTotals[new Date(`${e.date}T00:00:00`).getDay()] += Number(e.hours);
  const peakIdx = dowTotals.indexOf(Math.max(...dowTotals));
  const peakDay = dowTotals[peakIdx] > 0 ? t.days[peakIdx] : '—';

  const curMk = currentMonthKey();
  const curRollup = computeMonthRollup(curMk, store.entries, store.advances, s, store.months[curMk]);
  const otRatio = curRollup.totalHours > 0 ? (curRollup.totalOvertimeHours / curRollup.totalHours) * 100 : 0;
  const advRatio = curRollup.totalSalary > 0 ? (curRollup.totalAdvances / curRollup.totalSalary) * 100 : 0;
  const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const projectedGross = now.getDate() > 0 ? (curRollup.totalSalary / now.getDate()) * daysInMonth : 0;

  container.innerHTML = `
    <div class="wt-card">
      <div class="wt-card-head"><h2>${escapeHtml(t.analyticsTitle)}</h2></div>
      ${store.entries.length === 0 ? `<div class="wt-empty">${escapeHtml(t.noAnalyticsData)}</div>` : `
        <div class="wt-stats-grid">
          <div class="wt-stat-card"><span>${escapeHtml(t.avgShift)}</span><strong class="wt-num">${fmtHours(avgShift)}</strong></div>
          <div class="wt-stat-card"><span>${escapeHtml(t.peakDay)}</span><strong>${escapeHtml(peakDay)}</strong></div>
          <div class="wt-stat-card"><span>${escapeHtml(t.otRatio)}</span><strong class="wt-num">${otRatio.toFixed(1)}%</strong></div>
          <div class="wt-stat-card ${advRatio >= (s.notifyAdvanceThreshold || 50) ? 'is-warn' : ''}"><span>${escapeHtml(t.advRatio)}</span><strong class="wt-num">${advRatio.toFixed(1)}%</strong></div>
          <div class="wt-stat-card is-accent"><span>${escapeHtml(t.projectedGross)}</span><strong class="wt-num">${escapeHtml(fmtMoney(projectedGross, s.currency))}</strong></div>
        </div>
      `}
    </div>

    <div class="wt-grid-2">
      <div class="wt-card">
        <div class="wt-card-head"><h3>${escapeHtml(t.chartEarningsTitle)}</h3></div>
        <div class="wt-chart-box">${buildGroupedBarSvg(monthsData)}</div>
        <div class="wt-chart-legend">
          <span><i class="wt-dot" style="background:#3b82f6"></i> ${escapeHtml(t.grossCol)}</span>
          <span><i class="wt-dot" style="background:#f59e0b"></i> ${escapeHtml(t.advCol)}</span>
          <span><i class="wt-dot" style="background:#22c55e"></i> ${escapeHtml(t.netCol)}</span>
        </div>
      </div>

      <div class="wt-card">
        <div class="wt-card-head"><h3>${escapeHtml(t.chartHoursTitle)}</h3></div>
        <div class="wt-chart-box">${buildWeeklyHoursSvg(weeks)}</div>
      </div>
    </div>

    <div class="wt-card">
      <div class="wt-card-head"><h3>${escapeHtml(t.chartStatusTitle)}</h3></div>
      <div class="wt-donut-wrap">
        ${buildDonutSvg(segments)}
        <div class="wt-donut-legend">
          ${segments.map((seg) => `
            <div class="wt-donut-row">
              <span style="display:inline-flex;align-items:center;gap:0.45rem;"><i class="wt-dot" style="background:${seg.color}"></i>${escapeHtml(seg.label)}</span>
              <strong class="wt-num">${seg.value}</strong>
            </div>
          `).join('')}
        </div>
      </div>
    </div>
  `;
}
