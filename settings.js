// Personal choices for this phone. They are not synced, so each phone can look different.
const KEY = 'jotbox.settings';

export const ACCENTS = { red: '#d63a26', orange: '#b85400', green: '#1b7a4b', teal: '#0b7285', blue: '#1a66d6', purple: '#7a3fc4', pink: '#c42570', grey: '#566475' };

/** Everything the settings page shows, in order. The first value is the default. */
export const GROUPS = [
  { title: 'Look', items: [
    { id: 'mode', label: 'Appearance', values: { auto: 'Same as phone', light: 'Light', dark: 'Dark' } },
    { id: 'accent', label: 'Colour theme', swatches: ACCENTS, values: Object.fromEntries(Object.keys(ACCENTS).map((k) => [k, k[0].toUpperCase() + k.slice(1)])) },
    { id: 'text', label: 'Text size', values: { normal: 'Normal', small: 'Small', large: 'Large', huge: 'Extra large' } },
    { id: 'tiles', label: 'Categories', values: { tiles: 'Large tiles', list: 'Compact list' } },
  ] },
  { title: 'Tasks', items: [
    { id: 'start', label: 'Open the app on', values: { home: 'Categories', calendar: 'Calendar' } },
    { id: 'order', label: 'Order categories by', values: { priority: 'Priority', name: 'Name', count: 'Most to do' } },
    { id: 'category', label: 'Usual category', values: { '': 'Chores' } }, // filled with the real categories
    { id: 'done', label: 'Done tasks', values: { show: 'Show', hide: 'Hide' } },
    { id: 'engine', label: 'Recording', values: { live: 'Words while I speak', after: 'Words after I stop' } },
    { id: 'voice', label: 'Voice language', values: { '': 'Same as phone', 'en-GB': 'English (UK)', 'en-US': 'English (US)', 'en-IN': 'English (India)', 'de-DE': 'German', 'hi-IN': 'Hindi', 'mr-IN': 'Marathi', 'fr-FR': 'French', 'es-ES': 'Spanish', 'it-IT': 'Italian', 'nl-NL': 'Dutch', 'pl-PL': 'Polish', 'tr-TR': 'Turkish' } },
  ] },
  { title: 'Calendar and reminders', items: [
    { id: 'week', label: 'Week starts on', values: { 1: 'Monday', 0: 'Sunday', 6: 'Saturday' } },
    { id: 'clock', label: 'Time format', values: { auto: 'Same as phone', 24: '24-hour (18:30)', 12: '12-hour (6:30 PM)' } },
    { id: 'lead', label: 'Usual reminder', values: { 0: 'At the appointment time', 30: '30 minutes before', 60: '1 hour before', 1440: '1 day before' } },
  ] },
];
// Object keys that look like numbers sort first, so defaults are written out.
const DEFAULTS = { mode: 'auto', accent: 'red', text: 'normal', tiles: 'tiles', start: 'home', order: 'priority', category: '', done: 'show', voice: '', engine: 'live', week: '1', clock: 'auto', lead: '0', view: 'month' };

let saved = {};
try { saved = JSON.parse(localStorage.getItem(KEY)) || {}; } catch { /* use the defaults */ }

export const get = (id) => {
  const known = GROUPS.flatMap((g) => g.items).find((i) => i.id === id)?.values;
  return saved[id] !== undefined && (!known || id === 'category' || saved[id] in known) ? saved[id] : DEFAULTS[id];
};
export function set(id, value) {
  saved[id] = value;
  try { localStorage.setItem(KEY, JSON.stringify(saved)); } catch { /* lasts until the app closes */ }
  apply();
}
export function reset() {
  saved = {};
  try { localStorage.removeItem(KEY); } catch { /* nothing stored */ }
  apply();
}

export const hour12 = () => ({ 12: true, 24: false })[get('clock')]; // undefined follows the phone
export const timeStyle = () => ({ hour: hour12() === false ? '2-digit' : 'numeric', minute: '2-digit', ...(hour12() === undefined ? {} : hour12() ? { hour12: true } : { hourCycle: 'h23' }) });

export function apply() {
  const root = document.documentElement;
  if (get('mode') === 'auto') delete root.dataset.mode; else root.dataset.mode = get('mode');
  root.style.setProperty('--mic', ACCENTS[get('accent')]);
  root.style.setProperty('--k', { small: 0.9, normal: 1, large: 1.15, huge: 1.3 }[get('text')]);
  document.querySelectorAll('meta[name=theme-color]').forEach((m, i) => {
    const dark = get('mode') === 'auto' ? i === 1 : get('mode') === 'dark';
    m.content = dark ? '#11161d' : '#ffffff';
  });
}
