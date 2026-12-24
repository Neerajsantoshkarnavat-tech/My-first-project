// Two places to save, same functions:
// - hosted on Claude: private to the signed-in person, in their Claude account
// - anywhere else: on this device, in IndexedDB
import { SEED_CATEGORIES } from './lib.js';

export const hosted = !!self.claude?.use;
const seeds = SEED_CATEGORIES.map((c, i) => ({ ...c, created: i }));

function deviceStore() {
  const opened = new Promise((resolve, reject) => {
    const req = indexedDB.open('jotbox', 1);
    req.onupgradeneeded = () => {
      for (const s of ['categories', 'tasks', 'receipts']) req.result.createObjectStore(s, { keyPath: 'id' });
      seeds.forEach((c) => req.transaction.objectStore('categories').add(c));
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  const run = async (s, mode, fn) => {
    const tx = (await opened).transaction(s, mode);
    return new Promise((resolve, reject) => {
      const req = fn(tx.objectStore(s));
      tx.oncomplete = () => resolve(req.result);
      tx.onerror = tx.onabort = () => reject(tx.error);
    });
  };
  return {
    all: (s) => run(s, 'readonly', (o) => o.getAll()),
    put: (s, v) => run(s, 'readwrite', (o) => o.put(v)),
    del: (s, id) => run(s, 'readwrite', (o) => o.delete(id)),
    savePhoto: async (blob) => blob,
    dropPhoto: async () => {},
  };
}

function claudeStore() {
  const ready = (async () => {
    const [db, user] = await Promise.all([self.claude.use('db'), self.claude.use('user')]);
    const id = await user?.id();
    if (!db || !id) throw new Error('signed-out');
    return (s) => db.collection(`data/users/${id}/lists/${s}`);
  })();
  const isSeed = (id) => seeds.some((c) => c.id === id);
  const put = async (s, v) => { await (await ready)(s).doc(v.id).set(v); };
  return {
    async all(s) {
      const snap = await (await ready)(s).get();
      const rows = new Map((s === 'categories' ? seeds : []).map((c) => [c.id, c]));
      snap.docs.forEach((d) => rows.set(d.id, { ...d.data() }));
      return [...rows.values()].filter((r) => !r.deleted);
    },
    put,
    // Starter categories are built in, so deleting one leaves a marker.
    del: async (s, id) => (s === 'categories' && isSeed(id) ? put(s, { id, deleted: true }) : (await ready)(s).doc(id).delete()),
    async savePhoto(blob) {
      const assets = await self.claude.use('assets');
      if (!assets) throw new Error('Photo uploads are unavailable');
      return { asset: (await assets.upload(blob)).id };
    },
    async dropPhoto(photo) { if (photo?.asset) await (await self.claude.use('assets'))?.delete(photo.asset); },
  };
}

export const { all, put, del, savePhoto, dropPhoto } = hosted ? claudeStore() : deviceStore();

/** An address for a photo, whichever way it is stored. Call releaseUrl when finished. */
export const photoUrl = (p) => (p.asset ? `/_blob/${encodeURIComponent(p.asset)}` : URL.createObjectURL(p));
export const releaseUrl = (u) => { if (u?.startsWith('blob:')) URL.revokeObjectURL(u); };
