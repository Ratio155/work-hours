import {
  STORAGE_KEY,
  SCHEMA_VERSION,
  SYNC_BACKOFF_MS,
  SYNC_PERIODIC_MS,
  SYNC_DEBOUNCE_MS,
  BATCH_LIMIT,
  createDefaultSalarySettings,
  createDefaultPreferences
} from './config.js';
import { LocalStore } from './storage.js';
import { doc, collection, getDoc, getDocs, setDoc, writeBatch } from './firebase.js';
import { getDeviceId, genId, monthKeyOf } from './utils.js';

function cleanObj(obj) {
  return JSON.parse(JSON.stringify(obj));
}

function semanticEqual(col, a, b) {
  if (!a || !b) return false;
  if (col === 'entries') {
    return (
      Boolean(a._deleted) === Boolean(b._deleted) &&
      String(a.monthKey || '') === String(b.monthKey || '') &&
      Number(a.day) === Number(b.day) &&
      String(a.clockIn || '') === String(b.clockIn || '') &&
      String(a.clockOut || '') === String(b.clockOut || '') &&
      Math.abs((Number(a.hours) || 0) - (Number(b.hours) || 0)) < 0.0001
    );
  }
  if (col === 'advances') {
    return (
      Boolean(a._deleted) === Boolean(b._deleted) &&
      String(a.monthKey || '') === String(b.monthKey || '') &&
      Number(a.day) === Number(b.day) &&
      Math.abs((Number(a.amount) || 0) - (Number(b.amount) || 0)) < 0.0001 &&
      String(a.note || '') === String(b.note || '')
    );
  }
  if (col === 'months') {
    return Boolean(a.closed) === Boolean(b.closed);
  }
  if (col === 'settings_salary' || col === 'salary') {
    return (
      String(a.currency || 'EGP') === String(b.currency || 'EGP') &&
      String(a.formulaMode || 'monthly') === String(b.formulaMode || 'monthly') &&
      Math.abs((Number(a.rate) || 0) - (Number(b.rate) || 0)) < 0.0001 &&
      Number(a.goalHours) === Number(b.goalHours) &&
      Number(a.standardHours) === Number(b.standardHours) &&
      Math.abs((Number(a.overtimeMultiplier) || 1.5) - (Number(b.overtimeMultiplier) || 1.5)) < 0.0001
    );
  }
  if (col === 'settings_preferences' || col === 'preferences') {
    return String(a.theme || 'dark') === String(b.theme || 'dark') && String(a.lang || 'en') === String(b.lang || 'en');
  }
  return JSON.stringify(a) === JSON.stringify(b);
}

export class SyncEngine {
  constructor({ db, uid, user, onStatus, onDataChanged, onNotify }) {
    this.db = db;
    this.uid = uid;
    this.user = user || { name: '', email: '' };
    this.deviceId = getDeviceId();
    this.store = new LocalStore(uid);
    this.onStatus = onStatus || (() => {});
    this.onDataChanged = onDataChanged || (() => {});
    this.onNotify = onNotify || (() => {});

    this.destroyed = false;
    this.flushing = false;
    this.pulling = false;
    this.retryAttempt = 0;
    this.retryTimer = null;
    this.flushTimer = null;
    this.periodicTimer = null;
    this.lastSyncedAt = 0;
    this.lastError = '';
    this.lastVisiblePull = 0;
    this.backend = 'IndexedDB';

    this.status = {
      state: navigator.onLine ? 'syncing' : 'offline',
      label: navigator.onLine ? 'Syncing…' : 'Offline',
      pendingCount: 0,
      conflictCount: 0,
      lastSyncedAt: 0,
      lastError: '',
      backend: 'IndexedDB'
    };

    this._handleOnline = () => {
      this.retryAttempt = 0;
      this.onNotify('Online — syncing queue');
      this.syncNow();
    };
    this._handleOffline = () => {
      this._emit({ state: 'offline', label: 'Offline' });
    };
    this._handleVisibility = () => {
      if (document.visibilityState === 'hidden') {
        if (this.flushTimer) {
          clearTimeout(this.flushTimer);
          this.flushTimer = null;
          this.flushQueue();
        }
      } else if (document.visibilityState === 'visible') {
        if (navigator.onLine && Date.now() - this.lastVisiblePull > 15000) {
          this.lastVisiblePull = Date.now();
          this.syncNow();
        }
      }
    };
  }

  _rootRef() {
    return doc(this.db, 'users', this.uid);
  }

  _docRef(col, docId) {
    return doc(this.db, 'users', this.uid, col, docId);
  }

  _colRef(col) {
    return collection(this.db, 'users', this.uid, col);
  }

  async _refreshCountsAndEmit(overrides = {}) {
    if (this.destroyed) return;
    const [queue, conflicts] = await Promise.all([
      this.store.getAll('queue'),
      this.store.getAll('conflicts')
    ]);
    const pendingCount = queue.length;
    const conflictCount = conflicts.length;

    let state = overrides.state;
    let label = overrides.label;
    if (!state) {
      if (conflictCount > 0) {
        state = 'conflict';
        label = conflictCount === 1 ? '1 conflict' : `${conflictCount} conflicts`;
      } else if (!navigator.onLine) {
        state = 'offline';
        label = pendingCount > 0 ? `${pendingCount} pending` : 'Offline';
      } else if (this.flushing || this.pulling) {
        state = 'syncing';
        label = 'Syncing…';
      } else if (this.lastError) {
        state = 'error';
        label = 'Sync error';
      } else if (pendingCount > 0) {
        state = 'pending';
        label = `${pendingCount} pending`;
      } else {
        state = 'synced';
        label = 'Synced';
      }
    }

    this._emit({
      state,
      label,
      pendingCount,
      conflictCount,
      lastSyncedAt: this.lastSyncedAt,
      lastError: this.lastError,
      backend: this.backend
    });
  }

  _emit(partial) {
    this.status = { ...this.status, ...partial };
    document.documentElement.dataset.syncStatus = this.status.state;
    this.onStatus({ ...this.status });
  }

  async start() {
    this.backend = await this.store.open();
    this.lastSyncedAt = Number(await this.store.getMeta('lastSyncedAt', 0)) || 0;

    window.addEventListener('online', this._handleOnline);
    window.addEventListener('offline', this._handleOffline);
    document.addEventListener('visibilitychange', this._handleVisibility);

    this.periodicTimer = setInterval(async () => {
      if (this.destroyed || !navigator.onLine || this.flushing) return;
      const q = await this.store.getAll('queue');
      if (q.length > 0) this.flushQueue();
    }, SYNC_PERIODIC_MS);

    await this._refreshCountsAndEmit();
  }

  destroy() {
    this.destroyed = true;
    clearTimeout(this.retryTimer);
    clearTimeout(this.flushTimer);
    clearInterval(this.periodicTimer);
    window.removeEventListener('online', this._handleOnline);
    window.removeEventListener('offline', this._handleOffline);
    document.removeEventListener('visibilitychange', this._handleVisibility);
    this.store.close();
  }

  async loadLocalSnapshot() {
    const [entries, advances, months, settings] = await Promise.all([
      this.store.getAll('entries'),
      this.store.getAll('advances'),
      this.store.getAll('months'),
      this.store.getAll('settings')
    ]);
    return { entries, advances, months, settings };
  }

  async importLegacyLocalStorageIfNeeded() {
    const alreadyImported = await this.store.getMeta('legacyLsChecked', false);
    if (alreadyImported) return false;
    await this.store.setMeta('legacyLsChecked', true);

    const existingEntries = await this.store.getAll('entries');
    const existingAdv = await this.store.getAll('advances');
    if (existingEntries.length > 0 || existingAdv.length > 0) return false;

    let legacy = null;
    try {
      legacy = JSON.parse(localStorage.getItem(`${STORAGE_KEY}_${this.uid}`) || 'null');
    } catch (err) {
      legacy = null;
    }
    if (!legacy || typeof legacy !== 'object') return false;

    const monthsObj = legacy.months || {};
    const entryRecs = [];
    const advRecs = [];
    const monthRecs = [];
    const baseTs = Number(legacy._meta && legacy._meta.updatedAt) || Date.now();

    Object.entries(monthsObj).forEach(([mk, mData]) => {
      if (!mData || typeof mData !== 'object') return;
      if (mData.closed) {
        monthRecs.push({
          monthKey: mk,
          closed: true,
          closedAt: baseTs,
          _updatedAt: baseTs,
          _version: 1,
          _deviceId: this.deviceId
        });
      }
      (mData.entries || []).forEach((e) => {
        if (!e || !e.id) return;
        entryRecs.push({
          id: String(e.id),
          monthKey: mk,
          day: Number(e.day) || 1,
          clockIn: String(e.clockIn || ''),
          clockOut: String(e.clockOut || ''),
          hours: Number(e.hours) || 0,
          _deleted: false,
          _updatedAt: baseTs,
          _version: 1,
          _deviceId: this.deviceId
        });
      });
      (mData.advances || []).forEach((a) => {
        if (!a || !a.id) return;
        advRecs.push({
          id: String(a.id),
          monthKey: mk,
          day: Number(a.day) || 1,
          amount: Number(a.amount) || 0,
          note: String(a.note || '').slice(0, 60),
          _deleted: false,
          _updatedAt: baseTs,
          _version: 1,
          _deviceId: this.deviceId
        });
      });
    });

    if (entryRecs.length === 0 && advRecs.length === 0 && monthRecs.length === 0 && !legacy.rate) {
      return false;
    }

    const salaryRec = {
      key: 'salary',
      ...createDefaultSalarySettings(),
      currency: legacy.currency || 'EGP',
      formulaMode: legacy.formulaMode || 'monthly26',
      rate: Math.max(0, Number(legacy.rate) || 0),
      goalHours: Math.max(1, Number(legacy.goalHours) || 160),
      standardHours: Math.max(1, Number(legacy.standardHours) || Number(legacy.goalHours) || 160),
      overtimeMultiplier: Math.min(5, Math.max(1, Number(legacy.overtimeMultiplier) || 1.5)),
      _updatedAt: baseTs,
      _version: 1,
      _deviceId: this.deviceId
    };

    const prefRec = {
      key: 'preferences',
      ...createDefaultPreferences(),
      theme: legacy.theme === 'light' ? 'light' : 'dark',
      lang: legacy.lang === 'ar' ? 'ar' : 'en',
      _updatedAt: baseTs,
      _version: 1,
      _deviceId: this.deviceId
    };

    await this.store.putMany('entries', entryRecs);
    await this.store.putMany('advances', advRecs);
    await this.store.putMany('months', monthRecs);
    await this.store.putMany('settings', [salaryRec, prefRec]);

    // Queue all imported legacy records with baseUpdatedAt = 0 so cloud pull decides cleanly
    for (const r of entryRecs) await this._enqueueOp('entries', r.id, 'set', r, 0, 0);
    for (const r of advRecs) await this._enqueueOp('advances', r.id, 'set', r, 0, 0);
    for (const r of monthRecs) await this._enqueueOp('months', r.monthKey, 'set', r, 0, 0);
    await this._enqueueOp('settings', 'salary', 'set', this._stripKey(salaryRec), 0, 0);
    await this._enqueueOp('settings', 'preferences', 'set', this._stripKey(prefRec), 0, 0);
    return true;
  }

  _stripKey(rec) {
    const copy = cleanObj(rec);
    delete copy.key;
    return copy;
  }

  async _enqueueOp(col, docId, type, payload, baseUpdatedAt, baseVersion) {
    const queue = await this.store.getAll('queue');
    const existing = queue.find((q) => q.collection === col && q.docId === docId);
    const op = existing
      ? {
          ...existing,
          type,
          payload: cleanObj(payload),
          updatedAt: Date.now(),
          lastError: ''
        }
      : {
          opId: genId('op'),
          collection: col,
          docId: String(docId),
          type,
          payload: cleanObj(payload),
          baseUpdatedAt: Number(baseUpdatedAt) || 0,
          baseVersion: Number(baseVersion) || 0,
          createdAt: Date.now(),
          updatedAt: Date.now(),
          attempts: 0,
          lastError: ''
        };
    await this.store.put('queue', op);
  }

  _scheduleFlush() {
    clearTimeout(this.flushTimer);
    if (!navigator.onLine) {
      this._refreshCountsAndEmit();
      return;
    }
    this.flushTimer = setTimeout(() => {
      this.flushTimer = null;
      this.flushQueue();
    }, SYNC_DEBOUNCE_MS);
    this._refreshCountsAndEmit();
  }

  // Record-level public mutation APIs
  async saveEntry(entry) {
    const prev = await this.store.get('entries', entry.id);
    const baseUpdatedAt = prev ? Number(prev._updatedAt) || 0 : 0;
    const baseVersion = prev ? Number(prev._version) || 0 : 0;
    const now = Math.max(Date.now(), baseUpdatedAt + 1);
    const rec = {
      id: String(entry.id),
      monthKey: String(entry.monthKey || monthKeyOf(new Date().getFullYear(), new Date().getMonth())),
      day: Number(entry.day) || 1,
      clockIn: String(entry.clockIn || ''),
      clockOut: String(entry.clockOut || ''),
      hours: Number(entry.hours) || 0,
      _deleted: false,
      _updatedAt: now,
      _version: baseVersion + 1,
      _deviceId: this.deviceId
    };
    await this.store.put('entries', rec);
    await this._enqueueOp('entries', rec.id, 'set', rec, baseUpdatedAt, baseVersion);
    this._scheduleFlush();
    return rec;
  }

  async deleteEntry(entryId) {
    const prev = await this.store.get('entries', entryId);
    if (!prev) return null;
    const baseUpdatedAt = Number(prev._updatedAt) || 0;
    const baseVersion = Number(prev._version) || 0;
    const rec = {
      ...prev,
      _deleted: true,
      _updatedAt: Math.max(Date.now(), baseUpdatedAt + 1),
      _version: baseVersion + 1,
      _deviceId: this.deviceId
    };
    await this.store.put('entries', rec);
    await this._enqueueOp('entries', rec.id, 'delete', rec, baseUpdatedAt, baseVersion);
    this._scheduleFlush();
    return rec;
  }

  async saveAdvance(adv) {
    const prev = await this.store.get('advances', adv.id);
    const baseUpdatedAt = prev ? Number(prev._updatedAt) || 0 : 0;
    const baseVersion = prev ? Number(prev._version) || 0 : 0;
    const rec = {
      id: String(adv.id),
      monthKey: String(adv.monthKey),
      day: Number(adv.day) || 1,
      amount: Number(adv.amount) || 0,
      note: String(adv.note || '').slice(0, 60),
      _deleted: false,
      _updatedAt: Math.max(Date.now(), baseUpdatedAt + 1),
      _version: baseVersion + 1,
      _deviceId: this.deviceId
    };
    await this.store.put('advances', rec);
    await this._enqueueOp('advances', rec.id, 'set', rec, baseUpdatedAt, baseVersion);
    this._scheduleFlush();
    return rec;
  }

  async deleteAdvance(advId) {
    const prev = await this.store.get('advances', advId);
    if (!prev) return null;
    const baseUpdatedAt = Number(prev._updatedAt) || 0;
    const baseVersion = Number(prev._version) || 0;
    const rec = {
      ...prev,
      _deleted: true,
      _updatedAt: Math.max(Date.now(), baseUpdatedAt + 1),
      _version: baseVersion + 1,
      _deviceId: this.deviceId
    };
    await this.store.put('advances', rec);
    await this._enqueueOp('advances', rec.id, 'delete', rec, baseUpdatedAt, baseVersion);
    this._scheduleFlush();
    return rec;
  }

  async saveMonthStatus(mk, closed) {
    const prev = await this.store.get('months', mk);
    const baseUpdatedAt = prev ? Number(prev._updatedAt) || 0 : 0;
    const baseVersion = prev ? Number(prev._version) || 0 : 0;
    const now = Math.max(Date.now(), baseUpdatedAt + 1);
    const rec = {
      monthKey: String(mk),
      closed: Boolean(closed),
      closedAt: closed ? now : null,
      _updatedAt: now,
      _version: baseVersion + 1,
      _deviceId: this.deviceId
    };
    await this.store.put('months', rec);
    await this._enqueueOp('months', rec.monthKey, 'set', rec, baseUpdatedAt, baseVersion);
    this._scheduleFlush();
    return rec;
  }

  async saveSalarySettings(settings) {
    const prev = await this.store.get('settings', 'salary');
    const baseUpdatedAt = prev ? Number(prev._updatedAt) || 0 : 0;
    const baseVersion = prev ? Number(prev._version) || 0 : 0;
    const rec = {
      key: 'salary',
      currency: String(settings.currency || 'EGP'),
      formulaMode: String(settings.formulaMode || 'monthly'),
      rate: Math.max(0, Number(settings.rate) || 0),
      goalHours: Math.max(1, Number(settings.goalHours) || 160),
      standardHours: Math.min(400, Math.max(1, Number(settings.standardHours) || Number(settings.goalHours) || 160)),
      overtimeMultiplier: Math.min(5, Math.max(1, Number(settings.overtimeMultiplier) || 1.5)),
      _updatedAt: Math.max(Date.now(), baseUpdatedAt + 1),
      _version: baseVersion + 1,
      _deviceId: this.deviceId
    };
    await this.store.put('settings', rec);
    await this._enqueueOp('settings', 'salary', 'set', this._stripKey(rec), baseUpdatedAt, baseVersion);
    this._scheduleFlush();
    return rec;
  }

  async savePreferences(prefs) {
    const prev = await this.store.get('settings', 'preferences');
    const baseUpdatedAt = prev ? Number(prev._updatedAt) || 0 : 0;
    const baseVersion = prev ? Number(prev._version) || 0 : 0;
    const rec = {
      key: 'preferences',
      theme: prefs.theme === 'light' ? 'light' : 'dark',
      lang: prefs.lang === 'ar' ? 'ar' : 'en',
      _updatedAt: Math.max(Date.now(), baseUpdatedAt + 1),
      _version: baseVersion + 1,
      _deviceId: this.deviceId
    };
    await this.store.put('settings', rec);
    await this._enqueueOp('settings', 'preferences', 'set', this._stripKey(rec), baseUpdatedAt, baseVersion);
    this._scheduleFlush();
    return rec;
  }

  async _commitBatchWrites(ops) {
    for (let i = 0; i < ops.length; i += BATCH_LIMIT) {
      const batch = writeBatch(this.db);
      ops.slice(i, i + BATCH_LIMIT).forEach(({ ref, data, merge }) => {
        batch.set(ref, data, merge ? { merge: true } : undefined);
      });
      await batch.commit();
    }
  }

  async migrateLegacyIfNeeded() {
    if (!navigator.onLine) return { migrated: false, rootData: null };
    const rootSnap = await getDoc(this._rootRef());
    const rootData = rootSnap.exists() ? rootSnap.data() : null;

    // Ensure root metadata exists with user info even for brand-new accounts
    if (!rootData) {
      await setDoc(this._rootRef(), {
        user: { name: this.user.name || '', email: this.user.email || '' },
        schemaVersion: SCHEMA_VERSION,
        createdAt: Date.now(),
        updatedAt: Date.now()
      }, { merge: true });
      return { migrated: false, rootData: null };
    }

    const hasLegacyFields = Boolean(
      (rootData.months && typeof rootData.months === 'object' && Object.keys(rootData.months).length > 0) ||
      rootData.rate !== undefined ||
      rootData.currency !== undefined
    );

    if (Number(rootData.schemaVersion) >= SCHEMA_VERSION && rootData.migratedFromV2At) {
      // Update profile name/email only if missing on root doc
      if ((!rootData.user || !rootData.user.name) && this.user.name) {
        await setDoc(this._rootRef(), {
          user: { name: this.user.name, email: this.user.email || '' },
          updatedAt: Date.now()
        }, { merge: true });
      }
      return { migrated: false, rootData };
    }

    if (!hasLegacyFields) {
      await setDoc(this._rootRef(), {
        user: rootData.user || { name: this.user.name || '', email: this.user.email || '' },
        schemaVersion: SCHEMA_VERSION,
        migratedFromV2At: Date.now(),
        updatedAt: Date.now()
      }, { merge: true });
      return { migrated: false, rootData };
    }

    // Fetch existing v3 subcollections so we NEVER overwrite newer v3 docs during migration
    const [eSnap, aSnap, mSnap, sSnap] = await Promise.all([
      getDocs(this._colRef('entries')),
      getDocs(this._colRef('advances')),
      getDocs(this._colRef('months')),
      getDocs(this._colRef('settings'))
    ]);
    const existingEntries = new Set(eSnap.docs.map((d) => d.id));
    const existingAdv = new Set(aSnap.docs.map((d) => d.id));
    const existingMonths = new Set(mSnap.docs.map((d) => d.id));
    const existingSettings = new Set(sSnap.docs.map((d) => d.id));

    const ts = Number(rootData._meta && rootData._meta.updatedAt) || Date.now();
    const writes = [];

    if (!existingSettings.has('salary')) {
      writes.push({
        ref: this._docRef('settings', 'salary'),
        data: {
          currency: rootData.currency || 'EGP',
          formulaMode: rootData.formulaMode || 'monthly26',
          rate: Math.max(0, Number(rootData.rate) || 0),
          goalHours: Math.max(1, Number(rootData.goalHours) || 160),
          standardHours: Math.max(1, Number(rootData.standardHours) || Number(rootData.goalHours) || 160),
          overtimeMultiplier: Math.min(5, Math.max(1, Number(rootData.overtimeMultiplier) || 1.5)),
          _updatedAt: ts,
          _version: 1,
          _deviceId: 'migration-v2'
        }
      });
    }

    if (!existingSettings.has('preferences')) {
      writes.push({
        ref: this._docRef('settings', 'preferences'),
        data: {
          theme: rootData.theme === 'light' ? 'light' : 'dark',
          lang: rootData.lang === 'ar' ? 'ar' : 'en',
          _updatedAt: ts,
          _version: 1,
          _deviceId: 'migration-v2'
        }
      });
    }

    const months = rootData.months || {};
    Object.entries(months).forEach(([mk, mData]) => {
      if (!mData || typeof mData !== 'object') return;
      if (!existingMonths.has(mk) && mData.closed) {
        writes.push({
          ref: this._docRef('months', mk),
          data: {
            monthKey: mk,
            closed: true,
            closedAt: ts,
            _updatedAt: ts,
            _version: 1,
            _deviceId: 'migration-v2'
          }
        });
      }
      (mData.entries || []).forEach((e) => {
        if (!e || !e.id) return;
        const id = String(e.id);
        if (existingEntries.has(id)) return;
        writes.push({
          ref: this._docRef('entries', id),
          data: {
            id,
            monthKey: mk,
            day: Number(e.day) || 1,
            clockIn: String(e.clockIn || ''),
            clockOut: String(e.clockOut || ''),
            hours: Number(e.hours) || 0,
            _deleted: false,
            _updatedAt: ts,
            _version: 1,
            _deviceId: 'migration-v2'
          }
        });
      });
      (mData.advances || []).forEach((a) => {
        if (!a || !a.id) return;
        const id = String(a.id);
        if (existingAdv.has(id)) return;
        writes.push({
          ref: this._docRef('advances', id),
          data: {
            id,
            monthKey: mk,
            day: Number(a.day) || 1,
            amount: Number(a.amount) || 0,
            note: String(a.note || '').slice(0, 60),
            _deleted: false,
            _updatedAt: ts,
            _version: 1,
            _deviceId: 'migration-v2'
          }
        });
      });
    });

    if (writes.length > 0) {
      await this._commitBatchWrites(writes);
    }

    // Mark migration complete WITHOUT deleting legacy fields (safe backup!)
    await setDoc(this._rootRef(), {
      schemaVersion: SCHEMA_VERSION,
      migratedFromV2At: Date.now(),
      updatedAt: Date.now()
    }, { merge: true });

    return { migrated: true, count: writes.length, rootData };
  }

  async _recordConflict(col, docId, localData, remoteData) {
    const id = `${col}:${docId}`;
    await this.store.put('conflicts', {
      id,
      collection: col,
      docId: String(docId),
      localData: cleanObj(localData),
      remoteData: cleanObj(remoteData),
      detectedAt: Date.now()
    });
  }

  async flushQueue() {
    if (this.destroyed || this.flushing) return;
    if (!navigator.onLine) {
      await this._refreshCountsAndEmit();
      return;
    }

    const queue = (await this.store.getAll('queue')).sort((a, b) => a.createdAt - b.createdAt);
    if (queue.length === 0) {
      await this._refreshCountsAndEmit();
      return;
    }

    this.flushing = true;
    await this._refreshCountsAndEmit();

    let hitNetworkError = false;
    let newConflicts = 0;

    for (const op of queue) {
      if (this.destroyed) break;
      if (!navigator.onLine) {
        hitNetworkError = true;
        break;
      }
      try {
        const ref = this._docRef(op.collection, op.docId);
        const snap = await getDoc(ref);
        const remote = snap.exists() ? snap.data() : null;
        const remoteUpdated = Number(remote && remote._updatedAt) || 0;
        const remoteVersion = Number(remote && remote._version) || 0;
        const remoteDevice = remote && remote._deviceId;

        const semanticType = op.collection === 'settings' ? op.docId : op.collection;
        const hasConflict = Boolean(
          remote &&
          remoteDevice &&
          remoteDevice !== this.deviceId &&
          remoteUpdated > (Number(op.baseUpdatedAt) || 0) &&
          !semanticEqual(semanticType, remote, op.payload)
        );

        if (hasConflict) {
          await this._recordConflict(op.collection, op.docId, op.payload, remote);
          await this.store.delete('queue', op.opId);
          newConflicts += 1;
          continue;
        }

        const nextVersion = Math.max(remoteVersion, Number(op.baseVersion) || 0) + 1;
        const nextUpdatedAt = Math.max(Date.now(), remoteUpdated + 1);
        const finalDoc = {
          ...cleanObj(op.payload),
          _version: nextVersion,
          _updatedAt: nextUpdatedAt,
          _deviceId: this.deviceId
        };

        await setDoc(ref, finalDoc);

        // Update local store with server-reconciled metadata
        if (op.collection === 'settings') {
          await this.store.put('settings', { key: op.docId, ...finalDoc });
        } else {
          await this.store.put(op.collection, finalDoc);
        }
        await this.store.delete('queue', op.opId);
      } catch (err) {
        const code = (err && err.code) || '';
        const msg = (err && err.message) || 'Unknown sync error';
        const isPerm = code === 'permission-denied';
        op.attempts = (op.attempts || 0) + 1;
        op.lastError = msg;
        await this.store.put('queue', op);

        if (isPerm) {
          this.lastError = 'Firestore permission denied — apply firestore.phase1.rules';
          this.onNotify(`Sync permission error: ${msg}`);
          hitNetworkError = false;
          break;
        }
        this.lastError = msg;
        hitNetworkError = true;
        break;
      }
    }

    this.flushing = false;

    const remainingQueue = await this.store.getAll('queue');
    if (remainingQueue.length === 0 && !hitNetworkError) {
      this.retryAttempt = 0;
      if (!this.lastError.includes('permission denied')) this.lastError = '';
      this.lastSyncedAt = Date.now();
      await this.store.setMeta('lastSyncedAt', this.lastSyncedAt);
    } else if (hitNetworkError && navigator.onLine) {
      const wait = SYNC_BACKOFF_MS[Math.min(this.retryAttempt, SYNC_BACKOFF_MS.length - 1)];
      this.retryAttempt += 1;
      clearTimeout(this.retryTimer);
      this.retryTimer = setTimeout(() => this.flushQueue(), wait);
    }

    if (newConflicts > 0) {
      this.onNotify(`${newConflicts} sync conflict(s) need your review.`);
    }

    await this._refreshCountsAndEmit();
  }

  async pullAll() {
    if (this.destroyed || this.pulling || !navigator.onLine) return;
    this.pulling = true;
    await this._refreshCountsAndEmit();

    try {
      const [eSnap, aSnap, mSnap, sSnap, queue, conflicts] = await Promise.all([
        getDocs(this._colRef('entries')),
        getDocs(this._colRef('advances')),
        getDocs(this._colRef('months')),
        getDocs(this._colRef('settings')),
        this.store.getAll('queue'),
        this.store.getAll('conflicts')
      ]);

      const pendingMap = new Map(queue.map((q) => [`${q.collection}:${q.docId}`, q]));
      const conflictSet = new Set(conflicts.map((c) => c.id));
      let changed = false;
      let newConflicts = 0;

      const reconcile = async (col, docId, remoteData, localKeyField) => {
        const key = `${col}:${docId}`;
        if (conflictSet.has(key)) return;
        const localRec = await this.store.get(col, docId);
        const pendingOp = pendingMap.get(key);
        const rUp = Number(remoteData._updatedAt) || 0;
        const lUp = Number(localRec && localRec._updatedAt) || 0;

        if (pendingOp) {
          const semType = col === 'settings' ? docId : col;
          if (
            remoteData._deviceId &&
            remoteData._deviceId !== this.deviceId &&
            rUp > (Number(pendingOp.baseUpdatedAt) || 0) &&
            !semanticEqual(semType, remoteData, pendingOp.payload)
          ) {
            await this._recordConflict(col, docId, pendingOp.payload, remoteData);
            await this.store.delete('queue', pendingOp.opId);
            newConflicts += 1;
          }
          return;
        }

        if (!localRec || rUp > lUp) {
          const saved = { ...remoteData };
          saved[localKeyField] = docId;
          await this.store.put(col, saved);
          changed = true;
        }
      };

      for (const d of eSnap.docs) await reconcile('entries', d.id, d.data(), 'id');
      for (const d of aSnap.docs) await reconcile('advances', d.id, d.data(), 'id');
      for (const d of mSnap.docs) await reconcile('months', d.id, d.data(), 'monthKey');
      for (const d of sSnap.docs) await reconcile('settings', d.id, d.data(), 'key');

      const remQueue = await this.store.getAll('queue');
      if (remQueue.length === 0) {
        this.lastSyncedAt = Date.now();
        this.lastError = '';
        await this.store.setMeta('lastSyncedAt', this.lastSyncedAt);
      }

      if (newConflicts > 0) {
        this.onNotify(`${newConflicts} sync conflict(s) need your review.`);
      }
      if (changed) {
        const snap = await this.loadLocalSnapshot();
        this.onDataChanged(snap);
      }
    } catch (err) {
      const code = (err && err.code) || '';
      const msg = (err && err.message) || 'Unknown sync error';
      this.lastError = code === 'permission-denied'
        ? 'Firestore permission denied — apply firestore.phase1.rules'
        : msg;
    } finally {
      this.pulling = false;
      await this._refreshCountsAndEmit();
    }
  }

  async syncNow(opts = {}) {
    if (this.destroyed) return;
    if (!navigator.onLine) {
      await this._refreshCountsAndEmit();
      if (opts.manual) this.onNotify('Offline: showing saved data from this device.');
      return;
    }
    this.retryAttempt = 0;
    clearTimeout(this.retryTimer);
    try {
      const mig = await this.migrateLegacyIfNeeded();
      if (mig.migrated) this.onNotify('Migration complete');
      await this.flushQueue();
      await this.pullAll();
      if (opts.manual && this.status.state === 'synced') {
        this.onNotify('Sync complete');
      }
    } catch (err) {
      const code = (err && err.code) || '';
      const msg = (err && err.message) || 'Unknown sync error';
      this.lastError = code === 'permission-denied'
        ? 'Firestore permission denied — apply firestore.phase1.rules'
        : msg;
      await this._refreshCountsAndEmit();
    }
  }

  async getConflicts() {
    return this.store.getAll('conflicts');
  }

  async resolveConflict(conflictId, choice) {
    const conflict = await this.store.get('conflicts', conflictId);
    if (!conflict) return;
    const { collection: col, docId, localData, remoteData } = conflict;

    if (choice === 'remote') {
      const rec = { ...cleanObj(remoteData) };
      if (col === 'settings') rec.key = docId;
      else if (col === 'months') rec.monthKey = docId;
      else rec.id = docId;
      await this.store.put(col, rec);
      await this.store.delete('conflicts', conflictId);
    } else {
      const baseUpdated = Number(remoteData && remoteData._updatedAt) || 0;
      const baseVersion = Number(remoteData && remoteData._version) || 0;
      const winning = {
        ...cleanObj(localData),
        _updatedAt: Math.max(Date.now(), baseUpdated + 1),
        _version: baseVersion + 1,
        _deviceId: this.deviceId
      };
      if (col === 'settings') {
        await this.store.put('settings', { key: docId, ...winning });
        await this._enqueueOp(col, docId, 'set', winning, baseUpdated, baseVersion);
      } else if (col === 'months') {
        winning.monthKey = docId;
        await this.store.put('months', winning);
        await this._enqueueOp(col, docId, 'set', winning, baseUpdated, baseVersion);
      } else {
        winning.id = docId;
        await this.store.put(col, winning);
        await this._enqueueOp(col, docId, winning._deleted ? 'delete' : 'set', winning, baseUpdated, baseVersion);
      }
      await this.store.delete('conflicts', conflictId);
      this._scheduleFlush();
    }

    const snap = await this.loadLocalSnapshot();
    this.onDataChanged(snap);
    this.onNotify('Conflict resolved');
    await this._refreshCountsAndEmit();
  }
}
