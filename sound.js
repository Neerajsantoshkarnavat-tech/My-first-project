// Pure sound helpers: no DOM. Covered by tests/sound.test.js.
/**
 * Cuts a recording into pieces of at most 28 seconds, which is what the reader takes in one go, at the quietest
 * moment near the end of each. Pieces without speech are left out, as the reader makes words up for silence.
 */
export function windows(sound, rate, max = 28) {
  const step = Math.round(rate / 50), levels = []; // loudness of every 20 ms
  for (let i = 0; i + step <= sound.length; i += step) {
    let sum = 0;
    for (let j = i; j < i + step; j++) sum += sound[j] * sound[j];
    levels.push(Math.sqrt(sum / step));
  }
  const sorted = [...levels].sort((a, b) => a - b);
  const floor = sorted[Math.floor(sorted.length * 0.1)] || 0, peak = sorted[Math.floor(sorted.length * 0.99)] || 0;
  const speech = Math.max(0.003, Math.min(floor * 3, peak * 0.3));
  const loud = levels.map((l) => l > speech), out = [], size = max * 50;
  for (let from = 0; from < levels.length;) {
    while (from < levels.length && !loud[from]) from++; // silence before the words
    let to = Math.min(levels.length, from + size);
    if (to < levels.length) {
      let best = Infinity, at = to;
      for (let i = to - 1; i > to - size / 2; i--) { // average over 300 ms, so it is a pause and not a gap in a word
        let near = 0;
        for (let k = i - 7; k <= i + 7; k++) near += levels[k] || 0;
        if (near < best) { best = near; at = i; }
      }
      to = at;
    }
    let end = to;
    while (end > from && !loud[end - 1]) end--;
    let count = 0;
    for (let i = from; i < end; i++) if (loud[i]) count++;
    if (count >= 6) out.push(sound.slice(Math.max(0, (from - 10) * step), Math.min(sound.length, (end + 15) * step))); // 0.12 s of speech or more
    from = Math.max(to, from + 1);
  }
  return out;
}
