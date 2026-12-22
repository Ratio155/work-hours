// js/services/sync-engine.js — Phase 1 Offline Write Queue, Conflict Resolution & Firestore Sync
import { fbFns } from '../firebase.js';
import { idbGetAll, idbPut, idbDelete, idbClear } from './idb.js';

export class SyncEngine {
  constructor({ db = null, uid = null, onStatusChange = () => {} }) {
    this.db = db;
    this.uid = uid;
    this.onStatusChange = onStatusChange;
    this.state = 'local'; // 'local' | 'synced' | 'syncing' | 'offline' | 'error'
    this.pendingCount = 0;
    this.lastSyncAt = null;
    this.lastError = null;
    this.flushing = false;
  }

  setCloud(db, uid) {
    this.db = db;
    this.uid = uid;
    this.refreshState();
  }

  isCloudReady() {
    return Boolean(this.db && this.uid);
  }

  async refreshState() {
    const q = await idbGetAll('syncQueue');
    this.pendingCount = q.length;
    if (!this.isCloudReady()) {
      this.state = 'local';
    } else if (!navigator.onLine) {
      this.state = 'offline';
    } else if (this.flushing) {
      this.state = 'syncing';
    } else if (this.lastError) {
      this.state = 'error';
    } else {
      this.state = 'synced';
    }
    this.onStatusChange(this.getSnapshot());
  }

  getSnapshot() {
    return {
      state: this.state,
      pendingCount: this.pendingCount,
      lastSyncAt: this.lastSyncAt,
      lastError: this.lastError,
      online: navigator.onLine,
      cloudEnabled: this.isCloudReady()
    };
  }

  async enqueue({ op, path, data = null }) {
    const qid = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    await idbPut('syncQueue', {
      qid,
      op, // 'set' | 'delete'
      path, // relative path inside Firestore, e.g. users/{uid}/entries/2026-12-22
      data,
      attempts: 0,
      lastError: null,
      createdAt: Date.now()
    });
    await this.refreshState();
    return qid;
  }

  async applyRemoteOp(item) {
    const segments = item.path.split('/').filter(Boolean);
    const ref = fbFns.doc(this.db, ...segments);
    if (item.op === 'delete') {
      await fbFns.deleteDoc(ref);
      return;
    }
    await fbFns.setDoc(ref, item.data, { merge: true });
  }

  async flushQueue() {
    if (!this.isCloudReady() || !navigator.onLine || this.flushing) {
      await this.refreshState();
      return { processed: 0, failed: 0 };
    }

    this.flushing = true;
    this.lastError = null;
    await this.refreshState();

    let processed = 0;
    let failed = 0;
    const queue = (await idbGetAll('syncQueue')).sort((a, b) => a.createdAt - b.createdAt);

    for (const item of queue) {
      try {
        await this.applyRemoteOp(item);
        await idbDelete('syncQueue', item.qid);
        processed += 1;
      } catch (err) {
        failed += 1;
        item.attempts = (item.attempts || 0) + 1;
        item.lastError = err?.message || String(err);
        await idbPut('syncQueue', item);
        this.lastError = item.lastError;
      }
    }

    this.flushing = false;
    if (failed === 0) {
      this.lastSyncAt = Date.now();
      this.lastError = null;
    }
    await this.refreshState();
    return { processed, failed };
  }

  async writeRecord({ op, path, data }) {
    if (!this.isCloudReady()) return { queued: false, localOnly: true };
    if (!navigator.onLine) {
      await this.enqueue({ op, path, data });
      return { queued: true, localOnly: false };
    }
    try {
      await this.applyRemoteOp({ op, path, data });
      this.lastSyncAt = Date.now();
      this.lastError = null;
      await this.refreshState();
      return { queued: false, synced: true };
    } catch (err) {
      this.lastError = err?.message || String(err);
      await this.enqueue({ op, path, data });
      return { queued: true, error: this.lastError };
    }
  }

  // Last-write-wins merge based on updatedAt epoch-ms
  mergeByTimestamp(localItems = [], remoteItems = []) {
    const map = new Map();
    for (const item of localItems) {
      if (item?.id) map.set(item.id, item);
    }
    for (const remote of remoteItems) {
      if (!remote?.id) continue;
      const local = map.get(remote.id);
      const localTs = Number(local?.updatedAt) || 0;
      const remoteTs = Number(remote?.updatedAt) || 0;
      if (!local || remoteTs >= localTs) {
        map.set(remote.id, remote);
      }
    }
    return [...map.values()];
  }

  async clearQueue() {
    await idbClear('syncQueue');
    this.lastError = null;
    await this.refreshState();
  }
}
