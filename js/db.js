// IndexedDB layer — robust persistent storage for app state and binary blobs
// (uploaded icons / backgrounds). Plain global functions, no modules.

const DB_NAME = 'nova-dial';
const DB_VERSION = 1;
const STORE_KV = 'kv';
const STORE_BLOBS = 'blobs';

let _db = null;

function openDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (e) => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains(STORE_KV)) db.createObjectStore(STORE_KV);
      if (!db.objectStoreNames.contains(STORE_BLOBS)) db.createObjectStore(STORE_BLOBS);
    };
    req.onsuccess = () => { _db = req.result; resolve(_db); };
    req.onerror = () => reject(req.error || new Error('Failed to open database'));
  });
}

function _store(name, mode) {
  return _db.transaction(name, mode).objectStore(name);
}

function idbGet(store, key) {
  return new Promise((res, rej) => {
    const r = _store(store, 'readonly').get(key);
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}

function idbPut(store, key, value) {
  return new Promise((res, rej) => {
    const tx = _db.transaction(store, 'readwrite');
    tx.objectStore(store).put(value, key);
    tx.oncomplete = () => res();
    tx.onerror = () => rej(tx.error);
    tx.onabort = () => rej(tx.error || new Error('Transaction aborted'));
  });
}

function idbDelete(store, key) {
  return new Promise((res, rej) => {
    const tx = _db.transaction(store, 'readwrite');
    tx.objectStore(store).delete(key);
    tx.oncomplete = () => res();
    tx.onerror = () => rej(tx.error);
  });
}

function idbGetAllEntries(store) {
  return new Promise((res, rej) => {
    const out = [];
    const r = _store(store, 'readonly').openCursor();
    r.onsuccess = (e) => {
      const cur = e.target.result;
      if (cur) { out.push([cur.key, cur.value]); cur.continue(); }
      else res(out);
    };
    r.onerror = () => rej(r.error);
  });
}
