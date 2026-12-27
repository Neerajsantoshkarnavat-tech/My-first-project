import * as db from './store.js';
import { canListen, listen } from './voice.js';
import { readPhoto } from './scan.js';
import { GOOGLE_CLIENT_ID } from './config.js';
import { COLORS, guessCategory, soundsUrgent, byPriority, toTimestamp, toFields, buildIcs, googleUrl } from './lib.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const uid = () => crypto.randomUUID();
const when = (ts) => new Date(ts).toLocaleString([], { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
const PRI = { 1: 'Low', 2: 'Normal', 3: 'High' };
const TICK = '<i><svg viewBox="0 0 24 24"><path d="M5 12l5 5 9-10"/></svg></i>';
const state = { categories: [], tasks: [], receipts: [] };

const find = (store, id) => state[store].find((x) => x.id === id);
async function save(store, item) {
  await db.put(store, item);
  const i = state[store].findIndex((x) => x.id === item.id);
  if (i < 0) state[store].push(item); else state[store][i] = item;
  render();
}
async function remove(store, id) {
  await db.del(store, id);
  state[store] = state[store].filter((x) => x.id !== id);
  render();
}

let toastTimer;
function toast(msg) {
  $('toast').textContent = msg;
  $('toast').classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('toast').classList.remove('show'), 3000);
}
const fail = (e) => { console.error(e); toast(db.hosted ? 'That could not be saved. Check your connection and try again.' : 'That could not be saved. Your phone may be low on storage.'); };

let answer;
function ask(question, yes = 'Delete') {
  $('askText').textContent = question;
  $('askYes').textContent = yes;
  $('askDlg').showModal();
  return new Promise((resolve) => { answer = resolve; });
}
$('askYes').onclick = () => { answer(true); $('askDlg').close(); };
$('askDlg').addEventListener('close', () => answer(false)); // no effect after a yes

/* ---------- Screens ---------- */
let photoUrls = [];
const route = () => location.hash.slice(1);
const currentCat = () => find('categories', route().replace(/^c-/, ''));
const isDue = (r) => r.at && !r.done && r.at - r.lead * 60e3 <= Date.now();

function render() {
  photoUrls.forEach(db.releaseUrl);
  photoUrls = [];
  const cat = currentCat();
  $('improve').hidden = route() === 'receipts' || !!cat;
  $('view').innerHTML = route() === 'receipts' ? receiptsView() : cat ? categoryView(cat) : homeView();
}

function homeView() {
  const open = state.tasks.filter((t) => !t.done);
  const upcoming = state.receipts.filter((r) => r.at && !r.done).sort((a, b) => a.at - b.at);
  const tiles = [...state.categories].sort(byPriority).map((c) => {
    const mine = open.filter((t) => t.cat === c.id).sort(byPriority);
    return `<button class="tile" style="background:${esc(c.color)}" data-act="open-cat" data-id="${esc(c.id)}">
      <span class="top"><b>${mine.length}</b>${c.priority === 3 ? '<span class="flag">High</span>' : c.priority === 1 ? '<span class="flag">Low</span>' : ''}</span>
      <strong>${esc(c.name)}</strong><small>${mine[0] ? esc(mine[0].text) : 'Nothing to do'}</small></button>`;
  }).join('');
  return `<h1>Jotbox</h1><p class="sub">${open.length ? `${open.length} ${open.length === 1 ? 'thing' : 'things'} to do` : 'Tap the red button and say a task'}</p>
    ${upcoming.filter(isDue).map((r) => `<button class="due" data-act="edit-receipt" data-id="${r.id}"><b>${esc(r.title)}</b>${when(r.at)}</button>`).join('')}
    <div class="tiles">${tiles}
      <button class="tile add" data-act="new-cat">Add category</button>
      <button class="tile wide" data-act="open-receipts"><b>${state.receipts.length}</b><strong>Receipts and appointments</strong>
        <small>${upcoming[0] ? `Next: ${esc(upcoming[0].title)}, ${when(upcoming[0].at)}` : 'No appointments coming up'}</small></button>
    </div>`;
}

const bar = (extra = '') => `<div class="bar"><button class="link" data-act="home">All categories</button>${extra}</div>`;

function categoryView(c) {
  const mine = state.tasks.filter((t) => t.cat === c.id).sort(byPriority);
  const row = (t) => `<li class="task ${t.done ? 'done' : ''}">
    <button class="check" data-act="toggle" data-id="${t.id}" aria-pressed="${t.done}" aria-label="Done: ${esc(t.text)}">${TICK}</button>
    <button class="body" data-act="edit-task" data-id="${t.id}">${esc(t.text)}</button>
    ${t.priority !== 2 ? `<span class="pri p${t.priority}">${PRI[t.priority]}</span>` : ''}</li>`;
  const open = mine.filter((t) => !t.done), done = mine.filter((t) => t.done);
  return `${bar('<button class="link" data-act="edit-cat">Edit category</button>')}<h1>${esc(c.name)}</h1>
    ${open.length ? `<ul class="list">${open.map(row).join('')}</ul>` : '<p class="empty">Nothing to do here. Tap the red button to add something by voice.</p>'}
    ${done.length ? `<h2 class="group">Done</h2><ul class="list">${done.map(row).join('')}</ul><button class="link" data-act="clear-done">Clear done tasks</button>` : ''}`;
}

function receiptsView() {
  const rank = (r) => (r.done ? 2 : r.at ? 0 : 1);
  const list = [...state.receipts].sort((a, b) => rank(a) - rank(b) || (a.at || 0) - (b.at || 0) || b.created - a.created);
  return `${bar()}<h1>Receipts and appointments</h1>${list.length ? '' : '<p class="empty">No receipts yet. Tap Scan below to photograph a receipt or flyer.</p>'}
    ${list.map((r) => {
      let thumb = '<span class="thumb" style="display:grid;place-items:center">No photo</span>';
      if (r.photo) {
        const url = db.photoUrl(r.photo);
        photoUrls.push(url);
        thumb = `<button class="thumb" data-act="photo" data-id="${r.id}" aria-label="View photo for ${esc(r.title)}"><img src="${esc(url)}" alt=""></button>`;
      }
      return `<article class="rec">${thumb}<div class="info"><strong>${esc(r.title)}</strong>
        ${r.at ? `<p>${when(r.at)}${r.done ? ' (done)' : ''}</p>` : ''}${r.notes ? `<p class="sub">${esc(r.notes)}</p>` : ''}
        <div class="acts"><button class="link" data-act="edit-receipt" data-id="${r.id}">Edit</button>
        ${r.at && !r.done ? `<button class="link" data-act="calendar" data-id="${r.id}">${r.inCalendar ? 'Add to calendar again' : 'Set phone reminder'}</button>` : ''}
        ${r.at ? `<button class="link" data-act="receipt-done" data-id="${r.id}">${r.done ? 'Reopen' : 'Mark done'}</button>` : ''}</div></div></article>`;
    }).join('')}`;
}

/* ---------- Shared form bits ---------- */
const seg = {};
document.querySelectorAll('[data-seg]').forEach((el) => {
  const name = el.dataset.seg;
  el.innerHTML = [1, 2, 3].map((n) => `<button type="button" data-n="${n}">${PRI[n]}</button>`).join('');
  const set = (n) => { seg[name] = n; for (const b of el.children) b.setAttribute('aria-pressed', +b.dataset.n === n); };
  el.onclick = (e) => { const b = e.target.closest('button'); if (b) { set(+b.dataset.n); if (name === 'taskPri') draft.priTouched = true; } };
  seg[`${name}Set`] = set;
});
document.querySelectorAll('[data-close]').forEach((b) => { b.onclick = () => b.closest('dialog').close(); });

/* ---------- Task sheet and voice ---------- */
let draft = {}, listening = null;

function pickCat(id) {
  draft.cat = id;
  $('taskCats').innerHTML = [...state.categories].sort(byPriority).map((c) =>
    `<button type="button" data-id="${esc(c.id)}" style="--c:${esc(c.color)}" aria-pressed="${c.id === id}">${esc(c.name)}</button>`).join('');
}
function autoSort() {
  const text = $('taskText').value;
  if (!draft.catTouched) {
    const guess = guessCategory(text, state.categories);
    if (guess && guess !== draft.cat) pickCat(guess);
  }
  if (!draft.priTouched && soundsUrgent(text)) seg.taskPriSet(3);
}
function openTask(task, speak) {
  if (!state.categories.length) return toast('Add a category first.');
  const here = currentCat();
  draft = { task, catTouched: !!(task || here), priTouched: !!task };
  $('taskTitle').textContent = task ? 'Edit task' : 'New task';
  $('taskText').value = task?.text || '';
  $('taskDel').hidden = !task;
  $('recMsg').textContent = '';
  const fallback = find('categories', 'chores') || [...state.categories].sort(byPriority)[0];
  pickCat(task?.cat || here?.id || fallback.id);
  seg.taskPriSet(task?.priority || 2);
  $('taskDlg').showModal();
  if (speak) startVoice(); else if (!task) $('taskText').focus();
}

const IOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const KEYBOARD_TIP = `Tap the text box, then tap the microphone on your keyboard${IOS ? ' (bottom right)' : ''} and speak.`;
// Installed iPhone apps can turn the mic on yet never get any words; Safari itself does.
const INSTALLED_IOS = IOS && navigator.standalone === true;
const SAFARI_TIP = 'iPhone may be blocking voice in the installed app. Open Jotbox in Safari and tap the red button there.';
function micState(on) {
  $('recBtn').classList.toggle('on', on);
  $('recBtn').setAttribute('aria-label', on ? 'Stop listening' : 'Start listening');
}
function startVoice() {
  if (!canListen) { $('recMsg').textContent = `This browser can't listen directly. ${KEYBOARD_TIP}`; return; }
  const before = $('taskText').value.trim();
  micState(true);
  $('recMsg').textContent = 'Listening. Say your task.';
  listening = listen({
    onText(t) { $('taskText').value = before ? `${before} ${t}` : t.charAt(0).toUpperCase() + t.slice(1); autoSort(); },
    onEnd(reason) {
      listening = null;
      micState(false);
      $('recMsg').textContent = reason === 'ok' ? 'Check it, then save. Tap the mic to add more.'
        : reason === 'no-speech' ? `No words came through. ${INSTALLED_IOS ? SAFARI_TIP : `Tap the mic to try again, or: ${KEYBOARD_TIP}`}`
        : reason === 'not-allowed' ? `The microphone isn't on here. If you just allowed it, tap the mic again. Otherwise: ${KEYBOARD_TIP}`
        : `Voice isn't available right now (${reason}). ${KEYBOARD_TIP}`;
    },
  });
}
function cancelVoice() {
  if (!listening) return;
  listening.cancel();
  listening = null;
  micState(false);
  $('recMsg').textContent = '';
}
$('recBtn').onclick = () => (listening ? listening.stop() : startVoice());
$('taskText').oninput = () => { cancelVoice(); autoSort(); };
$('taskDlg').addEventListener('close', cancelVoice);
$('taskCats').onclick = (e) => { const b = e.target.closest('button'); if (b) { draft.catTouched = true; pickCat(b.dataset.id); } };
$('taskForm').onsubmit = async (e) => {
  e.preventDefault();
  const text = $('taskText').value.trim();
  if (!text) { $('recMsg').textContent = 'Say or type a task first.'; return; }
  const task = { id: uid(), done: false, created: Date.now(), ...draft.task, text, cat: draft.cat, priority: seg.taskPri };
  $('taskDlg').close();
  try { await save('tasks', task); toast(`Saved to ${find('categories', task.cat).name}`); } catch (err) { fail(err); }
};
$('taskDel').onclick = async () => {
  if (!await ask('Delete this task?')) return;
  $('taskDlg').close();
  await remove('tasks', draft.task.id).catch(fail);
};

/* ---------- Category sheet ---------- */
let catEdit = null, catColor;
function pickColor(c) {
  catColor = c;
  $('catColors').innerHTML = COLORS.map((x, i) => `<button type="button" data-c="${x}" style="--c:${x}" aria-label="Colour ${i + 1}" aria-pressed="${x === c}"></button>`).join('');
}
$('catColors').onclick = (e) => { const b = e.target.closest('button'); if (b) pickColor(b.dataset.c); };
function openCat(cat) {
  catEdit = cat;
  $('catTitle').textContent = cat ? 'Edit category' : 'New category';
  $('catName').value = cat?.name || '';
  $('catDel').hidden = !cat;
  seg.catPriSet(cat?.priority || 2);
  pickColor(cat?.color || COLORS.find((c) => !state.categories.some((x) => x.color === c)) || COLORS[0]);
  $('catDlg').showModal();
}
$('catForm').onsubmit = async (e) => {
  e.preventDefault();
  const name = $('catName').value.trim();
  if (!name) return;
  $('catDlg').close();
  await save('categories', { id: uid(), created: Date.now(), ...catEdit, name, color: catColor, priority: seg.catPri }).catch(fail);
};
$('catDel').onclick = async () => {
  const ids = state.tasks.filter((t) => t.cat === catEdit.id).map((t) => t.id);
  if (!await ask(`Delete ${catEdit.name}${ids.length ? ` and its ${ids.length} task(s)` : ''}?`)) return;
  $('catDlg').close();
  try {
    for (const id of ids) await db.del('tasks', id);
    await db.del('categories', catEdit.id);
    state.categories = state.categories.filter((c) => c.id !== catEdit.id);
    state.tasks = state.tasks.filter((t) => t.cat !== catEdit.id);
    location.hash = '';
    render();
  } catch (err) { fail(err); }
};

/* ---------- Receipts ---------- */
let recEdit = null, photo = null, photoJob = null, previewUrl, reading = null;
function showPreview() {
  db.releaseUrl(previewUrl);
  previewUrl = photo ? db.photoUrl(photo) : null;
  $('recPreview').hidden = !photo;
  if (photo) $('recPreview').src = previewUrl; else $('recPreview').removeAttribute('src');
}
function openReceipt(r) {
  recEdit = r;
  photo = r?.photo || null;
  photoJob = null;
  const f = r?.at ? toFields(r.at) : { date: '', time: '' };
  stopReading();
  autoFilled = {};
  $('recTitle').textContent = r ? 'Edit receipt' : 'Scan a receipt or flyer';
  $('recName').value = r?.title || '';
  $('recDate').value = f.date;
  $('recTime').value = f.time;
  $('recLead').value = String(r?.lead || 0);
  $('recNotes').value = r?.notes || '';
  $('recErr').textContent = '';
  $('recDel').hidden = !r;
  $('camFile').value = $('libFile').value = '';
  showPreview();
  $('recDlg').showModal();
}
/** Fields filled from a photo, so a new photo may replace them but never what was typed. */
let autoFilled = {};
const canFill = (id) => !$(id).value || $(id).value === autoFilled[id];
function fill(id, value) { $(id).value = value; autoFilled[id] = value; }
function stopReading() {
  reading?.abort();
  reading = null;
  $('scanMsg').textContent = '';
}
$('recDlg').addEventListener('close', stopReading);
async function readAppointment(blob) {
  stopReading();
  if (!canFill('recDate') || !canFill('recTime')) return; // already has an appointment
  const job = reading = new AbortController();
  const say = (msg) => { $('scanMsg').textContent = msg; };
  say(db.hosted ? 'Claude is reading the photo for a date and time.' : 'Reading the photo for a date and time. The first time takes longer.');
  try {
    const r = await readPhoto(blob, { signal: job.signal, onProgress: (p) => { if (job === reading) say(`Reading the photo for a date and time: ${Math.round(p * 100)}%`); } });
    if (job !== reading) return;
    const typed = !canFill('recDate') || !canFill('recTime');
    if (r.title && canFill('recName')) fill('recName', r.title);
    if (typed) return say('');
    fill('recDate', r.date);
    fill('recTime', r.time);
    const day = (d) => new Date(`${d}T12:00`).toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric' });
    say(r.date && r.time ? `Found ${when(toTimestamp(r.date, r.time))}. Check it before you save.`
      : r.date ? `Found ${day(r.date)} but no time. Add the time.`
      : r.past ? `The only date found, ${day(r.past)}, has passed. Add an appointment if you need one.`
      : 'No date found in this photo. Add it yourself if you need a reminder.');
  } catch (err) {
    if (job !== reading) return;
    console.error(err);
    say(err.code === 'not_granted' ? 'To fill in dates from photos, allow Jotbox to use Claude. For now, add the date yourself.'
      : err.code === 'rate_limited' ? 'Claude is busy or your usage limit is reached. Add the date yourself for now.'
      : 'The photo could not be read. Add the date and time yourself.');
  } finally { if (job === reading) reading = null; }
}
/** Shrinks big camera photos; keeps them sharp enough to read. */
async function shrink(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const k = Math.min(1, 2200 / Math.max(img.naturalWidth, img.naturalHeight));
    const cv = document.createElement('canvas');
    cv.width = Math.round(img.naturalWidth * k);
    cv.height = Math.round(img.naturalHeight * k);
    const ctx = cv.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, cv.width, cv.height);
    ctx.drawImage(img, 0, 0, cv.width, cv.height);
    return await new Promise((ok, no) => cv.toBlob((b) => (b ? ok(b) : no(new Error('encode'))), 'image/jpeg', 0.85));
  } finally { URL.revokeObjectURL(url); }
}
$('camFile').onchange = $('libFile').onchange = (e) => {
  const file = e.target.files[0];
  if (!file) return;
  $('recErr').textContent = '';
  const job = photoJob = shrink(file).then(
    (b) => { if (job === photoJob) { photo = b; showPreview(); readAppointment(b); } },
    () => { if (job === photoJob) $('recErr').textContent = 'That photo could not be opened. Try another one.'; });
};
$('recForm').onsubmit = async (e) => {
  e.preventDefault();
  await photoJob;
  if (!$('recDlg').open) return; // closed, or already saved by a first tap
  const title = $('recName').value.trim(), date = $('recDate').value, time = $('recTime').value;
  if (reading && !date && !time) {
    stopReading();
    $('recErr').textContent = 'The photo was still being read. Add the date yourself, or tap Save again to save without one.';
    return;
  }
  if (!title) { $('recErr').textContent = 'Give it a name.'; return; }
  if (!date !== !time) { $('recErr').textContent = 'Set both a date and a time for the appointment.'; return; }
  const at = date ? toTimestamp(date, time) : null, lead = +$('recLead').value, old = recEdit;
  const moved = !!at && (old?.at !== at || old?.lead !== lead);
  if (moved && at <= Date.now()) { $('recErr').textContent = 'That appointment time has already passed.'; return; }
  const r = { id: uid(), created: Date.now(), done: false, inCalendar: false, rev: 0, ...old, title, at, lead, notes: $('recNotes').value.trim(), photo };
  if (moved) Object.assign(r, { done: false, alerted: false, inCalendar: false, rev: r.rev + 1 });
  $('recDlg').close();
  try {
    if (photo !== (old?.photo || null)) {
      toast('Saving photo');
      r.photo = await db.savePhoto(photo);
      if (!db.hosted) r.photoFile = null; // the new photo is not in Google Drive yet
    }
    await save('receipts', r);
    if (old?.photo && old.photo !== r.photo) db.dropPhoto(old.photo).catch(console.error);
    navigator.storage?.persist?.().catch(() => {}); // ask the phone not to clear saved photos
    if (moved) openCalendar(r, !!old?.inCalendar); else toast('Receipt saved');
  } catch (err) { fail(err); }
};
$('recDel').onclick = async () => {
  if (!await ask('Delete this receipt and its photo? Any calendar event stays in your calendar.')) return;
  $('recDlg').close();
  try { await remove('receipts', recEdit.id); await db.dropPhoto(recEdit.photo); } catch (err) { fail(err); }
};

let bigUrl;
$('photoDlg').addEventListener('close', () => { $('photoBig').removeAttribute('src'); db.releaseUrl(bigUrl); });

/* ---------- Reminders ---------- */
// iPhone opens its Add to Calendar screen only from Safari, not from an installed
// app or a Claude page, where a calendar file just lands in the share menu.
const PHONE_CALENDAR = !IOS || (!INSTALLED_IOS && !db.hosted);
$('calPhone').hidden = !PHONE_CALENDAR;
$('calGoogle').className = PHONE_CALENDAR ? 'secondary' : 'primary button';
let calItem;
function openCalendar(r, moved) {
  calItem = r;
  $('calWhat').textContent = `${r.title}, ${when(r.at)}`;
  $('calGoogle').href = googleUrl(r);
  $('calHint').textContent = (moved ? 'You changed the time, so delete the old event from your calendar. ' : '')
    + (PHONE_CALENDAR ? '' : 'Tap Save in Google Calendar to finish. ')
    + (r.lead ? `Google uses its own alert time, so change it there to ${$('recLead').querySelector(`[value="${r.lead}"]`).textContent.toLowerCase()}.`
      : 'Google Calendar uses its own default alert time.');
  $('calDlg').showModal();
}
const markInCalendar = () => save('receipts', { ...find('receipts', calItem.id), inCalendar: true }).catch(fail);
$('calGoogle').onclick = () => { markInCalendar(); $('calDlg').close(); };
$('calPhone').onclick = async () => {
  if (db.hosted) {
    try {
      const downloads = await claude.use('downloads');
      if (!downloads) throw new Error('unavailable');
      await downloads.save({ filename: 'appointment.ics', data: buildIcs(calItem) });
    } catch (err) {
      if (err.code !== 'declined') $('calHint').textContent = 'The calendar file could not be saved here. Use Add to Google Calendar, or open Jotbox in your phone browser.';
      return;
    }
    toast('Open the calendar file and tap Add');
    $('calDlg').close();
    markInCalendar();
    return;
  }
  const file = new File([buildIcs(calItem)], 'appointment.ics', { type: 'text/calendar' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  if (!IOS) a.download = file.name; // Safari shows its Add to Calendar screen when not a download
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60e3);
  toast('Open the calendar file and tap Add');
  $('calDlg').close();
  markInCalendar();
};

let dueId;
async function checkDue() {
  if (document.hidden || document.querySelector('dialog[open]')) return;
  const r = state.receipts.find((x) => isDue(x) && !x.alerted);
  if (!r) return;
  dueId = r.id;
  $('dueWhat').textContent = `${r.title}, ${when(r.at)}`;
  $('dueDlg').showModal();
  await save('receipts', { ...r, alerted: true }).catch(fail);
}
$('dueOpen').onclick = () => { $('dueDlg').close(); openReceipt(find('receipts', dueId)); };

/* ---------- Taps ---------- */
const actions = {
  home: () => { location.hash = ''; },
  speak: () => openTask(null, true),
  type: () => openTask(null, false),
  'open-cat': (id) => { location.hash = `c-${id}`; },
  'new-cat': () => openCat(null),
  'edit-cat': () => openCat(currentCat()),
  'open-receipts': () => { location.hash = 'receipts'; },
  toggle: (id) => { const t = find('tasks', id); return save('tasks', { ...t, done: !t.done }); },
  'edit-task': (id) => openTask(find('tasks', id), false),
  'clear-done': async () => {
    const done = state.tasks.filter((t) => t.cat === currentCat().id && t.done);
    if (await ask(`Clear ${done.length} done task(s)?`, 'Clear')) for (const t of done) await remove('tasks', t.id);
  },
  'new-receipt': () => openReceipt(null),
  'edit-receipt': (id) => openReceipt(find('receipts', id)),
  'receipt-done': (id) => { const r = find('receipts', id); return save('receipts', { ...r, done: !r.done }); },
  calendar: (id) => openCalendar(find('receipts', id), false),
  photo: (id) => { bigUrl = db.photoUrl(find('receipts', id).photo); $('photoBig').src = bigUrl; $('photoDlg').showModal(); },
};
document.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-act]');
  if (b) try { await actions[b.dataset.act](b.dataset.id); } catch (err) { fail(err); }
});
addEventListener('hashchange', () => { render(); scrollTo(0, 0); $('view').focus({ preventScroll: true }); });
async function load() {
  const rows = await Promise.all(Object.keys(state).map(db.all));
  Object.keys(state).forEach((s, i) => { state[s] = rows[i]; });
  render();
}
document.addEventListener('visibilitychange', async () => {
  if (document.hidden) return;
  if (db.hosted) await load().catch(console.error); // pick up changes from another device
  else render();
  checkDue();
});

/* ---------- Google Drive (not in the version hosted on Claude) ---------- */
const drive = !db.hosted && GOOGLE_CLIENT_ID ? await import('./drive.js').catch(() => null) : null;
const signedInNow = drive?.finishSignIn();
const DRIVE_PROBLEM = {
  offline: 'No connection. Your changes are saved on this phone and will sync later.',
  full: 'Your Google storage is full. Free up some space, then sync again.',
  'api-off': 'The Google Drive API is not turned on for this app yet. Turn it on in Google Cloud, wait a few minutes, then sync again.',
  damaged: 'The Jotbox file in your Google Drive could not be read, so nothing was changed. Your tasks are still on this phone.',
  newer: 'Your Google Drive has data from a newer Jotbox. Close and reopen the app to update it.',
};
let syncing = false, syncTimer;
function showDrive(msg) {
  const s = drive.status();
  $('drive').hidden = false;
  $('driveOff').hidden = !s.connected;
  $('driveBtn').disabled = syncing;
  $('driveBtn').textContent = !s.connected ? 'Connect Google Drive' : syncing ? 'Syncing' : 'Sync with Google Drive';
  $('driveMsg').textContent = msg || (!s.connected ? 'Keep a copy of your tasks and receipts, so you can get them back on another phone.'
    : syncing ? '' : s.waiting && !s.signedIn ? 'You have changes that are only on this phone. Tap to sync.'
    : s.last ? `Last synced ${when(s.last)}.` : 'Not synced yet.');
}
async function syncDrive() {
  if (syncing || !drive.status().signedIn) return showDrive();
  syncing = true;
  showDrive();
  let msg;
  try {
    if (await drive.sync()) await load();
  } catch (err) {
    console.error(err);
    msg = err.code === 'signed-out' ? '' : DRIVE_PROBLEM[err.code] || 'Google Drive did not respond as expected. Your tasks are safe on this phone. Try again later.';
  }
  syncing = false;
  showDrive(msg);
  if (!msg && drive.status().waiting) syncSoon(); // something changed while syncing
}
function syncSoon() { clearTimeout(syncTimer); syncTimer = setTimeout(syncDrive, 3000); }
if (drive) {
  db.onChange(() => { if (drive.status().connected) { drive.markChanged(); showDrive(); syncSoon(); } });
  $('driveBtn').onclick = () => (drive.status().signedIn ? syncDrive() : navigator.onLine ? drive.signIn() : showDrive(DRIVE_PROBLEM.offline));
  $('driveOff').onclick = async () => {
    if (!await ask('Stop syncing with Google Drive? Your tasks stay on this phone and in your Drive.', 'Disconnect')) return;
    drive.disconnect();
    showDrive();
  };
  addEventListener('online', syncDrive);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) syncDrive(); });
}

const notice = (msg) => { $('view').innerHTML = `<h1>Jotbox</h1><p class="empty">${msg}</p>`; };
const slow = setTimeout(() => notice('Still loading your tasks. Check your connection.'), 10e3);
try {
  await load();
  document.body.classList.add('ready');
  checkDue();
  setInterval(checkDue, 15e3);
  if (drive) {
    showDrive({ refused: 'Google Drive was not connected.', 'no-drive': 'Google Drive was not connected. Try again and tick the Google Drive box.',
      mismatch: 'Google sign-in did not finish in this app. Try again.' }[signedInNow]);
    if (!signedInNow || signedInNow === 'ok') syncDrive();
    else $('drive').scrollIntoView();
  }
} catch (e) {
  console.error(e);
  notice(db.hosted ? 'Your tasks could not be loaded. Sign in to Claude, then reopen this page.'
    : 'Storage is blocked. If you are in private browsing, open this page in a normal tab.');
} finally { clearTimeout(slow); }
if (!db.hosted) navigator.serviceWorker?.register('sw.js').catch(console.error);
