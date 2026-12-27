// Two places to save, same functions:
// - hosted on Claude: private to the signed-in person, in their Claude account
// - anywhere else: on this device, in IndexedDB (drive.js can copy it to Google Drive)
import { SEED_CATEGORIES } from './lib.js';

export const hosted = !!self.claude?.use;
const seeds = SEED_CATEGORIES.map((c, i) => ({ ...c, created: i }));

let changed = () => {};
/** Calls fn after each change the person makes on this device (not changes that sync brings in). */
export const onChange = (fn) => { changed = fn; };

function deviceStore() {
  const opened = new Promise((resolve, reject) => {
    const req = indexedDB.open('jotbox', 2);
    req.onupgradeneeded = (e) => {
      if (e.oldVersion < 1) {
        for (const s of ['categories', 'tasks', 'receipts']) req.result.createObjectStore(s, { keyPath: 'id' });
        seeds.forEach((c) => req.transaction.objectStore('categories').add(c));
      }
      // Remembers deletions, so that sync does not bring deleted items back.
      req.result.createObjectStore('gone', { keyPath: ['store', 'id'] });
    };
    req.onsuccess = () => { req.result.onversionchange = () => req.result.close(); resolve(req.result); };
    req.onerror = () => reject(req.error);
  });
  const run = async (stores, mode, fn) => {
    const tx = (await opened).transaction(stores, mode);
    return new Promise((resolve, reject) => {
      const req = fn(...stores.map((s) => tx.objectStore(s)));
      tx.oncomplete = () => resolve(req?.result);
      tx.onerror = tx.onabort = () => reject(tx.error);
    });
  };
  return {
    all: (s) => run([s], 'readonly', (o) => o.getAll()),
    put: async (s, v) => { await run([s], 'readwrite', (o) => o.put({ ...v, updated: Date.now() })); changed(); },
    del: async (s, id) => {
      await run([s, 'gone'], 'readwrite', (o, gone) => { o.delete(id); gone.put({ store: s, id, updated: Date.now() }); });
      changed();
    },
    savePhoto: async (blob) => blob,
    dropPhoto: async () => {},
    async exportRows(s) {
      const [rows, gone] = await Promise.all([run([s], 'readonly', (o) => o.getAll()), run(['gone'], 'readonly', (o) => o.getAll())]);
      return [...rows.map((r) => ({ ...r, updated: r.updated || 0 })),
        ...gone.filter((g) => g.store === s).map((g) => ({ id: g.id, updated: g.updated, gone: true }))];
    },
    /** Saves a row from sync, unless the item changed here since `seen`. Resolves whether it was saved. */
    async applyRow(s, row, seen) {
      let saved = false;
      await run([s, 'gone'], 'readwrite', (o, gone) => {
        o.get(row.id).onsuccess = (e) => {
          gone.get([s, row.id]).onsuccess = (g) => {
            const now = e.target.result ? e.target.result.updated || 0 : g.target.result?.updated;
            if (now !== seen) return;
            saved = true;
            if (row.gone) { o.delete(row.id); gone.put({ store: s, id: row.id, updated: row.updated }); } else { o.put(row); gone.delete([s, row.id]); }
          };
        };
      });
      return saved;
    },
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

export const { all, put, del, savePhoto, dropPhoto, exportRows, applyRow } = hosted ? claudeStore() : deviceStore();

/** An address for a photo, whichever way it is stored. Call releaseUrl when finished. */
export const photoUrl = (p) => (p.asset ? `/_blob/${encodeURIComponent(p.asset)}` : URL.createObjectURL(p));
export const releaseUrl = (u) => { if (u?.startsWith('blob:')) URL.revokeObjectURL(u); };
