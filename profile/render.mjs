// Draws every card (light + dark) into profile/cards/ and writes README.md.
import { createHash } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import sharp from 'sharp';
import * as icons from 'simple-icons';
import subsetFont from 'subset-font';

const config = JSON.parse(await readFile('profile/config.json', 'utf8'));
const data = JSON.parse(await readFile('profile/data/github.json', 'utf8').catch(() => '{}'));
const OUT = 'profile/cards';
const CYCLE = 13; // seconds: build, hold, clear
const STEP = 0.05; // seconds between two delay classes

// ---------- helpers ----------
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const r1 = (n) => Math.round(n * 10) / 10;
const range = (n) => Array.from({ length: n }, (_, i) => i);
const hash = (s) => createHash('sha1').update(s).digest('hex');
const fmt = (n) => n.toLocaleString('en-US');
function rng(seed) { // repeatable, so an unchanged profile gives unchanged files
  let a = parseInt(hash(seed).slice(0, 8), 16);
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const mix = (a, b, t) => '#' + rgb(a).map((v, i) => Math.round(v + (rgb(b)[i] - v) * t).toString(16).padStart(2, '0')).join('');
function ramp(colors, n) {
  return range(n).map((i) => {
    const p = (i / (n - 1)) * (colors.length - 1);
    const k = Math.min(Math.floor(p), colors.length - 2);
    return mix(colors[k], colors[k + 1], p - k);
  });
}
const lum = (h) => {
  const [r, g, b] = rgb(h).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };

const fontFiles = {
  400: await readFile('node_modules/jetbrains-mono/fonts/webfonts/JetBrainsMono-Regular.woff2'),
  700: await readFile('node_modules/jetbrains-mono/fonts/webfonts/JetBrainsMono-Bold.woff2'),
};

// One card. Collects the letters and delays it uses, so each SVG carries only what it needs.
class Card {
  constructor(width, height, theme, label) {
    Object.assign(this, { width, height, theme, label, parts: [], css: [], delays: new Set(), chars: { 400: '', 700: '' } });
  }
  add(...s) { this.parts.push(...s); return this; }
  d(seconds) { const k = Math.max(0, Math.round(seconds / STEP)); this.delays.add(k); return `d${k}`; }
  text(x, y, s, { size = 22, weight = 400, fill = this.theme.text, anchor, cls = '', delay } = {}) {
    this.chars[weight] += s;
    const c = [delay === undefined ? '' : `in ${this.d(delay)}`, cls].join(' ').trim();
    this.add(`<text x="${r1(x)}" y="${r1(y)}" font-size="${size}"${weight === 700 ? ' font-weight="700"' : ''} fill="${fill}"${anchor ? ` text-anchor="${anchor}"` : ''}${c ? ` class="${c}"` : ''}>${esc(s)}</text>`);
    return this;
  }
  title(s, note, x = 36) {
    this.add(`<rect x="${x}" y="34" width="16" height="16" rx="4" fill="${this.theme.squares[3]}"/>`);
    this.text(x + 28, 50, s, { size: 24, weight: 700 });
    if (note) this.text(x + 28 + (s.length + 1) * 14.4, 50, note, { size: 20, fill: this.theme.muted });
    return this;
  }
  sample() { return this.text(this.width - 32, 50, 'Sample data', { size: 17, fill: this.theme.muted, anchor: 'end' }); }
  async save(name) {
    let fonts = '';
    for (const w of [400, 700]) {
      if (!this.chars[w]) continue;
      const font = await subsetFont(fontFiles[w], [...new Set(this.chars[w])].sort().join(''), { targetFormat: 'woff2' });
      fonts += `@font-face{font-family:J;font-weight:${w};src:url(data:font/woff2;base64,${font.toString('base64')}) format("woff2")}`;
    }
    const delays = [...this.delays].sort((a, b) => a - b).map((k) => `.d${k}{animation-delay:${r1(k * STEP * 100) / 100}s}`).join('');
    const t = this.theme;
    await writeFile(`${OUT}/${name}-${t.name}.svg`,
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${this.width} ${this.height}" width="${this.width}" height="${this.height}" role="img" aria-label="${esc(this.label)}">` +
      `<style>${fonts}text{font-family:J,ui-monospace,Menlo,Consolas,monospace;font-variant-ligatures:none}` +
      // Without animation every element simply sits in its finished place.
      `.in,.pop,.flip,.drop{animation:in ${CYCLE}s infinite both}.pop{animation-name:pop}.flip{animation-name:flip}.drop{animation-name:drop}` +
      `.pop,.flip,.drop{transform-box:fill-box;transform-origin:center}` +
      `@keyframes in{0%{opacity:0}2.5%,88%{opacity:1}91%,to{opacity:0}}` +
      `@keyframes pop{0%{opacity:0;transform:scale(.2)}2%{opacity:1;transform:scale(1.15)}3.2%,88%{opacity:1;transform:none}90.5%,to{opacity:0;transform:scale(.2)}}` +
      `@keyframes flip{0%{opacity:0;transform:scaleX(0)}4%,88%{opacity:1;transform:none}91%,to{opacity:0;transform:scaleX(0)}}` +
      `@keyframes drop{0%{opacity:0;transform:translateY(-70px)}1%{opacity:1}3.4%,88%{opacity:1;transform:none}91%,to{opacity:0;transform:none}}` +
      this.css.join('') + delays +
      `@media(prefers-reduced-motion:reduce){*{animation:none!important}}</style>` +
      `<rect x="1" y="1" width="${this.width - 2}" height="${this.height - 2}" rx="18" fill="${t.card}" stroke="${t.border}" stroke-width="2"/>` +
      this.parts.join('') + '</svg>\n');
  }
}
const sq = (x, y, s, fill, extra = '') => `<rect x="${r1(x)}" y="${r1(y)}" width="${s}" height="${s}" rx="${r1(s * 0.22)}"${fill ? ` fill="${fill}"` : ''}${extra}/>`;
// Many squares that share a colour as one path: far smaller than one <rect> each.
const sqPath = (cells, s) => {
  const k = r1(s * 0.22), m = r1(s - 2 * k);
  return cells.map(([x, y]) => `M${r1(x + k)} ${r1(y)}h${m}q${k} 0 ${k} ${k}v${m}q0 ${k}-${k} ${k}h-${m}q-${k} 0-${k}-${k}v-${m}q0-${k} ${k}-${k}z`).join('');
};

// ---------- photo: N x N tones, -1 is background ----------
const N = config.photoGrid ?? 40;
async function photoTones() {
  // Even out the light locally first, so eyes in the shade still show up in so few squares.
  const size = 400, alpha = await sharp(config.photo).ensureAlpha().resize(size, size).extractChannel(3).png().toBuffer();
  const even = await sharp(config.photo).removeAlpha().resize(size, size).gamma(2).clahe({ width: 130, height: 130, maxSlope: 2 }).png().toBuffer();
  const joined = await sharp(even).joinChannel(alpha).png().toBuffer();
  const { data: px, info } = await sharp(joined).resize(N, N, { kernel: 'lanczos3' }).sharpen({ sigma: 1, m1: 1.2, m2: 2 }).raw().toBuffer({ resolveWithObject: true });
  const tone = range(N * N).map((i) => {
    const o = i * info.channels;
    return px[o + 3] < 128 ? -1 : (0.299 * px[o] + 0.587 * px[o + 1] + 0.114 * px[o + 2]) / 255;
  });
  // Blend a plain stretch with rank order, so hair and skin both keep detail.
  const sorted = tone.filter((t) => t >= 0).sort((a, b) => a - b);
  const lo = sorted[Math.floor(sorted.length * 0.02)], hi = sorted[Math.floor(sorted.length * 0.98)];
  return tone.map((t) => {
    if (t < 0) return -1;
    const stretch = Math.min(1, Math.max(0, (t - lo) / (hi - lo)));
    const rank = sorted.findIndex((v) => v >= t) / sorted.length;
    return 0.6 * stretch + 0.4 * rank;
  });
}
const tones = await photoTones();

// ---------- 5x7 pixel letters ----------
const GLYPHS = Object.fromEntries(Object.entries({
  A: '0E11111F111111', B: '1E11111E11111E', C: '0E11101010110E', D: '1E11111111111E', E: '1F10101E10101F', F: '1F10101E101010', G: '0E11101711110F',
  H: '1111111F111111', I: '0E04040404040E', J: '0702020202120C', K: '11121418141211', L: '1010101010101F', M: '111B1515111111', N: '11111915131111',
  O: '0E11111111110E', P: '1E11111E101010', Q: '0E11111115120D', R: '1E11111E141211', S: '0F10100E01011E', T: '1F040404040404', U: '1111111111110E',
  V: '11111111110A04', W: '1111111515150A', X: '11110A040A1111', Y: '11110A04040404', Z: '1F01020408101F',
  0: '0E11131519110E', 1: '040C040404040E', 2: '0E11010204081F', 3: '1F02040201110E', 4: '02060A121F0202', 5: '1F101E0101110E', 6: '0608101E11110E',
  7: '1F010204080808', 8: '0E11110E11110E', 9: '0E11110F01020C', ' ': '00000000000000', '-': '0000001F000000', '.': '00000000000C0C',
}).map(([k, v]) => [k, v.match(/../g).map((h) => parseInt(h, 16))]));

// ---------- cards ----------
const cards = {
  async header(t) {
    const c = new Card(1280, 420, t, `${config.fullName}. ${config.role}. ${config.location}.`);
    // photo
    const P = 360 / N, S = r1(P * 0.85), X = 34, Y = 30;
    const shades = ramp(t.squares.slice(1), 7);
    if (t.name === 'light') shades.reverse(); // dark hair stays dark on a light card
    const empty = [], groups = new Map(), rand = rng('photo');
    tones.forEach((tone, i) => {
      const x = i % N, y = Math.floor(i / N);
      const at = [X + x * P, Y + y * P];
      empty.push(at);
      if (tone < 0) return;
      const delay = c.d(0.1 + (Math.hypot(x - N / 2, y - N / 2) / (N * 0.7)) * 1.6 + rand() * 0.45);
      const fill = shades[Math.min(6, Math.floor(tone * 7))];
      if (!groups.has(delay)) groups.set(delay, new Map());
      const g = groups.get(delay);
      g.set(fill, [...(g.get(fill) ?? []), at]);
    });
    c.add(`<path fill="${t.squares[0]}" d="${sqPath(empty, S)}"/>`);
    for (const [delay, g] of groups) {
      c.add(`<g class="in ${delay}">${[...g].map(([fill, cells]) => `<path fill="${fill}" d="${sqPath(cells, S)}"/>`).join('')}</g>`);
    }
    // name
    const name = config.name.toUpperCase();
    const cols = name.length * 6 - 1 + 4, rows = 11, left = 446;
    const p = Math.min(24, 798 / cols), s = r1(p * 0.84), top = 30 + (264 - rows * p) / 2;
    const cell = (x, y) => [left + x * p, top + y * p];
    c.css.push(
      `.noise{opacity:0;animation:noise ${CYCLE}s infinite both}@keyframes noise{0%{opacity:0}2%,9%{opacity:1}15%,to{opacity:0}}`,
      `.lit{fill:${t.squares[3]};animation:lit ${CYCLE}s infinite both}@keyframes lit{0%{opacity:0;fill:${t.squares[4]}}2%{opacity:1;fill:${t.squares[4]}}7%,38%{fill:${t.squares[3]}}41%{fill:${t.highlight}}46%,82%{opacity:1;fill:${t.squares[3]}}85%,to{opacity:0;fill:${t.squares[3]}}}`);
    c.add(`<path fill="${t.squares[0]}" d="${sqPath(range(cols * rows).map((i) => cell(i % cols, Math.floor(i / cols))), s)}"/>`);
    const rn = rng(name);
    for (let x = 0; x < cols; x++) {
      const by = {};
      for (let y = 0; y < rows; y++) { const l = Math.floor(rn() * 6.5) - 2; if (l > 0) (by[l] ??= []).push(cell(x, y)); }
      c.add(`<g class="noise ${c.d(rn() * 0.5 + x * 0.012)}">${Object.entries(by).map(([l, cs]) => `<path fill="${t.squares[l]}" d="${sqPath(cs, s)}"/>`).join('')}</g>`);
    }
    for (let x = 0; x < cols; x++) {
      const letter = GLYPHS[name[Math.floor((x - 2) / 6)]], bit = (x - 2) % 6;
      if (x < 2 || !letter || bit > 4) continue;
      const on = range(7).filter((y) => (letter[y] >> (4 - bit)) & 1).map((y) => cell(x, y + 2));
      if (on.length) c.add(`<path class="lit ${c.d(1.3 + x * 0.045)}" d="${sqPath(on, s)}"/>`);
    }
    c.text(left, 346, config.role, { size: 31, weight: 700, delay: 1.2 });
    c.add(`<g class="in ${c.d(1.5)}">${sq(left, 370, 14, t.squares[3])}</g>`);
    c.text(left + 26, 384, config.location, { size: 23, fill: t.muted, delay: 1.5 });
    await c.save('header');
  },

  async about(t) {
    const rowH = 54, n = config.about.length, H = 92 + n * rowH;
    const c = new Card(1280, H, t, 'About: ' + config.about.map((a) => `${a.text} (${a.date})`).join('; ') + '.');
    c.title('about', 'git log --graph');
    const y0 = 104, len = (n - 1) * rowH;
    c.css.push(`.branch{stroke-dasharray:${len};animation:branch ${CYCLE}s infinite both}@keyframes branch{0%{stroke-dashoffset:${len}}16%,88%{stroke-dashoffset:0;opacity:1}91%{stroke-dashoffset:0;opacity:0}to{stroke-dashoffset:${len};opacity:0}}`);
    c.add(`<path class="branch" d="M46 ${y0 - 8}v${len}" stroke="${t.squares[2]}" stroke-width="4" fill="none"/>`);
    config.about.forEach((a, i) => {
      const y = y0 + i * rowH, delay = 0.1 + i * 0.32;
      c.add(`<g class="pop ${c.d(delay)}">${sq(36, y - 18, 20, t.squares[i ? 3 : 4], ` stroke="${t.card}" stroke-width="3"`)}</g>`);
      c.text(80, y, hash(a.type + a.text + a.date).slice(0, 7), { size: 22, fill: t.muted, delay });
      let x = 80 + 8 * 13.2;
      if (!i) { c.text(x, y, '(HEAD -> main)', { size: 22, weight: 700, fill: t.squares[t.name === 'dark' ? 4 : 3], delay }); x += 15 * 13.2; }
      c.text(x, y, a.type + ':', { size: 22, weight: 700, fill: t.squares[t.name === 'dark' ? 4 : 3], delay });
      x += (a.type.length + 2) * 13.2;
      c.text(x, y, a.text, { size: 22, delay });
      c.text(1244, y, a.date, { size: 20, fill: t.muted, anchor: 'end', delay });
      const end = x + a.text.length * 13.2;
      if (end > 1244 - a.date.length * 12 - 12) console.warn(`About line ${i + 1} is too long: shorten "${a.text}"`);
    });
    await c.save('about');
  },

  async stack(t) {
    const gap = 12, w = (1280 - 72 - 7 * gap) / 8, h = 138, rows = Math.ceil(config.stack.length / 8);
    const c = new Card(1280, 78 + rows * (h + gap) + 22, t, 'Stack: ' + config.stack.map((s) => s.name).join(', ') + '.');
    c.title('stack', 'the tools I build with');
    config.stack.forEach((s, i) => {
      const x = 36 + (i % 8) * (w + gap), y = 78 + Math.floor(i / 8) * (h + gap);
      c.add(`<g class="flip ${c.d(0.1 + i * 0.11)}"><rect x="${r1(x)}" y="${y}" width="${r1(w)}" height="${h}" rx="16" fill="${t.squares[0]}"/>`);
      c.add(icon(s.icon, x + w / 2 - 27, y + 24, 54, t, t.squares[0]));
      c.text(x + w / 2, y + 116, s.name, { size: 17, anchor: 'middle' });
      c.add('</g>');
    });
    await c.save('stack');
  },

  async stats(t) {
    const real = data.stats;
    const days = calendar().days;
    const values = {
      ...(real ?? { commits: 320, pullRequests: 24, issues: 9, stars: 12, repos: 30 }),
      activeDays: days.filter((d) => d[1]).length,
      languages: Object.keys(data.languages ?? {}).length,
    };
    const names = { commits: 'Commits', pullRequests: 'PRs', issues: 'Issues', stars: 'Stars', repos: 'Repos', followers: 'Followers', activeDays: 'Active days', languages: 'Languages' };
    const shown = config.stats.filter((k) => values[k] > 0).slice(0, 5);
    const c = new Card(630, 430, t, real ? 'GitHub stats: ' + shown.map((k) => `${fmt(values[k])} ${names[k].toLowerCase()}`).join(', ') + '.' : 'GitHub stats, sample data.');
    c.title('stats');
    if (!real) c.sample();
    const max = Math.max(...shown.map((k) => values[k]), 1), colW = 558 / shown.length, base = 366, P = 20;
    shown.forEach((k, i) => {
      const cx = 36 + colW * (i + 0.5), n = Math.max(1, Math.round((12 * Math.log(values[k] + 1)) / Math.log(max + 1)));
      const x0 = cx - 2 * P + 1.5;
      for (let j = 0; j < n; j++) {
        const fill = t.squares[j >= n - 1 ? 4 : j >= n / 2 ? 3 : 2];
        c.add(`<path class="drop ${c.d(0.1 + i * 0.22 + j * 0.09)}" fill="${fill}" d="${sqPath(range(4).map((q) => [x0 + q * P, base - (j + 1) * P]), 17)}"/>`);
      }
      c.text(cx, base - n * P - 14, fmt(values[k]), { size: 26, weight: 700, anchor: 'middle', delay: 0.3 + i * 0.22 + n * 0.09 });
      c.text(cx, base + 30, names[k], { size: 16, fill: t.muted, anchor: 'middle' });
    });
    await c.save('stats');
  },

  async languages(t) {
    const real = data.languages && Object.keys(data.languages).length;
    const sizes = real ? data.languages : { TypeScript: 46, Python: 27, JavaScript: 14, 'C#': 8, Rust: 5 };
    const total = Object.values(sizes).reduce((a, b) => a + b, 0);
    const sorted = Object.entries(sizes).map(([k, v]) => [k, (v / total) * 100]).sort((a, b) => b[1] - a[1]);
    let top = sorted.slice(0, sorted.length > 6 ? 5 : 6);
    if (sorted.length > 6) top.push(['Other', sorted.slice(5).reduce((a, b) => a + b[1], 0)]);
    // Largest remainder, so the squares always add up to 100.
    const parts = top.map(([name, pct]) => ({ name, pct, n: Math.floor(pct) }));
    [...parts].sort((a, b) => (b.pct - b.n) - (a.pct - a.n)).slice(0, 100 - parts.reduce((a, b) => a + b.n, 0)).forEach((q) => q.n++);
    const colors = t.languages;
    const c = new Card(630, 430, t, real ? 'Languages: ' + parts.map((q) => `${q.name} ${q.n}%`).join(', ') + '.' : 'Languages, sample data.');
    c.title('languages');
    if (!real) c.sample();
    const cells = parts.flatMap((q, i) => Array(q.n).fill(i)), P = 31;
    cells.forEach((l, i) => c.add(sq(36 + (i % 10) * P, 84 + Math.floor(i / 10) * P, 26, colors[l], ` class="pop ${c.d(0.1 + i * 0.022)}"`)));
    let before = 0;
    parts.forEach((q, i) => {
      const y = 106 + i * 50, delay = 0.1 + before * 0.022;
      before += q.n;
      c.add(`<g class="in ${c.d(delay)}">${sq(376, y - 16, 18, colors[i])}</g>`);
      c.text(406, y, q.name, { size: 19, delay });
      c.text(596, y, `${q.n || '<1'}%`, { size: 19, weight: 700, anchor: 'end', delay });
    });
    await c.save('languages');
  },

  async streak(t) {
    const cal = calendar(), { days } = cal;
    const max = Math.max(...days.map((d) => d[1]), 1);
    const level = (n) => (n ? Math.min(4, Math.ceil((Math.sqrt(n) / Math.sqrt(max)) * 4)) : 0);
    // longest run (the most recent one wins a tie) and the current run
    let best = [0, -1], start = 0;
    days.forEach((d, i) => { if (!d[1]) start = i + 1; else if (i - start >= best[1] - best[0]) best = [start, i]; });
    const longest = best[1] < 0 ? 0 : best[1] - best[0] + 1;
    let end = days.length - 1;
    if (!days[end][1]) end--; // today may simply not have started yet
    let current = 0;
    while (end - current >= 0 && days[end - current][1]) current++;
    const day = (iso) => new Date(iso + 'T00:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
    const span = (a, b) => (a === b ? day(a) : `${day(a)} - ${day(b)}`);
    const active = days.filter((d) => d[1]).length;
    const figures = [
      [cal.total, 'contributions', 'in the last year'],
      // A running streak when there is one, otherwise the number of active days.
      current ? [current, current === 1 ? 'day streak now' : 'days streak now', span(days[end - current + 1][0], days[end][0])] : [active, 'active days', 'in the last year'],
      [longest, longest === 1 ? 'day longest streak' : 'days longest streak', longest ? span(days[best[0]][0], days[best[1]][0]) : ''],
    ];
    const c = new Card(1280, 318, t, cal.sample ? 'Contribution streak, sample data.' : 'Contributions: ' + figures.map((f) => f.join(' ')).join('; ') + '.');
    c.title('streak', 'one year, one square a day');
    if (cal.sample) c.sample();
    const P = 16.6, S = 13.6, X = 36, Y = 126, offset = new Date(days[0][0] + 'T00:00:00Z').getUTCDay();
    const at = (i) => { const k = i + offset; return [X + Math.floor(k / 7) * P, Y + (k % 7) * P]; };
    c.add(`<path fill="${t.squares[0]}" d="${sqPath(days.map((_, i) => at(i)), S)}"/>`);
    const cols = new Map();
    days.forEach((d, i) => {
      if (!d[1]) return;
      const col = Math.floor((i + offset) / 7);
      if (!cols.has(col)) cols.set(col, {});
      (cols.get(col)[level(d[1])] ??= []).push(at(i));
    });
    for (const [col, by] of cols) c.add(`<g class="in ${c.d(0.1 + col * 0.04)}">${Object.entries(by).map(([l, cs]) => `<path fill="${t.squares[l]}" d="${sqPath(cs, S)}"/>`).join('')}</g>`);
    let lastX = -99;
    days.forEach((d, i) => {
      if (!d[0].endsWith('-01')) return;
      const x = at(i)[0];
      if (x - lastX < 40 || x > X + 51 * P) return;
      lastX = x;
      c.text(x, Y - 12, day(d[0]).slice(0, 3), { size: 16, fill: t.muted });
    });
    for (let i = best[0]; i <= best[1]; i++) {
      const [x, y] = at(i);
      c.add(sq(x - 1, y - 1, S + 2, t.squares[4], ` stroke="${t.text}" stroke-width="2.4" class="pop ${c.d(2.6 + (i - best[0]) * Math.min(0.3, 2 / longest))}"`));
    }
    c.add(sq(X, 270, 14, t.squares[4], ` stroke="${t.text}" stroke-width="2.4"`));
    c.text(X + 26, 283, 'longest streak', { size: 17, fill: t.muted });
    figures.forEach(([n, label, note], i) => {
      const y = 112 + i * 68, delay = 0.4 + i * 0.5;
      c.text(1028, y + 12, fmt(n), { size: 36, weight: 700, anchor: 'end', fill: t.squares[t.name === 'dark' ? 4 : 3], delay });
      c.text(1044, y, label, { size: 18, delay });
      c.text(1044, y + 23, note, { size: 16, fill: t.muted, delay });
    });
    await c.save('streak');
  },

  async projects(t) {
    const head = new Card(1280, 84, t, 'Projects');
    head.title('projects', 'click a card to open the repo');
    const rh = rng('projects');
    range(22).forEach((i) => head.add(sq(856 + i * 18, 35, 14, t.squares[1 + Math.floor(rh() * 4)], ` class="pop ${head.d(0.1 + i * 0.07)}"`)));
    await head.save('projects');
    for (const [i, p] of config.projects.entries()) {
      const c = new Card(630, 270, t, `${p.name}: ${p.text} ${[p.language, ...p.tags].join(', ')}.`);
      c.text(34, 58, p.name, { size: 30, weight: 700 });
      const rand = rng(p.name);
      range(21).forEach((k) => {
        const x = k % 7, y = Math.floor(k / 7);
        c.add(sq(478 + x * 17, 31 + y * 17, 13.6, t.squares[0]));
        const l = Math.floor(rand() * 6) - 1;
        if (l > 0) c.add(sq(478 + x * 17, 31 + y * 17, 13.6, t.squares[l], ` class="pop ${c.d(0.1 + (x + y) * 0.12 + rand() * 0.2)}"`));
      });
      const lines = wrap(p.text, 46);
      if (lines.length > 3) console.warn(`${p.name}: description is too long for its card`);
      lines.slice(0, 4).forEach((l, k) => c.text(34, 116 + k * 31, l, { size: 20, fill: t.muted, delay: 0.3 + k * 0.25 }));
      c.add(sq(34, 220, 16, p.color));
      c.text(59, 234, p.language, { size: 18 });
      let x = 59 + p.language.length * 10.8 + 22;
      p.tags.forEach((tag, k) => {
        const w = tag.length * 10.2 + 24;
        c.add(`<g class="pop ${c.d(1 + k * 0.2)}"><rect x="${r1(x)}" y="213" width="${r1(w)}" height="31" rx="8" fill="${t.squares[0]}" stroke="${t.border}"/>`);
        c.text(x + w / 2, 234, tag, { size: 17, anchor: 'middle' });
        c.add('</g>');
        x += w + 10;
      });
      await c.save(`project-${i + 1}`);
    }
  },

  async links(t) {
    for (const [i, l] of config.links.entries()) {
      const c = new Card(294, 92, t, l.name), w = 38 + 14 + l.name.length * 14.4, x = (294 - w) / 2;
      c.add(`<g class="flip ${c.d(0.1 + i * 0.2)}">${icon(l.icon, x, 27, 38, { ...t, accent: t.squares[t.name === 'dark' ? 4 : 3] }, t.card)}</g>`);
      c.text(x + 52, 54, l.name, { size: 24, weight: 700 });
      await c.save(`link-${i + 1}`);
    }
  },

  async footer(t) {
    const c = new Card(1280, 176, t, 'git push origin main. Everything up-to-date.');
    c.text(36, 54, '$', { size: 24, weight: 700, fill: t.squares[3] });
    c.text(64, 54, 'git push origin main', { size: 24, weight: 700 });
    const n = 60, P = 1208 / n, rand = rng('footer');
    range(n).forEach((i) => {
      const x = 36 + i * P;
      c.add(sq(x, 78, 16.6, t.squares[0]), sq(x, 78, 16.6, t.squares[rand() < 0.25 ? 4 : rand() < 0.3 ? 2 : 3], ` class="pop ${c.d(0.3 + i * 0.045)}"`));
    });
    c.text(36, 140, 'Everything up-to-date', { size: 22, fill: t.muted, delay: 3.2 });
    await c.save('footer');
  },
};

function icon(name, x, y, size, t, on) {
  const si = icons[name];
  const place = `transform="translate(${r1(x)} ${r1(y)}) scale(${r1((size / 24) * 1000) / 1000})"`;
  if (si) {
    const hex = `#${si.hex}`;
    const grey = Math.max(...rgb(hex)) - Math.min(...rgb(hex)) < 20; // black logos take the text colour
    let fill = t.accent ?? (grey ? t.text : hex); // nudge faint brand colours towards the text colour
    for (let k = 1; !t.accent && contrast(fill, on) < 3 && k <= 10; k++) fill = mix(hex, t.text, k / 10);
    return `<path ${place} fill="${fill}" d="${si.path}"/>`;
  }
  const line = { // simple line icons for what simple-icons does not carry
    globe: '<circle cx="12" cy="12" r="10"/><path d="M2 12h20M12 2c6 6 6 14 0 20M12 2c-6 6-6 14 0 20"/>',
    mail: '<rect x="2" y="4" width="20" height="16" rx="3"/><path d="m3 7 9 7 9-7"/>',
    in: '<rect x="2" y="2" width="20" height="20" rx="4"/><path d="M7 10.5V17M7 7v.2M11.500 17v-6.500M11.500 13.500c0-4 5.500-4 5.500 0V17"/>',
  }[name] ?? '<rect x="4" y="4" width="16" height="16" rx="4"/>';
  return `<g ${place} fill="none" stroke="${t.accent ?? t.text}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${line}</g>`;
}
function wrap(s, width) {
  return s.split(' ').reduce((lines, w) => {
    const last = lines.at(-1);
    if ((last + ' ' + w).length <= width) lines[lines.length - 1] = last ? `${last} ${w}` : w; else lines.push(w);
    return lines;
  }, ['']);
}
function calendar() {
  if (data.calendar) return data.calendar;
  const rand = rng('sample'), from = Date.UTC(2025, 0, 5);
  const days = range(365).map((i) => [new Date(from + i * 864e5).toISOString().slice(0, 10), rand() < 0.45 ? Math.ceil(rand() * 9) : 0]);
  return { sample: true, total: days.reduce((a, d) => a + d[1], 0), days };
}

// ---------- write everything ----------
await rm(OUT, { recursive: true, force: true });
await mkdir(OUT, { recursive: true });
for (const name of ['light', 'dark']) for (const draw of Object.values(cards)) await draw({ name, ...config.themes[name] });

const labels = {};
for (const f of ['header', 'about', 'stack', 'stats', 'languages', 'streak', 'projects', 'footer', ...config.projects.map((_, i) => `project-${i + 1}`), ...config.links.map((_, i) => `link-${i + 1}`)]) {
  labels[f] = (await readFile(`${OUT}/${f}-dark.svg`, 'utf8')).match(/aria-label="([^"]*)"/)[1];
}
const pic = (f, width) => `<picture><source media="(prefers-color-scheme: dark)" srcset="${OUT}/${f}-dark.svg"><img src="${OUT}/${f}-light.svg" width="${width}" alt="${labels[f]}"></picture>`;
const link = (url, inner) => `<a href="${esc(url)}">${inner}</a>`;
const row = (...items) => `<p align="center">\n  ${items.join('\n  ')}\n</p>`;
const projects = config.projects.map((p, i) => link(p.url, pic(`project-${i + 1}`, '49%')));
const about = (await readFile('profile/about.md', 'utf8').catch(() => '')).trim();
await writeFile('README.md', [
  '<!-- Generated by profile/render.mjs. Edit profile/config.json or profile/about.md instead. -->',
  row(pic('header', '100%')),
  row(pic('about', '100%')),
  row(pic('stack', '100%')),
  row(pic('stats', '49%'), pic('languages', '49%')),
  row(pic('streak', '100%')),
  row(pic('projects', '100%')),
  ...range(Math.ceil(projects.length / 2)).map((i) => row(...projects.slice(i * 2, i * 2 + 2))),
  row(...config.links.map((l, i) => link(l.url, pic(`link-${i + 1}`, '23%')))),
  ...(about ? [`<details>\n<summary><b>${esc(config.fullName)} in plain text</b></summary>\n\n${about}\n\n</details>`] : []),
  row(pic('footer', '100%')),
].join('\n\n') + '\n');
console.log('Cards and README.md written.');
