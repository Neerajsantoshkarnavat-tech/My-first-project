// Pure helpers: no DOM, no storage. Covered by tests/lib.test.js.
export const COLORS = ['#ffc145', '#8fb8ff', '#ff8f70', '#7fcfa8', '#d3a4f5', '#f59ac0', '#c5d84b', '#6fd0dc'];

export const SEED_CATEGORIES = [
  { id: 'groceries', name: 'Groceries', color: COLORS[0], priority: 2 },
  { id: 'pret', name: 'PRET work', color: COLORS[1], priority: 2 },
  { id: 'ideas', name: 'Business ideas', color: COLORS[4], priority: 2 },
  { id: 'chores', name: 'Chores', color: COLORS[3], priority: 2 },
];

const KEYWORDS = {
  groceries: 'grocery groceries supermarket milk bread eggs egg butter cheese rice pasta flour sugar salt oil fruit fruits vegetables veggies apples bananas onions tomatoes potatoes chicken fish meat yogurt cereal coffee tea snacks juice',
  pret: 'pret work shift rota roster manager meeting colleague team store boss payroll timesheet training',
  ideas: 'business idea ideas startup product customers market brand invest invention',
  chores: 'chore chores clean cleaning wash laundry dishes vacuum hoover tidy iron bins trash rubbish fix repair mow garden',
};

const words = (s) => s.toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];

/** Best category for the text, or null when nothing matches. */
export function guessCategory(text, categories) {
  const said = new Set(words(text));
  let best = null, top = 0;
  for (const c of categories) {
    const name = words(c.name).filter((w) => w.length > 2);
    const keys = (KEYWORDS[c.id] || '').split(' ');
    const score = name.filter((w) => said.has(w)).length * 3 + keys.filter((w) => said.has(w)).length;
    if (score > top) { top = score; best = c.id; }
  }
  return best;
}

export const soundsUrgent = (text) => /\b(urgent|urgently|asap|important|high priority)\b/i.test(text);

export const byPriority = (a, b) => b.priority - a.priority || a.created - b.created;

/** Local date + time fields to a timestamp. */
export const toTimestamp = (date, time) => new Date(`${date}T${time}`).getTime();

export function toFields(ts) {
  const d = new Date(ts), p = (n) => String(n).padStart(2, '0');
  return { date: `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`, time: `${p(d.getHours())}:${p(d.getMinutes())}` };
}

const utc = (ts) => new Date(ts).toISOString().replace(/[-:]|\.\d{3}/g, '');
const icsText = (s) => s.replace(/[\\;,]/g, '\\$&').replace(/\r?\n/g, '\\n');

function fold(line) { // calendar files limit lines to 75 bytes
  const enc = new TextEncoder();
  let out = '', size = 0;
  for (const ch of line) {
    const n = enc.encode(ch).length;
    if (size + n > 74) { out += '\r\n '; size = 1; }
    out += ch; size += n;
  }
  return out;
}

const HOUR = 3600e3;

export function buildIcs(r, now = Date.now()) {
  return [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Jotbox//EN', 'METHOD:PUBLISH', 'BEGIN:VEVENT',
    `UID:${r.id}@jotbox`, `SEQUENCE:${r.rev || 0}`, `DTSTAMP:${utc(now)}`,
    `DTSTART:${utc(r.at)}`, `DTEND:${utc(r.at + HOUR)}`, `SUMMARY:${icsText(r.title)}`,
    ...(r.notes ? [`DESCRIPTION:${icsText(r.notes)}`] : []),
    'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${icsText(r.title)}`, `TRIGGER:-PT${r.lead || 0}M`, 'END:VALARM',
    'END:VEVENT', 'END:VCALENDAR', '',
  ].map(fold).join('\r\n');
}

export const googleUrl = (r) => 'https://calendar.google.com/calendar/render?' + new URLSearchParams({
  action: 'TEMPLATE', text: r.title, dates: `${utc(r.at)}/${utc(r.at + HOUR)}`, details: r.notes || '',
});

/**
 * Splits spoken or typed text into list items: at new lines, commas, "comma", "next" and "and".
 * With commas, "and" counts only at the end, so "milk, salt and pepper, eggs and bread" gives four items.
 */
export function splitItems(text) {
  const parts = text.replace(/^\s*(?:(?:i|we)\s+(?:need|want|have)\s+(?:to\s+)?)?(?:(?:buy|get)\s+)?/i, '')
    .split(/\s*[\n,;•]\s*|\s+(?:comma|next)\s+/i).filter((p) => p.trim());
  const last = parts.pop();
  if (last) parts.push(...last.split(/\s+(?:and|und|&)\s+/i));
  return parts.map((p) => p.trim().replace(/^(?:and|und|&|[-*])\s+/i, '').replace(/[.\s]+$/, '')).filter(Boolean).map((p) => p[0].toUpperCase() + p.slice(1));
}
