// js/services/data-store.js — Single source of truth across all 8 phases (IDB + Firestore)
import { fbFns } from '../firebase.js';
import { idbGetAll, idbGet, idbPut, idbDelete, idbClear } from './idb.js';
import { DEFAULT_SETTINGS, sanitizeSettings, calculateEntryPay, computeMonthRollup, toNonNegNumber } from '../utils/pay.js';

const VALID_STATUSES = ['present', 'absent', 'leave', 'sick', 'holiday', 'rest'];
const ZERO_HOUR_STATUSES = new Set(['absent', 'rest']);
const LOCAL_PREFS_KEY = 'worktrack_preferences_v1';

export class DataStore {
  constructor(syncEngine) {
    this.sync = syncEngine;
    this.profile = { id: 'me', displayName: '', email: '', createdAt: Date.now(), updatedAt: Date.now() };
    this.settings = { ...DEFAULT_SETTINGS };
    this.settingsUpdatedAt = null;
    this.entries = [];
    this.advances = [];
    this.months = {}; // keyed by YYYY-MM
    this.auditLog = [];
    this.listeners = new Set();
  }

  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  emit() {
    this.listeners.forEach((fn) => fn(this));
  }

  get uid() { return this.sync.uid; }
  get db() { return this.sync.db; }

  async logAction(action, detail = '') {
    const rec = {
      qid: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      action,
      detail: String(detail).slice(0, 160),
      at: Date.now()
    };
    await idbPut('auditLog', rec);
    this.auditLog.unshift(rec);
    this.auditLog = this.auditLog.slice(0, 60);
  }

  async loadLocal() {
    const [entries, advances, monthRows, settingsRow, profileRow, auditRows] = await Promise.all([
      idbGetAll('entries'),
      idbGetAll('advances'),
      idbGetAll('months'),
      idbGet('settings', 'preferences'),
      idbGet('profile', 'me'),
      idbGetAll('auditLog')
    ]);

    this.entries = entries.sort((a, b) => String(b.date).localeCompare(String(a.date)));
    this.advances = advances.sort((a, b) => String(b.date).localeCompare(String(a.date)));
    this.months = {};
    for (const m of monthRows) this.months[m.id] = m;

    let cachedLS = null;
    try { cachedLS = JSON.parse(localStorage.getItem(LOCAL_PREFS_KEY) || 'null'); } catch { /* noop */ }
    this.settings = sanitizeSettings(settingsRow || cachedLS || DEFAULT_SETTINGS);
    this.settingsUpdatedAt = settingsRow?.updatedAt || null;

    if (profileRow) this.profile = profileRow;
    this.auditLog = auditRows.sort((a, b) => b.at - a.at).slice(0, 60);
    await this.sync.refreshState();
    this.emit();
  }

  async pullFromCloud() {
    if (!this.sync.isCloudReady() || !navigator.onLine) return false;
    try {
      this.sync.flushing = true;
      await this.sync.refreshState();

      // Push any pending offline edits first so local changes win cleanly
      this.sync.flushing = false;
      await this.sync.flushQueue();

      const uid = this.uid;
      const [userSnap, prefSnap, entriesSnap, advSnap, monthsSnap] = await Promise.all([
        fbFns.getDoc(fbFns.doc(this.db, 'users', uid)),
        fbFns.getDoc(fbFns.doc(this.db, 'users', uid, 'settings', 'preferences')),
        fbFns.getDocs(fbFns.collection(this.db, 'users', uid, 'entries')),
        fbFns.getDocs(fbFns.collection(this.db, 'users', uid, 'advances')),
        fbFns.getDocs(fbFns.collection(this.db, 'users', uid, 'months'))
      ]);

      if (userSnap.exists()) {
        const u = userSnap.data();
        const remoteProfile = { id: 'me', ...this.profile, ...u };
        const localTs = Number(this.profile?.updatedAt) || 0;
        const remoteTs = Number(u.updatedAt) || 0;
        if (remoteTs >= localTs) {
          this.profile = remoteProfile;
          await idbPut('profile', this.profile);
        }
      }

      if (prefSnap.exists()) {
        const p = prefSnap.data();
        if ((Number(p.updatedAt) || 0) >= (Number(this.settingsUpdatedAt) || 0)) {
          this.settings = sanitizeSettings(p);
          this.settingsUpdatedAt = p.updatedAt || Date.now();
          await idbPut('settings', { id: 'preferences', ...this.settings, updatedAt: this.settingsUpdatedAt });
          localStorage.setItem(LOCAL_PREFS_KEY, JSON.stringify(this.settings));
        }
      }

      const remoteEntries = entriesSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
      this.entries = this.sync.mergeByTimestamp(this.entries, remoteEntries)
        .sort((a, b) => String(b.date).localeCompare(String(a.date)));
      for (const e of this.entries) await idbPut('entries', e);

      const remoteAdv = advSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
      this.advances = this.sync.mergeByTimestamp(this.advances, remoteAdv)
        .sort((a, b) => String(b.date).localeCompare(String(a.date)));
      for (const a of this.advances) await idbPut('advances', a);

      const localMonths = Object.values(this.months);
      const remoteMonths = monthsSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
      const mergedMonths = this.sync.mergeByTimestamp(localMonths, remoteMonths);
      this.months = {};
      for (const m of mergedMonths) {
        this.months[m.id] = m;
        await idbPut('months', m);
      }

      this.sync.lastSyncAt = Date.now();
      this.sync.lastError = null;
      await this.logAction('cloud_pull', `${this.entries.length} entries, ${this.advances.length} advances`);
      await this.sync.refreshState();
      this.emit();
      return true;
    } catch (err) {
      this.sync.lastError = err?.message || String(err);
      await this.sync.refreshState();
      return false;
    }
  }

  async saveProfile({ displayName, email }) {
    const now = Date.now();
    const payload = {
      displayName: String(displayName ?? this.profile.displayName ?? '').trim().slice(0, 100),
      email: String(email ?? this.profile.email ?? '').trim().slice(0, 254),
      createdAt: this.profile.createdAt ?? now,
      updatedAt: now
    };
    this.profile = { id: 'me', ...payload };
    await idbPut('profile', this.profile);
    await this.logAction('profile_update', payload.displayName);

    if (this.sync.isCloudReady()) {
      await this.sync.writeRecord({
        op: 'set',
        path: `users/${this.uid}`,
        data: payload // strictly no role/isAdmin/permissions keys!
      });
    }
    this.emit();
    return this.profile;
  }

  async saveSettings(nextSettings) {
    const clean = sanitizeSettings(nextSettings);
    const updatedAt = Date.now();
    const payload = { ...clean, updatedAt };
    this.settings = clean;
    this.settingsUpdatedAt = updatedAt;

    localStorage.setItem(LOCAL_PREFS_KEY, JSON.stringify(clean));
    await idbPut('settings', { id: 'preferences', ...payload });
    await this.logAction('settings_update', `${clean.salaryType} / ${clean.currency} / ${clean.language}`);

    if (this.sync.isCloudReady()) {
      await this.sync.writeRecord({
        op: 'set',
        path: `users/${this.uid}/settings/preferences`,
        data: payload
      });
    }
    this.emit();
    return payload;
  }

  async saveEntry(rawEntry, existingEntry = null) {
    const now = Date.now();
    const status = VALID_STATUSES.includes(rawEntry.status) ? rawEntry.status : 'present';
    const date = String(rawEntry.date).slice(0, 10);
    const entryId = existingEntry?.id || date;
    const hours = ZERO_HOUR_STATUSES.has(status) ? 0 : Math.max(0, Math.min(24, Number(rawEntry.hours) || 0));
    const pay = calculateEntryPay({ date, status, hours }, this.settings);

    const data = {
      date,
      status,
      shiftStart: String(rawEntry.shiftStart || '').slice(0, 5),
      shiftEnd: String(rawEntry.shiftEnd || '').slice(0, 5),
      breakMinutes: Math.max(0, Math.min(240, Number(rawEntry.breakMinutes) || 0)),
      hours: Math.round(hours * 100) / 100,
      regularHours: Math.round(pay.regularHours * 100) / 100,
      overtimeHours: Math.round(pay.overtimeHours * 100) / 100,
      notes: String(rawEntry.notes || '').trim().slice(0, 500),
      createdAt: existingEntry?.createdAt ?? now,
      updatedAt: now
    };

    const record = { id: entryId, ...data };
    await idbPut('entries', record);

    const idx = this.entries.findIndex((e) => e.id === entryId || e.date === date);
    if (idx >= 0) this.entries[idx] = record;
    else this.entries.push(record);
    this.entries.sort((a, b) => String(b.date).localeCompare(String(a.date)));

    await this.logAction('entry_save', `${date} · ${status} (${data.hours}h)`);

    if (this.sync.isCloudReady()) {
      await this.sync.writeRecord({ op: 'set', path: `users/${this.uid}/entries/${entryId}`, data });
    }

    await this.rebuildMonth(date.slice(0, 7));
    this.emit();
    return record;
  }

  async deleteEntry(entryId) {
    const existing = this.entries.find((e) => e.id === entryId);
    if (!existing) return;
    await idbDelete('entries', entryId);
    this.entries = this.entries.filter((e) => e.id !== entryId);
    await this.logAction('entry_delete', existing.date);

    if (this.sync.isCloudReady()) {
      await this.sync.writeRecord({ op: 'delete', path: `users/${this.uid}/entries/${entryId}` });
    }

    if (existing.date?.length >= 7) await this.rebuildMonth(existing.date.slice(0, 7));
    this.emit();
  }

  async saveAdvance(rawAdv, existingAdv = null) {
    const now = Date.now();
    const id = existingAdv?.id || `adv-${now}-${Math.random().toString(36).slice(2, 6)}`;
    const date = String(rawAdv.date).slice(0, 10);
    const reason = String(rawAdv.reason || rawAdv.note || '').trim().slice(0, 300);
    const data = {
      amount: Math.round(toNonNegNumber(rawAdv.amount, 0) * 100) / 100,
      date,
      category: ['advance', 'deduction', 'bonus'].includes(rawAdv.category) ? rawAdv.category : 'advance',
      reason,
      note: reason,
      createdAt: existingAdv?.createdAt ?? now,
      updatedAt: now
    };

    const record = { id, ...data };
    await idbPut('advances', record);
    const idx = this.advances.findIndex((a) => a.id === id);
    if (idx >= 0) this.advances[idx] = record;
    else this.advances.push(record);
    this.advances.sort((a, b) => String(b.date).localeCompare(String(a.date)));

    await this.logAction('advance_save', `${date} · ${data.amount} ${this.settings.currency}`);

    if (this.sync.isCloudReady()) {
      await this.sync.writeRecord({ op: 'set', path: `users/${this.uid}/advances/${id}`, data });
    }

    await this.rebuildMonth(date.slice(0, 7));
    this.emit();
    return record;
  }

  async deleteAdvance(advId) {
    const existing = this.advances.find((a) => a.id === advId);
    if (!existing) return;
    await idbDelete('advances', advId);
    this.advances = this.advances.filter((a) => a.id !== advId);
    await this.logAction('advance_delete', `${existing.date} · ${existing.amount}`);

    if (this.sync.isCloudReady()) {
      await this.sync.writeRecord({ op: 'delete', path: `users/${this.uid}/advances/${advId}` });
    }

    if (existing.date?.length >= 7) await this.rebuildMonth(existing.date.slice(0, 7));
    this.emit();
  }

  async rebuildMonth(monthKey, overrideStatus = null) {
    if (!/^[0-9]{4}-[0-9]{2}$/.test(monthKey)) return null;
    const prev = this.months[monthKey] || null;
    const rollup = computeMonthRollup(monthKey, this.entries, this.advances, this.settings, prev);
    if (overrideStatus) {
      rollup.status = overrideStatus;
      rollup.closedAt = overrideStatus === 'open' ? null : (prev?.closedAt || Date.now());
    }
    const record = { id: monthKey, ...rollup };
    this.months[monthKey] = record;
    await idbPut('months', record);

    if (this.sync.isCloudReady()) {
      await this.sync.writeRecord({ op: 'set', path: `users/${this.uid}/months/${monthKey}`, data: rollup });
    }
    return record;
  }

  async rebuildAllMonths() {
    const keys = new Set(Object.keys(this.months));
    for (const e of this.entries) if (e.date?.length >= 7) keys.add(e.date.slice(0, 7));
    for (const a of this.advances) if (a.date?.length >= 7) keys.add(a.date.slice(0, 7));
    for (const mk of keys) {
      await this.rebuildMonth(mk);
    }
    await this.logAction('rebuild_rollups', `${keys.size} months`);
    this.emit();
    return keys.size;
  }

  async importWorkspace(parsed) {
    if (parsed.settings) await this.saveSettings({ ...this.settings, ...parsed.settings });
    if (Array.isArray(parsed.entries)) {
      for (const e of parsed.entries) {
        if (e?.date) await this.saveEntry(e, this.entries.find((x) => x.date === e.date) || null);
      }
    }
    if (Array.isArray(parsed.advances)) {
      for (const a of parsed.advances) {
        if (a?.date) await this.saveAdvance(a, null);
      }
    }
    await this.logAction('import_backup', `${parsed.entries?.length || 0} entries`);
    this.emit();
  }

  getExportPayload() {
    return {
      version: 2,
      app: 'WorkTrack',
      exportedAt: new Date().toISOString(),
      profile: this.profile,
      settings: this.settings,
      entries: this.entries,
      advances: this.advances,
      months: Object.values(this.months)
    };
  }

  async loadSampleMonth() {
    const now = new Date();
    const y = now.getFullYear();
    const m = now.getMonth();
    const daysSoFar = Math.min(now.getDate(), 22);
    const notesPool = ['Regular shift', 'Project deadline push', 'Client handoff', 'Inventory check', ''];

    for (let d = 1; d <= daysSoFar; d += 1) {
      const dt = new Date(y, m, d);
      const dow = dt.getDay();
      if (this.settings.weekendDays.includes(dow)) continue;
      const dateStr = `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      if (this.entries.some((e) => e.date === dateStr)) continue;

      if (d === 9) {
        await this.saveEntry({ date: dateStr, status: 'leave', shiftStart: '09:00', shiftEnd: '17:00', breakMinutes: 0, hours: 8, notes: 'Paid day off' });
      } else if (d === 14) {
        await this.saveEntry({ date: dateStr, status: 'absent', shiftStart: '', shiftEnd: '', breakMinutes: 0, hours: 0, notes: 'Unpaid absence' });
      } else {
        const isOtDay = d % 4 === 0;
        const end = isOtDay ? '19:00' : this.settings.defaultShiftEnd;
        const hours = isOtDay ? this.settings.standardHoursPerDay + 2 : this.settings.standardHoursPerDay;
        await this.saveEntry({
          date: dateStr,
          status: 'present',
          shiftStart: this.settings.defaultShiftStart,
          shiftEnd: end,
          breakMinutes: this.settings.breakMinutes,
          hours,
          notes: notesPool[d % notesPool.length]
        });
      }
    }

    const advDate = `${y}-${String(m + 1).padStart(2, '0')}-${String(Math.max(1, Math.min(10, daysSoFar))).padStart(2, '0')}`;
    if (!this.advances.some((a) => a.date === advDate)) {
      await this.saveAdvance({
        date: advDate,
        amount: 750,
        category: 'advance',
        reason: 'Mid-month cash advance'
      });
    }
    await this.logAction('seed_sample', `${y}-${String(m + 1).padStart(2, '0')}`);
    this.emit();
  }

  async wipeAllRecords() {
    for (const e of [...this.entries]) await this.deleteEntry(e.id);
    for (const a of [...this.advances]) await this.deleteAdvance(a.id);
    await idbClear('months');
    this.months = {};
    await this.logAction('wipe_records', 'Cleared entries, advances, months');
    this.emit();
  }

  async resetLocalCache() {
    await Promise.all([
      idbClear('entries'),
      idbClear('advances'),
      idbClear('months'),
      idbClear('settings'),
      idbClear('syncQueue'),
      idbClear('auditLog')
    ]);
    localStorage.removeItem(LOCAL_PREFS_KEY);
    this.entries = [];
    this.advances = [];
    this.months = {};
    this.auditLog = [];
    this.settings = { ...DEFAULT_SETTINGS };
    await this.sync.refreshState();
    this.emit();
  }
}
