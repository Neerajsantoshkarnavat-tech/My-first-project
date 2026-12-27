// Finds the appointment in text read from a receipt or flyer (English and German).
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const GERMAN = { mär: 2, mrz: 2, mae: 2, mai: 4, okt: 9, dez: 11 };
const MONTH = '(jan(?:uary|uar)?|feb(?:ruary|ruar)?|mar(?:ch)?|märz?|mrz|maerz|apr(?:il)?|may|mai|june?|juni?|july?|juli?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|okt(?:ober)?|nov(?:ember)?|dec(?:ember)?|dez(?:ember)?)\\b\\.?';
const YEAR = '(?:,?\\s*(20\\d\\d))?';
const monthOf = (s) => { const k = s.toLowerCase().slice(0, 3); return GERMAN[k] ?? MONTHS.indexOf(k); };

const GOOD = /appointment|termin|pick.?up|collect|ready|abhol|due|fällig|event|beginn|start|doors|einlass|join|until|bis\b|when|wann/i;
const HOURS = /opening|open\b|öffnungszeit|geöffnet|\b(mo|mon|monday|montag)\b\.?\s*(-|–|to|bis)\s*(fr|sa|so|fri|sat|sun)/i;

function valid(y, m, d) {
  const t = new Date(y, m, d);
  return t.getMonth() === m && t.getDate() === d ? t : null;
}
/** Without a year, take the coming date, unless it was only just passed. */
function noYear(m, d, today) {
  const t = valid(today.getFullYear(), m, d);
  if (t && today - t < 60 * 864e5) return t;
  return valid(today.getFullYear() + 1, m, d);
}

function findDates(line, today, monthFirst) {
  const out = [];
  let rest = line;
  const take = (re, make) => {
    rest = rest.replace(new RegExp(re, 'giu'), (...a) => {
      const t = make(a);
      if (!t) return a[0];
      out.push({ t, col: a[a.length - 2] });
      return ' '.repeat(a[0].length); // so a date is never read again as a time
    });
  };
  const year = (y) => (y.length === 2 ? 2000 + +y : +y);
  take('(?<!\\d)(20\\d\\d)[-/.](\\d{1,2})[-/.](\\d{1,2})(?!\\d)', (a) => valid(+a[1], a[2] - 1, +a[3]));
  take('(?<![\\d.])(\\d{1,2})\\s?([./-])\\s?(\\d{1,2})\\s?\\2(?:\\s?(20\\d\\d)|(\\d\\d)(?![:.]\\d))(?!\\d)', (a) => {
    const yr = year(a[4] || a[5]), x = +a[1], y = +a[3], us = a[2] === '/' && monthFirst;
    return (us ? valid(yr, x - 1, y) : valid(yr, y - 1, x)) || (us ? valid(yr, y - 1, x) : valid(yr, x - 1, y));
  });
  const named = (y, m, d) => (y ? valid(+y, monthOf(m), +d) : noYear(monthOf(m), +d, today));
  take(`(?<!\\d)(\\d{1,2})(?:st|nd|rd|th|\\.)?\\s*(?:of\\s+)?${MONTH}${YEAR}(?!\\d)`, (a) => named(a[3], a[2], a[1]));
  take(`\\b${MONTH}\\s*(\\d{1,2})(?:st|nd|rd|th)?(?![\\d:])${YEAR}(?!\\d)`, (a) => named(a[3], a[1], a[2]));
  take('(?<![\\d.,])(\\d{1,2})\\.\\s?(\\d{1,2})\\.(?!\\s?\\d{2,4}(?!\\d|\\s?[:.]\\d|\\s?uhr))', (a) => noYear(a[2] - 1, +a[1], today));
  take('(?<![\\d/])(\\d{1,2})/(\\d{1,2})(?![\\d/])', (a) => (monthFirst ? noYear(a[1] - 1, +a[2], today) : noYear(a[2] - 1, +a[1], today)));
  return { dates: out, rest };
}

function findTimes(rest) {
  const out = [];
  const take = (re, make) => {
    rest = rest.replace(new RegExp(re, 'giu'), (...a) => {
      const [h, m] = make(a);
      if (h > 23 || m > 59) return a[0];
      out.push({ time: `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`, col: a[a.length - 2] });
      return ' '.repeat(a[0].length);
    });
  };
  take('(?<![\\d.,:])(\\d{1,2})(?:[:.](\\d\\d))?\\s?([ap])\\.?\\s?m\\b\\.?', (a) => (+a[1] > 12 ? [99, 0] : [(a[1] % 12) + (/p/i.test(a[3]) ? 12 : 0), +(a[2] || 0)]));
  take('(?<![\\d.,:])(\\d{1,2})(?:[:.](\\d\\d))?\\s?(?:uhr|h)\\b', (a) => [+a[1], +(a[2] || 0)]);
  take('(?<![\\d.,:])(\\d{1,2}):(\\d\\d)(?!\\d)', (a) => [+a[1], +a[2]]);
  return out.sort((a, b) => a.col - b.col);
}

const ymd = (t) => `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;

/** Returns {date, time, past}. date/time are '' when not found; past is a date that has gone by. */
export function findAppointment(text, now = new Date(), monthFirst = false) {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  const dates = [], times = [];
  lines.forEach((line, row) => {
    const found = findDates(line, today, monthFirst);
    const near = GOOD.test(line) || GOOD.test(lines[row - 1] || '');
    found.dates.forEach((d) => dates.push({ ...d, row, near }));
    if (!HOURS.test(line)) findTimes(found.rest).forEach((t) => times.push({ ...t, row }));
  });
  const coming = dates.filter((d) => d.t >= today && d.t - today < 3 * 366 * 864e5);
  if (!coming.length) {
    const last = dates.filter((d) => d.t < today).sort((a, b) => b.t - a.t)[0];
    return { date: '', time: '', past: last ? ymd(last.t) : '' };
  }
  const best = [...coming].sort((a, b) => b.near - a.near || a.row - b.row || a.col - b.col)[0];
  // A time belongs to the closest date; one printed beside another date is not ours.
  const gap = (t, d) => Math.abs(t.row - d.row) * 1000 + Math.abs(t.col - d.col);
  const ours = times.filter((t) => Math.abs(t.row - best.row) <= 5 && dates.every((d) => ymd(d.t) === ymd(best.t) || gap(t, best) <= gap(t, d)));
  const time = ours.sort((a, b) => Math.abs(a.row - best.row) - Math.abs(b.row - best.row) || a.row - b.row || a.col - b.col)[0];
  return { date: ymd(best.t), time: time?.time || '', past: '' };
}
