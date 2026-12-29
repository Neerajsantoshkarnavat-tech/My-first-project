import * as db from './store.js';
import { canListen, record, letGo, trace } from './voice.js';
import { canRecord, prepare, recordSound, letGoMic } from './recorder.js';
import { readPhoto } from './scan.js';
import { GOOGLE_CLIENT_ID } from './config.js';
import * as prefs from './settings.js';
import { calendarView, step, addMonths, ymd, fromYmd } from './calendar.js';
import { COLORS, guessCategory, soundsUrgent, byPriority, toTimestamp, toFields, buildIcs, googleUrl, splitItems } from './lib.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const uid = () => crypto.randomUUID();
const when = (ts) => new Date(ts).toLocaleString([], { weekday: 'short', day: 'numeric', month: 'short', ...prefs.timeStyle() });
const dayOf = (date, time) => (time ? when(toTimestamp(date, time)) : fromYmd(date).toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' }));
prefs.apply();
const PRI = { 1: 'Low', 2: 'Normal', 3: 'High' };
const TICK = '<i><svg viewBox="0 0 24 24"><path d="M5 12l5 5 9-10"/></svg></i>';
const state = { categories: [], tasks: [], receipts: [] };
let drive = null; // the Google Drive module, once loaded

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
  const page = { receipts: receiptsView, options: optionsView, calendar: showCalendar }[route()] || (cat ? () => categoryView(cat) : homeView);
  $('improve').hidden = !db.hosted || page !== homeView;
  document.body.classList.toggle('cal', page === showCalendar);
  const scroll = $('calScroll')?.scrollTop, before = shownCal;
  $('view').innerHTML = page();
  if (page !== showCalendar) shownCal = '';
  else if (before === shownCal && scroll !== undefined) $('calScroll').scrollTop = scroll;
  else scrollCalendar();
  if (page === optionsView) showReader();
  showBadge();
}

const MENU = '<button class="icon menu" data-act="menu" aria-label="Menu"><svg viewBox="0 0 24 24"><path d="M4 7h16M4 12h16M4 17h16"/></svg></button>';
const sortCats = (open) => [...state.categories].sort({
  name: (a, b) => a.name.localeCompare(b.name),
  count: (a, b) => open.filter((t) => t.cat === b.id).length - open.filter((t) => t.cat === a.id).length || byPriority(a, b),
}[prefs.get('order')] || byPriority);

function homeView() {
  const open = state.tasks.filter((t) => !t.done);
  const upcoming = state.receipts.filter((r) => r.at && !r.done).sort((a, b) => a.at - b.at);
  const tiles = sortCats(open).map((c) => {
    const mine = open.filter((t) => t.cat === c.id).sort(byPriority);
    return `<button class="tile" style="background:${esc(c.color)}" data-act="open-cat" data-id="${esc(c.id)}">
      <span class="top"><b>${mine.length}</b>${c.priority === 3 ? '<span class="flag">High</span>' : c.priority === 1 ? '<span class="flag">Low</span>' : ''}</span>
      <strong>${esc(c.name)}</strong><small>${mine[0] ? esc(mine[0].text) : 'Nothing to do'}</small></button>`;
  }).join('');
  return `<div class="top">${MENU}<h1>Jotbox</h1><button class="icon" data-act="cal-open" aria-label="Calendar"><svg viewBox="0 0 24 24"><rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M8 3v4M16 3v4"/></svg></button></div><p class="sub">${open.length ? `${open.length} ${open.length === 1 ? 'thing' : 'things'} to do` : 'Tap the red button and say a task'}</p>
    ${upcoming.filter(isDue).map((r) => `<button class="due" data-act="edit-receipt" data-id="${r.id}"><b>${esc(r.title)}</b>${when(r.at)}</button>`).join('')}
    <div class="tiles ${prefs.get('tiles')}">${tiles}
      <button class="tile add" data-act="new-cat">Add category</button>
      <button class="tile wide" data-act="open-receipts"><b>${state.receipts.length}</b><strong>Receipts and appointments</strong>
        <small>${upcoming[0] ? `Next: ${esc(upcoming[0].title)}, ${when(upcoming[0].at)}` : 'No appointments coming up'}</small></button>
    </div>`;
}

const bar = (extra = '') => `<div class="bar">${MENU}<button class="icon home" data-act="home" aria-label="Home"><svg viewBox="0 0 24 24"><path d="M3.5 11.5L12 4l8.5 7.5M6 9.5V20h4.5v-5.5h3V20H18V9.5"/></svg></button><span class="right"><button class="icon home" data-act="cal-open" aria-label="Calendar"><svg viewBox="0 0 24 24"><rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M8 3v4M16 3v4"/></svg></button>${extra}</span></div>`;

function categoryView(c) {
  const mine = state.tasks.filter((t) => t.cat === c.id).sort(byPriority);
  const lines = (t) => (t.done || !t.items?.length ? '' : `<ul class="items">${[...t.items].sort((a, b) => a.done - b.done).map((i) =>
    `<li class="${i.done ? 'done' : ''}"><button class="check" data-act="tick" data-id="${esc(t.id)}/${esc(i.id)}" aria-pressed="${!!i.done}">${TICK}<span>${esc(i.text)}</span></button></li>`).join('')}</ul>`);
  const row = (t) => `<li class="task ${t.done ? 'done' : ''}">
    <button class="check" data-act="toggle" data-id="${t.id}" aria-pressed="${t.done}" aria-label="Done: ${esc(t.text)}">${TICK}</button>
    <button class="body" data-act="edit-task" data-id="${t.id}">${esc(t.text)}${t.date ? `<small class="${!t.done && t.date < ymd(new Date()) ? 'late' : ''}">${esc(dayOf(t.date, t.time))}</small>` : ''}${t.items?.length ? `<small>${t.items.filter((i) => i.done).length} of ${t.items.length} ticked</small>` : ''}</button>
    ${t.priority !== 2 ? `<span class="pri p${t.priority}">${PRI[t.priority]}</span>` : ''}${lines(t)}</li>`;
  const open = mine.filter((t) => !t.done), done = prefs.get('done') === 'hide' ? [] : mine.filter((t) => t.done);
  return `${bar('<button class="icon home" data-act="edit-cat" aria-label="Edit category"><svg viewBox="0 0 24 24"><path d="M4 20l1-4.5L16 4.5l3.5 3.5L8.5 19zM13.5 7l3.5 3.5"/></svg></button>')}<h1>${esc(c.name)}</h1>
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

function optionsView() {
  const control = (i) => {
    const values = i.id === 'category' ? { '': 'Automatic', ...Object.fromEntries(state.categories.map((c) => [c.id, c.name])) } : i.values;
    const now = String(prefs.get(i.id));
    if (i.swatches) return `<div class="opt"><span id="l-${i.id}">${i.label}</span><div class="swatches" role="group" aria-labelledby="l-${i.id}">${Object.entries(values).map(([k, v]) =>
      `<button data-act="accent" data-id="${k}" style="--c:${i.swatches[k]}" aria-label="${v}" aria-pressed="${k === now}"></button>`).join('')}</div></div>`;
    const keys = Object.keys(values).sort((a, b) => (/^\d+$/.test(a) && i.id === 'week' ? ((+a + 6) % 7) - ((+b + 6) % 7) : 0));
    return `<label class="opt">${i.label}<select data-pref="${i.id}">${keys.map((k) => `<option value="${esc(k)}" ${k === now ? 'selected' : ''}>${esc(values[k])}</option>`).join('')}</select></label>`;
  };
  const offered = (i) => i.id !== 'engine' || (canRecord && !db.hosted);
  return `${bar()}<h1>Settings</h1>${prefs.GROUPS.map((g) => `<h2 class="group">${g.title}</h2>${g.items.filter(offered).map((i) => control(i) + (i.id === 'engine' ? '<div id="engineInfo" role="status"></div>' : '')).join('')}`).join('')}
    <p class="hint">These choices apply to this phone only.</p><button class="link" data-act="reset-options">Reset settings</button>`;
}
$('view').addEventListener('change', (e) => { if (e.target.dataset.pref) { prefs.set(e.target.dataset.pref, e.target.value); if (['text', 'clock'].includes(e.target.dataset.pref)) showDrive(); if (e.target.dataset.pref === 'engine') { getReader(); showReader(); } } });

/* The reader that turns recorded sound into text, for "Words after I stop" */
const bySound = () => canRecord && !db.hosted && prefs.get('engine') === 'after';
const reader = { state: '', part: 0 };
let readerJob = null;
function getReader() {
  if (!bySound() || readerJob) return readerJob;
  reader.state = 'loading';
  readerJob = prepare((part) => { reader.part = part; showReader(); })
    .then(() => { reader.state = 'ready'; }, (err) => { console.error(err); reader.state = 'failed'; readerJob = null; })
    .then(showReader);
  return readerJob;
}
const readerText = () => (reader.state === 'loading' ? (reader.part ? `Getting the speech reader: ${Math.round(reader.part * 100)}%` : 'Opening the speech reader…')
  : reader.state === 'failed' ? 'The speech reader could not be loaded.' : '');
function showReader() {
  const box = $('engineInfo');
  if (box) box.innerHTML = !bySound() ? '' : `<p class="hint">Your voice is turned into text on this phone, a few seconds after you tap stop. It is free, and the sound is never sent or kept. The first time, about 90 MB is downloaded, so use Wi-Fi and keep Jotbox open.</p>${
    reader.state === 'ready' ? '<p><b>Ready to use</b></p>' : `<p>${readerText()}</p>${reader.state === 'loading' ? `<progress max="1" value="${reader.part}"></progress>` : '<button class="link" data-act="get-reader">Download it now</button>'}`}`;
  if (writing.size && reader.state === 'loading') writing.forEach((w) => { w.m.msg.textContent = readerText(); });
}

/* ---------- Calendar ---------- */
const cal = { view: prefs.get('view'), date: ymd(new Date()), picking: false };
let shownCal = '';
function showCalendar() {
  shownCal = `${cal.view}/${cal.date}`;
  const now = new Date();
  return calendarView(cal, state, { first: +prefs.get('week'), timeStyle: prefs.timeStyle(), today: ymd(now), now, height: innerHeight, scale: +getComputedStyle(document.documentElement).getPropertyValue('--k') || 1 });
}
function scrollCalendar() {
  const box = $('calScroll');
  if (!box) return;
  if (cal.view === 'schedule') { // the first day on or after the chosen one
    const day = [...box.querySelectorAll('[data-day]')].find((s) => s.dataset.day >= cal.date);
    if (day) box.scrollTop = day.offsetTop - 8;
  } else {
    const hour = box.querySelector('.sheet').scrollHeight / 24, slots = [...box.querySelectorAll('.slot')].map((s) => s.offsetTop);
    const now = box.querySelector('hr');
    box.scrollTop = Math.min(now ? now.offsetTop - hour * 2 : hour * 7, ...slots.map((t) => t - hour / 2));
  }
}
function moveCalendar(dir) {
  if (cal.view === 'schedule') return;
  cal.date = step(cal.view, cal.date, dir);
  render();
  slideIn($('calPage'), dir);
}
function slideIn(el, dir) {
  el?.animate?.([{ transform: `translateX(${dir * 100}%)` }, { transform: 'none' }], { duration: matchMedia('(prefers-reduced-motion:reduce)').matches ? 0 : 220, easing: 'ease-out' });
}
function setCalView(view) {
  cal.view = view;
  cal.picking = false;
  prefs.set('view', view);
  if (route() === 'calendar') render(); else location.hash = 'calendar';
}

let addAt = {};
function openAdd(date, time = '') {
  addAt = { date, time };
  $('addTitle').textContent = `Add on ${dayOf(date, time)}`;
  $('addDlg').showModal();
}
const addWith = (fn) => () => { $('addDlg').close(); fn(); };
$('addAppt').onclick = addWith(() => openReceipt(null, addAt));
$('addTask').onclick = addWith(() => openTask(null, false, addAt));
$('view').addEventListener('click', (e) => { // an empty spot in the hours adds something there
  const col = e.target.closest('.col');
  if (!col || e.target.closest('.slot')) return;
  const half = Math.min(47, Math.max(0, Math.floor(((e.clientY - col.getBoundingClientRect().top) / col.offsetHeight) * 48)));
  openAdd(col.dataset.day, `${String(half >> 1).padStart(2, '0')}:${half % 2 ? '30' : '00'}`);
});

/* Swipes: right on the home screen opens the calendar; in the calendar, left and right turn the page. */
let swipe = null;
const swipePage = () => (route() === 'calendar' ? (cal.view === 'schedule' ? null : $('calPage')) : route() === '' ? $('view') : null);
$('view').addEventListener('pointerdown', (e) => {
  // The outer edge belongs to the iPhone's own back gesture.
  swipe = e.pointerType !== 'mouse' && e.isPrimary && e.clientX > 20 && swipePage() && !e.target.closest('.picker') ? { x: e.clientX, y: e.clientY, id: e.pointerId, el: swipePage(), dx: 0, on: false } : null;
});
$('view').addEventListener('pointermove', (e) => {
  if (!swipe || e.pointerId !== swipe.id) return;
  const dx = e.clientX - swipe.x, dy = e.clientY - swipe.y;
  if (!swipe.on) {
    if (Math.abs(dy) > 12 && Math.abs(dy) > Math.abs(dx)) { swipe = null; return; }
    if (Math.abs(dx) < 12 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
    swipe.on = true;
  }
  swipe.dx = route() === '' ? Math.max(0, dx) : dx;
  swipe.el.style.transform = `translateX(${swipe.dx}px)`;
});
// Without this the browser treats the swipe as a gliding scroll and swallows the next tap.
$('view').addEventListener('touchmove', (e) => { if (swipe?.on && e.cancelable) e.preventDefault(); }, { passive: false });
let swipedAt = 0;
function endSwipe(e) {
  if (!swipe || e.pointerId !== swipe.id) return;
  const { el, dx, on } = swipe;
  swipe = null;
  if (!on) return;
  swipedAt = Date.now();
  el.style.transform = '';
  if (e.type === 'pointercancel' || Math.abs(dx) < 60) return;
  if (route() === '') { arriving = -1; cal.date = ymd(new Date()); location.hash = 'calendar'; } else moveCalendar(dx < 0 ? 1 : -1);
}
let arriving = 0;
addEventListener('pointerup', endSwipe);
addEventListener('pointercancel', endSwipe);
document.addEventListener('click', (e) => { if (Date.now() - swipedAt < 350) { e.stopPropagation(); e.preventDefault(); } }, true); // a swipe is not a tap
let resizing;
addEventListener('resize', () => { clearTimeout(resizing); resizing = setTimeout(() => { if (route() === 'calendar') render(); }, 150); });

/* ---------- Side menu ---------- */
function openMenu() {
  for (const b of $('menuDlg').querySelectorAll('[data-act]')) {
    const here = { home: route() === '', 'open-receipts': route() === 'receipts', options: route() === 'options', 'cal-view': route() === 'calendar' && b.dataset.id === cal.view }[b.dataset.act];
    if (here) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  }
  if (db.hosted) { $('whoName').textContent = 'Jotbox'; $('whoMail').textContent = 'Saved in your Claude account'; }
  showDrive();
  if (!$('menuDlg').open) $('menuDlg').showModal();
}
$('menuDlg').addEventListener('click', (e) => { // a tap outside the menu, or on a page in it, closes it
  if (e.target === $('menuDlg') || e.target.closest('nav button:not(#driveOff), nav a')) $('menuDlg').close();
});
let menuX = null;
$('menuDlg').addEventListener('pointerdown', (e) => { menuX = e.pointerType === 'mouse' ? null : e.clientX; });
for (const type of ['pointerup', 'pointercancel']) $('menuDlg').addEventListener(type, () => { menuX = null; });
$('menuDlg').addEventListener('pointermove', (e) => { if (menuX !== null && menuX - e.clientX > 70) { menuX = null; swipedAt = Date.now(); $('menuDlg').close(); } });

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
  const text = [$('taskText').value, draft.listing ? draft.title : '', ...draft.items.map((i) => i.text)].join(' ');
  if (!draft.catTouched) {
    const guess = guessCategory(text, state.categories);
    if (guess && guess !== draft.cat) pickCat(guess);
  }
  if (!draft.priTouched && soundsUrgent(text)) seg.taskPriSet(3);
}
function openTask(task, speak, at) {
  if (!state.categories.length) return toast('Add a category first.');
  const here = currentCat();
  draft = { task, catTouched: !!(task || here), priTouched: !!task, items: (task?.items || []).map((i) => ({ ...i })) };
  draft.title = draft.items.length && task.text !== listName(task.cat) ? task.text : ''; // a list without a header is named after its category
  $('taskTitle').textContent = task ? 'Edit task' : 'New task';
  $('taskText').value = draft.items.length ? '' : task?.text || '';
  setListing(!!draft.items.length);
  $('taskDel').hidden = !task;
  $('recMsg').textContent = '';
  $('taskDate').value = task?.date || at?.date || '';
  $('taskTime').value = task?.time || at?.time || '';
  const fallback = find('categories', prefs.get('category')) || find('categories', 'chores') || [...state.categories].sort(byPriority)[0];
  pickCat(task?.cat || here?.id || fallback.id);
  seg.taskPriSet(task?.priority || 2);
  autoSort();
  $('taskDlg').showModal();
  if (speak) startVoice(); else if (!task) $('taskText').focus();
}

const IOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const KEYBOARD_TIP = `Tap the text box, then tap the microphone on your keyboard${IOS ? ' (bottom right)' : ''} and speak.`;
// Installed iPhone apps can turn the mic on yet never get any words; Safari itself does.
const INSTALLED_IOS = IOS && navigator.standalone === true;
const SAFARI_TIP = 'Close Jotbox fully, open it again and try once more. If that fails, use Jotbox in Safari.';
const details = () => ` (Details: ${trace()})`; // a screenshot of this shows what the phone did
let clockTimer, awake = null, before = '';
const MICS = {
  task: { btn: $('recBtn'), box: $('taskText'), msg: $('recMsg'), clock: $('recClock'), label: 'Start recording' },
  note: { btn: $('noteMic'), box: $('recNotes'), msg: $('noteMsg'), clock: $('noteClock'), label: 'Speak the description' },
  name: { btn: $('nameMic'), box: $('recName'), msg: $('nameMsg'), clock: $('nameClock'), label: 'Speak what it is for' },
};
let mic = MICS.task;
function micState(on) {
  mic.btn.classList.toggle('on', on);
  mic.btn.setAttribute('aria-label', on ? 'Stop recording' : mic.label);
  clearInterval(clockTimer);
  mic.clock.hidden = !on;
  if (on) {
    const start = Date.now(), tick = () => { const s = Math.floor((Date.now() - start) / 1000); mic.clock.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
    tick();
    clockTimer = setInterval(tick, 500);
  }
  keepAwake(on);
}
/** The phone would lock during a long recording, and that ends it. */
async function keepAwake(on) {
  if (!on) { awake?.release().catch(() => {}); awake = null; return; }
  try {
    const lock = await navigator.wakeLock.request('screen');
    if (listening) awake = lock; else lock.release();
  } catch { /* not supported or battery is low */ }
}
document.addEventListener('visibilitychange', () => { // leaving the app cuts the microphone off
  if (!document.hidden && listening) { keepAwake(true); listening.renew(); }
});
const runText = () => `Recording${mic !== MICS.task ? '' : draft.listing ? (bySound() ? ' items. Say "and" between them' : ' items. Pause after each one') : draft.items.length ? ' the header' : ''}. Tap the button to stop.`;
/* Recordings whose words are still being written down */
const writing = new Set();
let form = 0; // counts closed forms, so late words never land in the next one
function startSound() {
  const m = mic, mine = form;
  m.msg.textContent = 'Turning the microphone on…';
  const fails = (reason) => {
    if (mic === m) { listening = null; micState(false); }
    m.msg.textContent = reason === 'not-allowed' ? `The microphone isn't on here. If you just allowed it, tap the mic again. Otherwise: ${KEYBOARD_TIP}`
      : reason === 'interrupted' ? 'The phone stopped the recording. Tap the mic to carry on.' : `The microphone could not be used (${reason}).`;
  };
  listening = recordSound({
    lang: prefs.get('voice'),
    limit: 30 * 60e3,
    onStart() { micState(true); m.msg.textContent = runText(); getReader(); },
    onFail: fails,
    onLimit() { listening = null; micState(false); },
    onPart(text) {
      const listed = m === MICS.task && draft.listing, job = { m };
      writing.add(job);
      job.done = text.then((t) => {
        if (form !== mine) return;
        writing.delete(job);
        if (t) putWords(m, t, listed);
        if (!(listening && mic === m) && ![...writing].some((w) => w.m === m)) m.msg.textContent = t ? 'Done. Tap the mic to add more, or save.' : 'No words were heard. Tap the mic to try again.';
      }).catch((err) => {
        console.error(err);
        writing.delete(job);
        if (form === mine) m.msg.textContent = `The words could not be written down (${err.message}). You can change the way of recording in Settings.`;
      });
    },
  });
}
/** Adds finished words where they belong: to the list, to its header, or to the box they were spoken into. */
function putWords(m, text, listed) {
  if (listed) return listWords(text.replace(/[.!?]+\s+/g, '\n'));
  if (m === MICS.task && draft.listing) { draft.title = `${draft.title} ${text}`.trim(); return setListing(true); }
  const old = m.box.value.trim();
  if (m === MICS.name || (m === MICS.task && !/[.!?]\s/.test(text))) text = text.replace(/\.$/, ''); // a short note needs no full stop
  m.box.value = old ? `${old} ${text}` : text;
  m.box.scrollTop = m.box.scrollHeight;
  if (m === MICS.task) autoSort();
}
function stopSound() {
  const was = listening;
  listening = null;
  micState(false);
  mic.msg.textContent = 'Writing it down…';
  was.stop();
  if (!writing.size) mic.msg.textContent = '';
  else if (reader.state === 'loading') mic.msg.textContent = readerText();
}
/** Before saving: lets a recording finish, so its words are saved too. Resolves false if the form was closed meanwhile. */
async function finishWriting() {
  const mine = form;
  if (listening?.sound) stopSound();
  while (writing.size && form === mine) await Promise.race([...writing].map((w) => w.done));
  return form === mine;
}

function startVoice(which = MICS.task) {
  mic = which;
  if (bySound()) return startSound();
  const { btn, box, msg } = mic, listing = () => mic === MICS.task && draft.listing;
  const run = runText;
  if (!canListen) { msg.textContent = `This browser can't listen directly. ${KEYBOARD_TIP}`; return; }
  before = box.value.trim();
  msg.textContent = run();
  listening = record({
    lang: prefs.get('voice'),
    keep: IOS,
    onText(t) {
      box.value = before ? `${before} ${t}` : t.charAt(0).toUpperCase() + t.slice(1);
      box.scrollTop = box.scrollHeight;
      box.scrollLeft = box.scrollWidth;
      if (btn.classList.contains('on')) msg.textContent = run();
      if (mic === MICS.task) autoSort();
      clearTimeout(itemTimer);
      if (listing()) itemTimer = setTimeout(addItems, 1500); // a pause ends the item
    },
    onQuiet() { msg.textContent = `Still recording, but no words came through yet. ${INSTALLED_IOS ? SAFARI_TIP : 'Speak a little louder or closer.'}${details()}`; },
    onEnd(reason) {
      listening = null;
      micState(false);
      if (listing()) addItems();
      msg.textContent = reason === 'ok' ? 'Stopped. Tap the mic to add more, or save.'
        : reason === 'limit' ? 'Stopped after 30 minutes. Tap the mic to carry on.'
        : (box.value.trim() || (listing() && draft.items.length)) && reason !== 'no-speech' ? 'The phone stopped the recording. Your words are kept. Tap the mic to carry on.'
        : reason === 'no-speech' ? `No words came through. ${INSTALLED_IOS ? SAFARI_TIP : `Tap the mic to try again, or: ${KEYBOARD_TIP}`}${details()}`
        : reason === 'not-allowed' ? `The microphone isn't on here. If you just allowed it, tap the mic again. Otherwise: ${KEYBOARD_TIP}`
        : `Voice isn't available right now (${reason}). ${KEYBOARD_TIP}`;
    },
  });
  micState(true);
}
function cancelVoice() {
  if (!listening) return;
  listening.cancel();
  listening = null;
  micState(false);
  mic.msg.textContent = '';
}
/** When a form closes: no more recording, and the microphone goes back to the phone. */
function endVoice() { clearTimeout(itemTimer); cancelVoice(); letGo(); letGoMic(); form++; writing.clear(); }
document.addEventListener('visibilitychange', () => { if (document.hidden && !listening) { letGo(); letGoMic(); } });
let itemTimer;
for (const m of Object.values(MICS)) {
  m.btn.onclick = () => {
    if (listening?.sound) {
      const same = mic === m;
      stopSound();
      if (!same) startVoice(m);
      return;
    }
    if (listening && m.btn.classList.contains('on')) { micState(false); m.msg.textContent = 'Stopping…'; listening.stop(); return; }
    if (listening) { // the other microphone is on, or this one is still collecting its last words: finish that first
      const old = mic;
      micState(false);
      listening.stop();
      listening?.stop();
      if (old !== m) old.msg.textContent = '';
    }
    startVoice(m);
  };
  m.box.oninput = () => { // typing does not end a recording; new words go after the edited text
    if (listening && mic === m) { clearTimeout(itemTimer); listening.restart(); before = m.box.value.trim(); }
    if (m === MICS.task) autoSort();
  };
}

/* Itemize: what is said or typed in the task box becomes a tick-off list below it */
function showItems() {
  $('itemRows').innerHTML = draft.items.map((i) => `<li class="${i.done ? 'done' : ''}"><input value="${esc(i.text)}" data-id="${esc(i.id)}" aria-label="Item" autocomplete="off"><button type="button" class="icon" data-drop="${esc(i.id)}" aria-label="Remove ${esc(i.text)}"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button></li>`).join('');
  $('untick').hidden = !draft.items.some((i) => i.done);
}
function setListing(on) {
  draft.listing = on;
  $('listHead').hidden = !on || !draft.title;
  $('listHead').textContent = draft.title;
  $('itemize').setAttribute('aria-pressed', on);
  $('listBox').hidden = !on && !draft.items.length;
  $('taskText').placeholder = on ? 'Say or type an item, then return' : draft.items.length ? 'Header for this list' : 'What needs doing?';
  $('taskText').enterKeyHint = on ? 'done' : 'enter';
  showItems();
}
/** Moves the words in the task box into the list. A recording goes on with the next item. */
function addItems() {
  clearTimeout(itemTimer);
  const box = $('taskText'), items = splitItems(box.value).map((t) => ({ id: uid(), text: t, done: false }));
  box.value = '';
  if (listening && mic === MICS.task) { listening.restart(); before = ''; }
  addToList(items);
}
function addToList(items) {
  if (!items.length) return;
  draft.items.push(...items);
  setListing(draft.listing);
  autoSort();
}
const listWords = (text) => addToList(splitItems(text).map((t) => ({ id: uid(), text: t, done: false })));
$('itemize').onclick = () => {
  const box = $('taskText'), here = listening && mic === MICS.task;
  if (here && listening.sound) listening.cut(); // what was said so far belongs to the old mode
  clearTimeout(itemTimer);
  if (!draft.listing) {
    const first = !draft.items.length; // the first time, the box is turned into items; later it holds the header
    if (!first) { draft.title = box.value.trim(); box.value = ''; }
    setListing(true);
    addItems();
  } else {
    addItems();
    box.value = draft.title;
    setListing(false);
  }
  if (here && listening) { listening.restart(); before = box.value.trim(); $('recMsg').textContent = runText(); } else $('recMsg').textContent = '';
};
$('listHead').onclick = () => $('itemize').click(); // tap the header to change it
$('taskText').addEventListener('keydown', (e) => { if (e.key === 'Enter' && draft.listing && !e.isComposing) { e.preventDefault(); addItems(); } });
$('listBox').onkeydown = (e) => { if (e.key === 'Enter' && e.target.tagName === 'INPUT') { e.preventDefault(); e.target.blur(); } }; // Enter would save the whole task
$('itemRows').oninput = (e) => { draft.items.find((i) => i.id === e.target.dataset.id).text = e.target.value; };
$('itemRows').onclick = (e) => {
  const id = e.target.closest('[data-drop]')?.dataset.drop;
  if (id) { draft.items = draft.items.filter((i) => i.id !== id); setListing(draft.listing); autoSort(); }
};
$('untick').onclick = () => { draft.items.forEach((i) => { i.done = false; }); showItems(); };
const listName = (cat = draft.cat) => { const n = find('categories', cat)?.name || 'My'; return /list$/i.test(n) ? n : `${n} list`; };
$('taskDlg').addEventListener('close', endVoice);
$('taskCats').onclick = (e) => { const b = e.target.closest('button'); if (b) { draft.catTouched = true; pickCat(b.dataset.id); } };
$('taskForm').onsubmit = async (e) => {
  e.preventDefault();
  if (!await finishWriting()) return;
  if (draft.listing) addItems();
  const items = draft.items.map((i) => ({ ...i, text: i.text.trim() })).filter((i) => i.text);
  const text = (draft.listing ? draft.title : $('taskText').value.trim()) || (items.length ? listName() : '');
  if (!text) { $('recMsg').textContent = draft.listing ? 'Say or type an item first.' : 'Say or type a task first.'; return; }
  const date = $('taskDate').value, time = $('taskTime').value;
  if (time && !date) { $('recMsg').textContent = 'Add a date to go with the time.'; $('recMsg').scrollIntoView(); return; }
  const task = { id: uid(), done: false, created: Date.now(), ...draft.task, text, cat: draft.cat, priority: seg.taskPri, date, time, items };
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
function openReceipt(r, at) {
  recEdit = r;
  photo = r?.photo || null;
  photoJob = null;
  const f = r?.at ? toFields(r.at) : { date: at?.date || '', time: at?.time || '' };
  stopReading();
  autoFilled = at ? { recDate: f.date, recTime: f.time } : {}; // a photo may replace the tapped time
  $('recTitle').textContent = r ? 'Edit receipt' : at ? 'New appointment' : 'Scan a receipt or flyer';
  $('recName').value = r?.title || '';
  $('recDate').value = f.date;
  $('recTime').value = f.time;
  $('recLead').value = String(r ? r.lead || 0 : prefs.get('lead'));
  $('recNotes').value = r?.notes || '';
  $('recErr').textContent = $('noteMsg').textContent = $('nameMsg').textContent = '';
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
$('recDlg').addEventListener('close', () => { stopReading(); endVoice(); });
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
  if (!await finishWriting()) return;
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
let ticking = Promise.resolve(); // ticks are saved in the order they were tapped
const actions = {
  'get-reader': () => { getReader(); showReader(); },
  home: () => { location.hash = ''; },
  menu: openMenu,
  options: () => { location.hash = 'options'; },
  accent: (id) => { prefs.set('accent', id); render(); },
  'reset-options': async () => { if (await ask('Put all settings back to how they started?', 'Reset')) { prefs.reset(); cal.view = prefs.get('view'); render(); } },
  'cal-open': () => { cal.date = ymd(new Date()); location.hash = 'calendar'; },
  'cal-view': setCalView,
  'cal-day': (d) => { cal.date = d; setCalView('day'); },
  'cal-go': (d) => { cal.date = d; cal.picking = false; render(); },
  'cal-pick': () => { cal.picking = !cal.picking; render(); },
  'cal-pick-month': (n) => { cal.date = addMonths(cal.date, +n); render(); },
  'cal-today': () => { cal.date = ymd(new Date()); cal.picking = false; shownCal = ''; render(); },
  'cal-add': () => { const today = ymd(new Date()); openAdd(cal.view === 'schedule' || (cal.view === 'month' && cal.date.slice(0, 7) === today.slice(0, 7)) ? today : cal.date); },
  speak: () => openTask(null, true),
  type: () => openTask(null, false),
  'open-cat': (id) => { location.hash = `c-${id}`; },
  'new-cat': () => openCat(null),
  'edit-cat': () => openCat(currentCat()),
  'open-receipts': () => { location.hash = 'receipts'; },
  tick: (key) => {
    const [id, item] = key.split('/'), i = state.tasks.findIndex((t) => t.id === id);
    if (i < 0) return undefined;
    const items = state.tasks[i].items.map((x) => (x.id === item ? { ...x, done: !x.done } : x));
    const task = state.tasks[i] = { ...state.tasks[i], items }; // shown at once, so quick taps in the shop all count
    render();
    if (items.every((x) => x.done)) toast('Everything on the list is ticked');
    ticking = ticking.then(() => db.put('tasks', task)).catch((err) => { fail(err); return load(); });
    return ticking;
  },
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
addEventListener('hashchange', () => { render(); scrollTo(0, 0); $('view').focus({ preventScroll: true }); if (arriving) slideIn($('view'), arriving); arriving = 0; });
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
drive = !db.hosted && GOOGLE_CLIENT_ID ? await import('./drive.js').catch(() => null) : null;
const signedInNow = drive?.finishSignIn();
const DRIVE_PROBLEM = {
  offline: 'No connection. Your changes are saved on this phone and will sync later.',
  full: 'Your Google storage is full. Free up some space, then sync again.',
  'api-off': 'The Google Drive API is not turned on for this app yet. Turn it on in Google Cloud, wait a few minutes, then sync again.',
  damaged: 'The Jotbox file in your Google Drive could not be read, so nothing was changed. Your tasks are still on this phone.',
  newer: 'Your Google Drive has data from a newer Jotbox. Close and reopen the app to update it.',
};
let syncing = false, syncTimer, driveNote = '';
function showBadge() {
  const s = drive?.status();
  document.body.classList.toggle('unsynced', !!s?.connected && s.waiting && !s.signedIn);
}
function showDrive(msg = driveNote) {
  if (!drive) return;
  driveNote = msg;
  showBadge();
  const who = drive.account();
  $('whoName').textContent = who?.name || 'Jotbox';
  $('whoMail').textContent = who?.email || 'Saved on this phone';
  $('whoLetter').textContent = [...(who?.name || 'J')][0].toUpperCase();
  $('driveSpace').hidden = !who?.limit;
  $('driveSpace').value = who?.limit ? who.used / who.limit : 0;
  $('driveSpaceText').textContent = who?.limit ? `${(who.used / 2 ** 30).toFixed(1)} of ${Math.round(who.limit / 2 ** 30)} GB of Google storage used` : '';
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
  showDrive('');
  let msg;
  try {
    if (await drive.sync()) await load();
  } catch (err) {
    console.error(err);
    msg = err.code === 'signed-out' ? '' : DRIVE_PROBLEM[err.code] || 'Google Drive did not respond as expected. Your tasks are safe on this phone. Try again later.';
  }
  syncing = false;
  showDrive(msg || '');
  if (!msg && drive.status().waiting) syncSoon(); // something changed while syncing
}
function syncSoon() { clearTimeout(syncTimer); syncTimer = setTimeout(syncDrive, 3000); }
if (drive) {
  db.onChange(() => { if (drive.status().connected) { drive.markChanged(); showDrive(''); syncSoon(); } });
  $('driveBtn').onclick = () => (drive.status().signedIn ? syncDrive() : navigator.onLine ? drive.signIn() : showDrive(DRIVE_PROBLEM.offline));
  $('driveOff').onclick = async () => {
    if (!await ask('Stop syncing with Google Drive? Your tasks stay on this phone and in your Drive.', 'Disconnect')) return;
    drive.disconnect();
    showDrive('');
  };
  addEventListener('online', syncDrive);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) syncDrive(); });
}

const notice = (msg) => { $('view').innerHTML = `<h1>Jotbox</h1><p class="empty">${msg}</p>`; };
const slow = setTimeout(() => notice('Still loading your tasks. Check your connection.'), 10e3);
try {
  if (!route() && prefs.get('start') === 'calendar' && !signedInNow) history.replaceState(null, '', '#calendar');
  await load();
  document.body.classList.add('ready');
  checkDue();
  setInterval(checkDue, 15e3);
  setInterval(() => { if (route() === 'calendar' && !swipe && !document.hidden) render(); }, 60e3); // moves the line showing now
  if (drive) {
    showDrive({ refused: 'Google Drive was not connected.', 'no-drive': 'Google Drive was not connected. Try again and tick the Google Drive box.',
      mismatch: 'Google sign-in did not finish in this app. Try again.' }[signedInNow] || '');
    if (!signedInNow || signedInNow === 'ok') syncDrive();
    else openMenu();
    if (signedInNow === 'ok') toast('Google Drive connected');
  }
} catch (e) {
  console.error(e);
  notice(db.hosted ? 'Your tasks could not be loaded. Sign in to Claude, then reopen this page.'
    : 'Storage is blocked. If you are in private browsing, open this page in a normal tab.');
} finally { clearTimeout(slow); }
if (!db.hosted) navigator.serviceWorker?.register('sw.js').catch(console.error);
