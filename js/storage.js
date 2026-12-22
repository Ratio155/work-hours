import { DB_NAME_PREFIX, DB_VERSION } from './config.js';

const STORES = {
  entries: 'id',
  advances: 'id',
  months: 'monthKey',
  settings: 'key',
  queue: 'opId',
  conflicts: 'id',
  meta: 'key'
};

export class LocalStore {
  constructor(uid) {
    this.uid = uid;
    this.dbName = `${DB_NAME_PREFIX}${uid}`;
    this.db = null;
    this.backend = 'IndexedDB';
    this.fallbackPrefix = `wt_idb_fb_${uid}_`;
  }

  async open() {
    if (this.db) return this.backend;
    if (typeof indexedDB === 'undefined') {
      this.backend = 'localStorage';
      return this.backend;
    }
    try {
      this.db = await new Promise((resolve, reject) => {
        const req = indexedDB.open(this.dbName, DB_VERSION);
        req.onupgradeneeded = () => {
          const db = req.result;
          Object.entries(STORES).forEach(([name, keyPath]) => {
            if (!db.objectStoreNames.contains(name)) {
              const store = db.createObjectStore(name, { keyPath });
              if (name === 'entries' || name === 'advances') {
                store.createIndex('monthKey', 'monthKey', { unique: false });
              }
              if (name === 'queue') {
                store.createIndex('createdAt', 'createdAt', { unique: false });
              }
            }
          });
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error || new Error('IndexedDB open failed'));
        req.onblocked = () => reject(new Error('IndexedDB blocked'));
      });
      this.backend = 'IndexedDB';
    } catch (err) {
      this.db = null;
      this.backend = 'localStorage';
    }
    return this.backend;
  }

  close() {
    if (this.db) {
      this.db.close();
      this.db = null;
    }
  }

  _fbKey(store) {
    return `${this.fallbackPrefix}${store}`;
  }

  _fbReadMap(store) {
    try {
      return JSON.parse(localStorage.getItem(this._fbKey(store)) || '{}');
    } catch (err) {
      return {};
    }
  }

  _fbWriteMap(store, map) {
    try {
      localStorage.setItem(this._fbKey(store), JSON.stringify(map));
    } catch (err) { /* ignore quota errors */ }
  }

  async getAll(store) {
    await this.open();
    if (!this.db) {
      return Object.values(this._fbReadMap(store));
    }
    return new Promise((resolve, reject) => {
      const tx = this.db.transaction(store, 'readonly');
      const req = tx.objectStore(store).getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    });
  }

  async get(store, key) {
    await this.open();
    if (!this.db) {
      const map = this._fbReadMap(store);
      return Object.prototype.hasOwnProperty.call(map, key) ? map[key] : null;
    }
    return new Promise((resolve, reject) => {
      const tx = this.db.transaction(store, 'readonly');
      const req = tx.objectStore(store).get(key);
      req.onsuccess = () => resolve(req.result === undefined ? null : req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async put(store, record) {
    await this.open();
    if (!this.db) {
      const map = this._fbReadMap(store);
      map[String(record[STORES[store]])] = record;
      this._fbWriteMap(store, map);
      return record;
    }
    return new Promise((resolve, reject) => {
      const tx = this.db.transaction(store, 'readwrite');
      tx.objectStore(store).put(record);
      tx.oncomplete = () => resolve(record);
      tx.onerror = () => reject(tx.error);
    });
  }

  async putMany(store, records) {
    if (!records || records.length === 0) return;
    await this.open();
    if (!this.db) {
      const map = this._fbReadMap(store);
      const kp = STORES[store];
      records.forEach((r) => { map[String(r[kp])] = r; });
      this._fbWriteMap(store, map);
      return;
    }
    return new Promise((resolve, reject) => {
      const tx = this.db.transaction(store, 'readwrite');
      const os = tx.objectStore(store);
      records.forEach((r) => os.put(r));
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  async delete(store, key) {
    await this.open();
    if (!this.db) {
      const map = this._fbReadMap(store);
      delete map[String(key)];
      this._fbWriteMap(store, map);
      return;
    }
    return new Promise((resolve, reject) => {
      const tx = this.db.transaction(store, 'readwrite');
      tx.objectStore(store).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  async getMeta(key, defaultVal = null) {
    const rec = await this.get('meta', key);
    return rec ? rec.value : defaultVal;
  }

  async setMeta(key, value) {
    return this.put('meta', { key, value });
  }
}
