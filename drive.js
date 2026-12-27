// Keeps this device and a "Jotbox" folder in the owner's Google Drive the same.
// - Every item carries the time it last changed; the newest copy wins, deletions included.
// - Permission is drive.file: only files Jotbox itself created can be seen.
// - Sign-in is a full-page redirect, because pop-ups are unreliable in installed iPhone apps.
import { exportRows, applyRow } from './store.js';
import { GOOGLE_CLIENT_ID } from './config.js';

const SCOPE = 'https://www.googleapis.com/auth/drive.file';
const API = 'https://www.googleapis.com/drive/v3/files';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files';
const STORES = ['categories', 'tasks', 'receipts'];
const DAY = 864e5;

const read = (k) => { try { return JSON.parse(localStorage.getItem(`drive.${k}`)); } catch { return null; } };
const write = (k, v) => { try { if (v === null) localStorage.removeItem(`drive.${k}`); else localStorage.setItem(`drive.${k}`, JSON.stringify(v)); } catch { /* not remembered */ } };

const problem = (code) => Object.assign(new Error(code), { code });
const token = () => { const t = read('token'); return t && t.until > Date.now() ? t.value : null; };
export const status = () => ({ connected: !!read('on'), signedIn: !!token(), last: read('last'), waiting: !!read('waiting') });
export const markChanged = () => write('waiting', true);

export function signIn() {
  const state = crypto.randomUUID();
  write('state', state);
  location.assign('https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams({
    client_id: GOOGLE_CLIENT_ID, redirect_uri: new URL('./', location.href).href, response_type: 'token', scope: SCOPE, state,
  }));
}

/** Handles the return from Google. Gives null when this is not one, else 'ok' or a problem code. */
export function finishSignIn() {
  const p = new URLSearchParams(location.hash.slice(1));
  if (!p.has('state') || !(p.has('access_token') || p.has('error'))) return null;
  history.replaceState(null, '', location.pathname); // keep the key out of the address and history
  const expected = read('state');
  write('state', null);
  if (!expected || p.get('state') !== expected) return 'mismatch';
  if (p.has('error')) return 'refused';
  if (!(p.get('scope') || '').split(' ').includes(SCOPE)) return 'no-drive';
  write('token', { value: p.get('access_token'), until: Date.now() + (Number(p.get('expires_in') || 3600) - 60) * 1000 });
  write('on', true);
  return 'ok';
}

/** {name, email, used, limit} of the connected Google account, or null. */
export const account = () => read('who');

export function disconnect() {
  for (const k of ['who', 'token', 'on', 'last', 'waiting', 'state']) write(k, null);
}

async function call(url, opts = {}) {
  const key = token();
  if (!key) throw problem('signed-out');
  let res;
  try { res = await fetch(url, { ...opts, headers: { ...opts.headers, Authorization: `Bearer ${key}` } }); } catch { throw problem('offline'); }
  if (res.ok) return res;
  if (res.status === 401) { write('token', null); throw problem('signed-out'); }
  const reason = (await res.json().catch(() => null))?.error?.errors?.[0]?.reason;
  if (reason === 'storageQuotaExceeded') throw problem('full');
  if (reason === 'accessNotConfigured') throw problem('api-off');
  throw problem(`drive-${res.status}`);
}
const json = async (url, opts) => (await call(url, opts)).json();
const sendJson = (method, body) => ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

async function listFiles() {
  const files = [];
  let pageToken = '';
  do {
    const page = await json(`${API}?` + new URLSearchParams({
      q: 'trashed = false', pageSize: 1000, orderBy: 'createdTime', fields: 'nextPageToken,files(id,createdTime,appProperties)', ...(pageToken && { pageToken }),
    }));
    files.push(...page.files);
    pageToken = page.nextPageToken;
  } while (pageToken);
  const kind = (k) => files.filter((f) => f.appProperties?.jotbox === k);
  return { folder: kind('folder')[0]?.id, data: kind('data'), photos: kind('photo') };
}

async function createFile(meta, blob) {
  const edge = `jotbox-${crypto.randomUUID()}`;
  const body = new Blob([`--${edge}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${edge}\r\nContent-Type: ${blob.type}\r\n\r\n`, blob, `\r\n--${edge}--`]);
  return (await json(`${UPLOAD}?uploadType=multipart&fields=id`, { method: 'POST', headers: { 'Content-Type': `multipart/related; boundary=${edge}` }, body })).id;
}

// Only accept rows shaped like ours, since ids and colours are written into the page.
const okRow = (r) => r && typeof r === 'object' && /^[\w-]{1,64}$/.test(r.id) && Number.isFinite(r.updated)
  && (r.gone || r.color === undefined || /^#[0-9a-f]{6}$/i.test(r.color));

async function readData(files) {
  const rows = new Map();
  for (const f of files) {
    const data = await json(`${API}/${f.id}?alt=media`).catch((e) => { throw e.code ? e : problem('damaged'); });
    if (data?.app !== 'jotbox' || !data.items) throw problem('damaged'); // never overwrite what we can't read
    if (data.version !== 1) throw problem('newer');
    for (const s of STORES) for (const r of data.items[s] || []) {
      if (!okRow(r)) continue;
      const had = rows.get(`${s}/${r.id}`);
      if (!had || r.updated > had.updated) rows.set(`${s}/${r.id}`, r);
    }
  }
  return rows;
}

const forDrive = ({ photo, ...row }) => row;
const pack = (rows) => {
  const items = Object.fromEntries(STORES.map((s) => [s, []]));
  for (const key of [...rows.keys()].sort()) items[key.split('/')[0]].push(rows.get(key));
  return JSON.stringify({ app: 'jotbox', version: 1, items });
};

async function run() {
  write('waiting', false); // anything changed from here on sets it again
  const files = await listFiles();
  const remote = await readData(files.data);
  const local = new Map();
  for (const s of STORES) for (const r of await exportRows(s)) local.set(`${s}/${r.id}`, r);

  const inDrive = new Set(files.photos.map((f) => f.id));
  let folder = files.folder;
  const needFolder = async () => (folder ??= (await json(`${API}?fields=id`, sendJson('POST', {
    name: 'Jotbox', mimeType: 'application/vnd.google-apps.folder', appProperties: { jotbox: 'folder' } }))).id);

  const merged = new Map();
  let changedHere = false;
  for (const key of new Set([...local.keys(), ...remote.keys()])) {
    const [store, id] = key.split('/');
    const mine = local.get(key), theirs = remote.get(key);
    const useTheirs = !!theirs && (!mine || theirs.updated >= mine.updated);
    const row = { ...(useTheirs ? theirs : mine) };
    let differs = useTheirs && (!mine || JSON.stringify(forDrive(mine), Object.keys(forDrive(mine)).sort()) !== JSON.stringify(theirs, Object.keys(theirs).sort()));

    if (store === 'receipts' && !row.gone) {
      // The copy on this device, if it is the photo this version of the receipt means.
      let blob = mine?.photo && (!useTheirs || mine.photoFile === row.photoFile || (!row.photoFile && theirs.updated === mine.updated)) ? mine.photo : null;
      if (!blob && row.photoFile && inDrive.has(row.photoFile)) {
        blob = await (await call(`${API}/${row.photoFile}?alt=media`)).blob();
        differs = true;
      } else if (blob && !inDrive.has(row.photoFile)) {
        row.photoFile = await createFile({ name: `${(row.title || 'Receipt').slice(0, 80)}.jpg`, parents: [await needFolder()], appProperties: { jotbox: 'photo', receipt: id } }, blob);
        inDrive.add(row.photoFile);
        differs = true;
      }
      row.photo = blob;
    }
    if (differs && await applyRow(store, row, mine?.updated)) changedHere = true;
    merged.set(key, forDrive(row));
  }

  const packed = pack(merged);
  if (!files.data.length) {
    await createFile({ name: 'jotbox-data.json', parents: [await needFolder()], appProperties: { jotbox: 'data' } }, new Blob([packed], { type: 'application/json' }));
  } else if (packed !== pack(remote) || files.data.length > 1) {
    await call(`${UPLOAD}/${files.data[0].id}?uploadType=media`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: packed });
  }

  // Photos of deleted or replaced receipts go to Drive's bin, where they can still be recovered.
  for (const f of files.photos) {
    const r = merged.get(`receipts/${f.appProperties.receipt}`);
    if (r && (r.gone || r.photoFile !== f.id) && Date.now() - Date.parse(f.createdTime) > DAY) await call(`${API}/${f.id}`, sendJson('PATCH', { trashed: true }));
  }
  const about = await json('https://www.googleapis.com/drive/v3/about?fields=user(displayName,emailAddress),storageQuota(limit,usage)').catch(() => null); // only for show
  if (about?.user) write('who', { name: about.user.displayName, email: about.user.emailAddress, used: +about.storageQuota?.usage || 0, limit: +about.storageQuota?.limit || 0 });
  write('last', Date.now());
  return changedHere;
}

let running = null;
/** Resolves true when something on this device changed. Rejects with a .code. */
export function sync() {
  running ??= run().catch((e) => { markChanged(); throw e; }).finally(() => { running = null; });
  return running;
}
