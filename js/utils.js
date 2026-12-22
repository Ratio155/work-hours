import { DEVICE_ID_KEY } from './config.js';

export const $ = (id) => document.getElementById(id);

export function genId(prefix) {
  const rand = Math.random().toString(36).slice(2, 7);
  return `${prefix}-${Date.now()}-${rand}`;
}

export function getDeviceId() {
  try {
    let id = localStorage.getItem(DEVICE_ID_KEY);
    if (!id) {
      id = `dev-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
      localStorage.setItem(DEVICE_ID_KEY, id);
    }
    return id;
  } catch (err) {
    return 'dev-ephemeral';
  }
}

export function monthKeyOf(year, month) {
  // Keeps 0-based month index to stay 100% compatible with legacy v2 Firestore keys.
  return `${year}-${month}`;
}

export function standardMonthlyHours(state) {
  return Math.max(1, Number(state.standardHours) || Number(state.goalHours) || 160);
}

export function effectiveHourlyRate(state) {
  const r = Math.max(0, Number(state.rate) || 0);
  if (state.formulaMode === 'hourly') return r;
  if (state.formulaMode === 'monthly') return r / standardMonthlyHours(state);
  return r / 26; // Legacy monthly26 mode
}

export function salaryBreakdown(state, hours) {
  const h = Math.max(0, Number(hours) || 0);
  const rate = Math.max(0, Number(state.rate) || 0);
  const threshold = standardMonthlyHours(state);
  const multiplier = Math.min(5, Math.max(1, Number(state.overtimeMultiplier) || 1.5));
  if (state.formulaMode === 'monthly') {
    const regular = rate;
    const overtimeHours = Math.max(0, h - threshold);
    const overtime = overtimeHours * (rate / threshold) * multiplier;
    return { regular, overtime, overtimeHours, total: regular + overtime };
  }
  const hourly = state.formulaMode === 'hourly' ? rate : rate / 26;
  const regularHours = Math.min(h, threshold);
  const overtimeHours = Math.max(0, h - threshold);
  const regular = regularHours * hourly;
  const overtime = overtimeHours * hourly * multiplier;
  return { regular, overtime, overtimeHours, total: regular + overtime };
}

export function calcSalary(state, hours) {
  return salaryBreakdown(state, hours).total;
}

export function advanceTotal(mData) {
  return (mData.advances || []).reduce((s, a) => s + (Number(a.amount) || 0), 0);
}

export function fmtMoney(val) {
  return Number(val || 0).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });
}

export function fmtHHMM(decHours) {
  const mins = Math.round(Math.max(0, decHours) * 60);
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function parseTimeToMins(t) {
  if (!t || !t.includes(':')) return null;
  const [h, m] = t.split(':').map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return null;
  return h * 60 + m;
}

export function diffHours(inStr, outStr) {
  const s = parseTimeToMins(inStr);
  const e = parseTimeToMins(outStr);
  if (s === null || e === null) return null;
  let d = e - s;
  if (d <= 0) d += 1440; // Overnight shift
  return d / 60;
}

export function parseHoursInput(raw) {
  const str = String(raw || '').trim();
  if (!str) return null;
  if (str.includes(':')) {
    const [h, m] = str.split(':').map(Number);
    if (Number.isNaN(h) || Number.isNaN(m) || h < 0 || m < 0 || m >= 60) return null;
    return h + m / 60;
  }
  const n = Number(str);
  if (Number.isNaN(n) || n <= 0 || n > 24) return null;
  return n;
}

export function formatSyncTime(ts, lang = 'en') {
  if (!ts) return 'Never';
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return 'Never';
  const diffSec = Math.floor((Date.now() - ts) / 1000);
  if (diffSec < 15) return 'Just now';
  if (diffSec < 60) return `${diffSec}s ago`;
  const locale = lang === 'ar' ? 'ar-EG' : undefined;
  return d.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' }) +
    ' · ' + d.toLocaleDateString(locale, { month: 'short', day: 'numeric' });
}

export function tweenNum(el, from, to, fmt, ms = 420) {
  const start = performance.now();
  function tick(now) {
    const t = Math.min(1, (now - start) / ms);
    const ease = 1 - Math.pow(1 - t, 3);
    el.textContent = fmt(from + (to - from) * ease);
    if (t < 1) requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
}

export function toast(msg, opts = {}) {
  const stack = $('toast-stack');
  if (!stack) return;
  const el = document.createElement('div');
  el.className = 'toast';
  const span = document.createElement('span');
  span.textContent = msg;
  el.appendChild(span);

  if (opts.onUndo) {
    const u = document.createElement('button');
    u.className = 'toast-undo';
    u.type = 'button';
    u.textContent = 'Undo';
    u.addEventListener('click', () => {
      opts.onUndo();
      el.remove();
    });
    el.appendChild(u);
    const bar = document.createElement('div');
    bar.className = 'toast-bar';
    el.appendChild(bar);
  }

  stack.appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    el.style.transform = 'translateY(8px)';
    el.style.transition = 'all 0.2s ease';
    setTimeout(() => el.remove(), 220);
  }, opts.onUndo ? 5000 : 2800);
}

export function confettiBurst() {
  const c = $('confetti-canvas');
  if (!c) return;
  const ctx = c.getContext('2d');
  c.width = window.innerWidth;
  c.height = window.innerHeight;
  const colors = ['#00f5a0', '#00d9c0', '#38bdf8', '#fde047', '#ffffff'];
  const parts = Array.from({ length: 85 }, () => ({
    x: c.width / 2,
    y: c.height * 0.55,
    vx: (Math.random() - 0.5) * 14,
    vy: -(Math.random() * 12 + 5),
    sz: Math.random() * 6 + 4,
    color: colors[Math.floor(Math.random() * colors.length)],
    a: 1,
    rot: Math.random() * 360
  }));
  let f = 0;
  function step() {
    ctx.clearRect(0, 0, c.width, c.height);
    parts.forEach((p) => {
      p.x += p.vx;
      p.y += p.vy;
      p.vy += 0.3;
      p.rot += 7;
      p.a = Math.max(0, p.a - 0.013);
      ctx.save();
      ctx.globalAlpha = p.a;
      ctx.translate(p.x, p.y);
      ctx.rotate((p.rot * Math.PI) / 180);
      ctx.fillStyle = p.color;
      ctx.fillRect(-p.sz / 2, -p.sz / 2, p.sz, p.sz * 0.6);
      ctx.restore();
    });
    if (++f < 100) requestAnimationFrame(step);
    else ctx.clearRect(0, 0, c.width, c.height);
  }
  requestAnimationFrame(step);
}
