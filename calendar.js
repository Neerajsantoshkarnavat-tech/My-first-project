// The calendar: turns receipts and dated tasks into events and draws them.
// Pure functions that return data or HTML; app.js owns state, taps and swipes.
const pad = (n) => String(n).padStart(2, '0');
export const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const fromYmd = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
export const addDays = (s, n) => { const d = fromYmd(s); d.setDate(d.getDate() + n); return ymd(d); };
/** Same day next month, or that month's last day (31 Jan becomes 28 Feb). */
export function addMonths(s, n) {
  const d = fromYmd(s), last = new Date(d.getFullYear(), d.getMonth() + n + 1, 0);
  return ymd(new Date(last.getFullYear(), last.getMonth(), Math.min(d.getDate(), last.getDate())));
}
export const weekStart = (s, first) => addDays(s, -((fromYmd(s).getDay() - first + 7) % 7));

export const VIEWS = { schedule: 'Schedule', day: 'Day', three: '3 days', week: 'Week', month: 'Month' };
const SPAN = { day: 1, three: 3, week: 7 };
export const step = (view, date, dir) => (view === 'month' ? addMonths(date, dir) : addDays(date, dir * (SPAN[view] || 0)));

/** Whole weeks covering the month of `date`. */
export function monthDays(date, first) {
  const start = weekStart(`${date.slice(0, 7)}-01`, first), days = [];
  for (let d = start; d.slice(0, 7) <= date.slice(0, 7); d = addDays(d, 7)) for (let i = 0; i < 7; i++) days.push(addDays(d, i));
  return days;
}

const HOUR_LONG = 60; // minutes an entry fills, as no end time is stored

/** Appointments and dated tasks as {kind, id, title, day, from, to, color, done}; from is null for all day. */
export function events({ receipts, tasks, categories }) {
  const out = [];
  for (const r of receipts) if (r.at) {
    const d = new Date(r.at), from = d.getHours() * 60 + d.getMinutes();
    out.push({ kind: 'receipt', id: r.id, title: r.title, day: ymd(d), from, to: Math.min(from + HOUR_LONG, 1440), color: '', done: r.done });
  }
  for (const t of tasks) if (/^\d{4}-\d\d-\d\d$/.test(t.date || '')) {
    const [h, m] = /^\d\d:\d\d$/.test(t.time || '') ? t.time.split(':').map(Number) : [];
    const from = h === undefined ? null : h * 60 + m;
    out.push({ kind: 'task', id: t.id, title: t.text, day: t.date, from, to: from === null ? null : Math.min(from + 30, 1440), color: categories.find((c) => c.id === t.cat)?.color || '#c5ccd4', done: t.done });
  }
  return out.sort((a, b) => a.day.localeCompare(b.day) || (a.from ?? -1) - (b.from ?? -1) || a.title.localeCompare(b.title));
}

/** Places overlapping entries side by side: adds col and cols to each. */
export function sideBySide(list) {
  const out = [];
  let group = [], ends = [], until = -1;
  const close = () => { group.forEach((e) => { e.cols = ends.length; }); group = []; ends = []; };
  for (const e of [...list].sort((a, b) => a.from - b.from || b.to - a.to)) {
    if (e.from >= until) { close(); until = -1; }
    let col = ends.findIndex((t) => t <= e.from);
    if (col < 0) col = ends.length;
    ends[col] = Math.max(e.to, e.from + 30); // short entries are drawn at least half an hour tall
    until = Math.max(until, ends[col]);
    const placed = { ...e, col };
    group.push(placed);
    out.push(placed);
  }
  close();
  return out;
}

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const fmt = (s, o) => fromYmd(s).toLocaleDateString([], o);
const icon = (p) => `<svg viewBox="0 0 24 24" aria-hidden="true">${p}</svg>`;
const paint = (e) => (e.color ? ` style="--e:${esc(e.color)};--on:#17202b"` : '');
const act = (e) => `data-act="edit-${e.kind}" data-id="${esc(e.id)}"`;

export function calendarView({ view, date, picking }, state, { first, timeStyle, today, now, height, scale }) {
  const list = events(state);
  const byDay = new Map();
  list.forEach((e) => byDay.set(e.day, [...(byDay.get(e.day) || []), e]));
  const on = (d) => byDay.get(d) || [];
  const clock = (min) => new Date(2000, 0, 1, 0, min).toLocaleTimeString([], timeStyle);
  const label = (e) => `${e.title}${e.from === null ? '' : `, ${clock(e.from)}`}${e.done ? ', done' : ''}`;
  const names = [...Array(7)].map((_, i) => fmt(addDays('2024-01-07', first + i), { weekday: 'narrow' })); // 7 Jan 2024 is a Sunday
  const thisYear = date.slice(0, 4) === today.slice(0, 4);

  const chip = (e) => `<span class="chip ${e.done ? 'done' : ''}"${paint(e)}>${esc(e.title)}</span>`;
  const month = () => {
    const days = monthDays(date, first), rows = days.length / 7;
    const fits = Math.max(1, Math.floor(((height - 100) / rows - 32 * scale) / (19 * scale)));
    return `<div class="names">${names.map((n) => `<span>${n}</span>`).join('')}</div>
      <div class="month" style="--rows:${rows}">${days.map((d) => {
        const all = on(d), shown = all.length > fits ? all.slice(0, fits - 1) : all;
        return `<button class="cell ${d.slice(0, 7) === date.slice(0, 7) ? '' : 'other'}" data-act="cal-day" data-id="${d}" aria-label="${esc(fmt(d, { weekday: 'long', day: 'numeric', month: 'long' }))}${all.length ? `: ${esc(all.map(label).join('; '))}` : ''}">
          <i class="${d === today ? 'today' : ''}">${+d.slice(8)}</i>${shown.map(chip).join('')}${all.length > shown.length ? `<span class="more">+${all.length - shown.length}</span>` : ''}</button>`;
      }).join('')}</div>`;
  };

  const grid = () => {
    const n = SPAN[view], start = view === 'week' ? weekStart(date, first) : date;
    const days = [...Array(n)].map((_, i) => addDays(start, i));
    const minute = now.getHours() * 60 + now.getMinutes();
    return `<div class="days" style="--n:${n}"><span></span>${days.map((d) => `<button class="${d === today ? 'today' : ''}" data-act="cal-day" data-id="${d}" aria-label="${esc(fmt(d, { weekday: 'long', day: 'numeric', month: 'long' }))}">${esc(fmt(d, { weekday: 'short' }))}<i>${+d.slice(8)}</i></button>`).join('')}
        <span class="gmt"></span>${days.map((d) => `<div class="allday">${on(d).filter((e) => e.from === null).map((e) => `<button class="chip ${e.done ? 'done' : ''}"${paint(e)} ${act(e)}>${esc(e.title)}</button>`).join('')}</div>`).join('')}</div>
      <div class="hours" id="calScroll"><div class="sheet" style="--n:${n}">
        <div class="clock">${[...Array(23)].map((_, h) => `<span style="top:calc(var(--h)*${h + 1})">${esc(new Date(2000, 0, 1, h + 1).toLocaleTimeString([], timeStyle).replace(/^(\d+):00(\s?[ap]\.?m\.?)$/i, '$1$2'))}</span>`).join('')}</div>
        ${days.map((d) => `<div class="col" data-day="${d}">${sideBySide(on(d).filter((e) => e.from !== null)).map((e) => `<button class="slot ${e.done ? 'done' : ''}" ${act(e)} aria-label="${esc(label(e))}"
            style="top:calc(var(--h)*${e.from / 60});height:calc(var(--h)*${Math.max(30, e.to - e.from) / 60} - 2px);left:${(e.col / e.cols) * 100}%;width:calc(${100 / e.cols}% - 3px)${e.color ? `;--e:${esc(e.color)};--on:#17202b` : ''}"><b>${esc(e.title)}</b>${n < 7 && e.to - e.from > 40 ? `<small>${esc(clock(e.from))}</small>` : ''}</button>`).join('')}
          ${d === today ? `<hr style="top:calc(var(--h)*${minute / 60})">` : ''}</div>`).join('')}
      </div></div>`;
  };

  const schedule = () => {
    const days = [...new Set([...byDay.keys(), today])].sort();
    let shown = '';
    return `<div class="agenda" id="calScroll">${days.map((d) => {
      const head = d.slice(0, 7) === shown ? '' : `<h2>${esc(fmt(d, { month: 'long', ...(d.slice(0, 4) === today.slice(0, 4) ? {} : { year: 'numeric' }) }))}</h2>`;
      shown = d.slice(0, 7);
      return `${head}<section class="${d === today ? 'today' : ''}" data-day="${d}"><button class="date" data-act="cal-day" data-id="${d}" aria-label="${esc(fmt(d, { weekday: 'long', day: 'numeric', month: 'long' }))}">${esc(fmt(d, { weekday: 'short' }))}<i>${+d.slice(8)}</i></button>
        <div>${on(d).map((e) => `<button class="entry ${e.done ? 'done' : ''}"${paint(e)} ${act(e)}><b>${esc(e.title)}</b><small>${e.from === null ? 'All day' : esc(e.kind === 'receipt' ? `${clock(e.from)} – ${clock(e.to)}` : clock(e.from))}</small></button>`).join('') || '<p>Nothing planned today</p>'}</div></section>`;
    }).join('')}</div>`;
  };

  const picker = () => `<div class="picker"><button data-act="cal-pick-month" data-id="-1" aria-label="Previous month">${icon('<path d="M15 5l-7 7 7 7"/>')}</button>
    <div class="mini">${names.map((x) => `<span>${x}</span>`).join('')}${monthDays(date, first).map((d) => `<button class="${d.slice(0, 7) === date.slice(0, 7) ? '' : 'other'} ${d === date ? 'chosen' : ''} ${d === today ? 'today' : ''} ${on(d).length ? 'busy' : ''}" data-act="cal-go" data-id="${d}" aria-label="${esc(fmt(d, { day: 'numeric', month: 'long' }))}">${+d.slice(8)}</button>`).join('')}</div>
    <button data-act="cal-pick-month" data-id="1" aria-label="Next month">${icon('<path d="M9 5l7 7-7 7"/>')}</button></div>`;

  return `<header class="calbar"><button data-act="menu" class="icon" aria-label="Menu">${icon('<path d="M4 7h16M4 12h16M4 17h16"/>')}</button>
      <button class="title" data-act="cal-pick" aria-expanded="${!!picking}"><h1>${esc(fmt(date, thisYear ? { month: 'long' } : { month: 'short', year: 'numeric' }))}</h1>${icon(picking ? '<path d="M7 14l5-5 5 5"/>' : '<path d="M7 10l5 5 5-5"/>')}</button>
      <button class="icon" data-act="cal-today" aria-label="Go to today"><span class="todayicon">${+today.slice(8)}</span></button>
      <button class="icon" data-act="home" aria-label="Categories">${icon('<rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="4" width="7" height="7" rx="1.5"/><rect x="4" y="13" width="7" height="7" rx="1.5"/><rect x="13" y="13" width="7" height="7" rx="1.5"/>')}</button></header>
    ${picking ? picker() : ''}
    <div class="page" id="calPage">${view === 'month' ? month() : view === 'schedule' ? schedule() : grid()}</div>
    <button class="fab" data-act="cal-add" aria-label="Add">${icon('<path d="M12 5v14M5 12h14"/>')}</button>`;
}
