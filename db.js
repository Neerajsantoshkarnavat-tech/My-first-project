// Everything is stored on the device in IndexedDB; nothing is uploaded.
import { SEED_CATEGORIES } from './lib.js';

const opened = new Promise((resolve, reject) => {
  const req = indexedDB.open('jotbox', 1);
  req.onupgradeneeded = () => {
    for (const s of ['categories', 'tasks', 'receipts']) req.result.createObjectStore(s, { keyPath: 'id' });
    const cats = req.transaction.objectStore('categories');
    SEED_CATEGORIES.forEach((c, i) => cats.add({ ...c, created: i }));
  };
  req.onsuccess = () => resolve(req.result);
  req.onerror = () => reject(req.error);
});

async function run(stores, mode, fn) {
  const tx = (await opened).transaction(stores, mode);
  return new Promise((resolve, reject) => {
    const req = fn(tx);
    tx.oncomplete = () => resolve(req?.result);
    tx.onerror = tx.onabort = () => reject(tx.error);
  });
}

export const all = (s) => run([s], 'readonly', (tx) => tx.objectStore(s).getAll());
export const put = (s, v) => run([s], 'readwrite', (tx) => tx.objectStore(s).put(v));
export const del = (s, id) => run([s], 'readwrite', (tx) => tx.objectStore(s).delete(id));
export const delCategory = (id, taskIds) => run(['categories', 'tasks'], 'readwrite', (tx) => {
  tx.objectStore('categories').delete(id);
  taskIds.forEach((t) => tx.objectStore('tasks').delete(t));
});
