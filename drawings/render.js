// Microphone drawings: compose a body (body/<body>.svg) and polar pattern(s) (pattern/<pattern>.svg) into one SVG.
// ES module, no dependencies, plain string handling so it runs the same in a browser and in Node.
//
//   import { bodyOf, patternsOf, renderMic, renderPatterns, drawRecord } from './render.js';
//   const svg = renderMic(bodySvgText, patternSvgText, { reach: 70 });
//
// The contract the drawings keep is in README.md: bodies are viewBox 0 0 100 200 with data-capsule="x y" and
// data-axis="deg" (0 up, clockwise); patterns are viewBox -100 -100 200 200, centre = diaphragm, on-axis up,
// 0 dB at radius 80. drawings.json maps a Research/microphones.json record to a body and its patterns.

// ---------------------------------------------------------------------------------------------------------------
// Record -> body / patterns (drawings.json). check.py holds the same evaluation in Python.

function field(rec, key) {
  if (key.includes('.')) {
    let v = rec;
    for (const part of key.split('.')) v = v && typeof v === 'object' ? v[part] : undefined;
    return v;
  }
  return (rec.classification || {})[key];
}

function eq(value, want) {
  if (Array.isArray(want)) return want.some((w) => eq(value, w));
  if (Array.isArray(value)) return value.includes(want);
  if (want === null) return value === null || value === undefined;
  return value === want;
}

/** True when `rec` satisfies a drawings.json `when` object. */
export function matches(rec, when = {}) {
  for (const [key, want] of Object.entries(when)) {
    if (key === 'not') {
      if (matches(rec, want)) return false;
      continue;
    }
    if (key.endsWith('~')) {
      const value = field(rec, key.slice(0, -1));
      const texts = Array.isArray(value) ? value : [value];
      const re = new RegExp(want, 'i');
      if (!texts.some((t) => t !== null && t !== undefined && re.test(String(t)))) return false;
      continue;
    }
    if (!eq(field(rec, key), want)) return false;
  }
  return true;
}

/** The body name for a catalogue record (first matching rule of map.bodies). */
export function bodyOf(rec, map) {
  for (const rule of map.bodies) if (matches(rec, rule.when || {})) return rule.body;
  return null;
}

/** The pattern names for a catalogue record, in the order the record lists them. */
export function patternsOf(rec, map, body = bodyOf(rec, map)) {
  const p = map.patterns;
  let out = [];
  const add = (n) => { if (!out.includes(n)) out.push(n); };
  for (const icon of field(rec, 'pattern_icons') || []) {
    let names = p.names[icon];
    if (!names) continue;
    if (!Array.isArray(names)) names = names[body] || names['*'] || [];
    names.forEach(add);
  }
  const rules = (p.byBody || {})[body] || {};
  if (rules.replace) {
    const replaced = [];
    for (const n of out) { const r = rules.replace[n] || n; if (!replaced.includes(r)) replaced.push(r); }
    out = replaced;
  }
  for (const flag of p.flags || []) {
    if (!matches(rec, flag.when || {})) continue;
    if ((flag.ifNone || []).some((n) => out.includes(n))) continue;
    if (flag.ifFewer !== undefined && out.length >= flag.ifFewer) continue;
    add(flag.add);
  }
  if (!out.length) out = [...(rules.empty || p.empty || [])];
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// SVG composition

const ROOT_SKIP = /^(xmlns(:\w+)?|viewBox|width|height|class|style|id|data-[\w-]+|version|x|y)$/;
let counter = 0;

function parseSvg(text) {
  const open = /<svg\b([^>]*)>/i.exec(text);
  if (!open) throw new Error('not an SVG');
  const end = text.lastIndexOf('</svg>');
  const attrs = {};
  for (const m of open[1].matchAll(/([\w:-]+)\s*=\s*("([^"]*)"|'([^']*)')/g)) attrs[m[1]] = m[3] ?? m[4];
  let inner = text.slice(open.index + open[0].length, end < 0 ? undefined : end);
  inner = inner.replace(/<title\b[^>]*>[\s\S]*?<\/title>/gi, '').replace(/<!--[\s\S]*?-->/g, '').trim();
  const vb = (attrs.viewBox || '0 0 100 100').trim().split(/[\s,]+/).map(Number);
  return { attrs, inner, vb };
}

function esc(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// Presentation attributes of a root <svg>, carried onto the <g> that replaces it.
function carried(attrs) {
  return Object.entries(attrs)
    .filter(([k]) => !ROOT_SKIP.test(k))
    .map(([k, v]) => ` ${k}="${esc(v)}"`)
    .join('');
}

// Prefix every id (and its url(#…) / href="#…" references) so several drawings can share one page.
function uniqueIds(inner, prefix) {
  const ids = [...inner.matchAll(/\bid\s*=\s*"([^"]+)"/g)].map((m) => m[1]);
  if (!ids.length) return inner;
  const set = new Set(ids);
  return inner
    .replace(/\bid\s*=\s*"([^"]+)"/g, (m, id) => `id="${prefix}${id}"`)
    .replace(/url\(\s*#([^)\s]+)\s*\)/g, (m, id) => (set.has(id) ? `url(#${prefix}${id})` : m))
    .replace(/((?:xlink:)?href\s*=\s*")#([^"]+)"/g, (m, a, id) => (set.has(id) ? `${a}#${prefix}${id}"` : m));
}

const num = (v, d) => (v === undefined || v === null || v === '' || isNaN(+v) ? d : +v);
const fmt = (n) => +n.toFixed(2);

/**
 * Several patterns on one body: patterns[0] solid, the rest light behind it (a switchable mic).
 * opts: reach (body units for 0 dB, default 70), pad (margin, default 4), idPrefix, title, width, height,
 *       light (opacity of extra patterns, default 0.35), refs (keep the extras' reference circle, default false),
 *       className (extra class on the root).
 */
export function renderPatterns(bodySvg, patternSvgs = [], opts = {}) {
  const body = parseSvg(bodySvg);
  const prefix = opts.idPrefix ?? `mic${++counter}-`;
  const reach = num(opts.reach, 70);
  const pad = num(opts.pad, 4);
  const light = num(opts.light, 0.35);
  const [cx, cy] = (body.attrs['data-capsule'] || `${body.vb[0] + body.vb[2] / 2} ${body.vb[1] + body.vb[3] / 4}`)
    .trim().split(/[\s,]+/).map(Number);
  const axis = num(body.attrs['data-axis'], 0);

  let [x0, y0, x1, y1] = [body.vb[0], body.vb[1], body.vb[0] + body.vb[2], body.vb[1] + body.vb[3]];
  const rad = (axis * Math.PI) / 180, cos = Math.cos(rad), sin = Math.sin(rad);
  const layers = [];
  const names = [];
  patternSvgs.filter(Boolean).forEach((text, i) => {
    const pat = parseSvg(text);
    const s = reach / 80;
    // the pattern's own viewBox, turned and scaled, must fit
    const [px, py, pw, ph] = pat.vb;
    for (const [u, v] of [[px, py], [px + pw, py], [px, py + ph], [px + pw, py + ph]]) {
      const X = cx + s * (u * cos - v * sin), Y = cy + s * (u * sin + v * cos);
      x0 = Math.min(x0, X); x1 = Math.max(x1, X); y0 = Math.min(y0, Y); y1 = Math.max(y1, Y);
    }
    let inner = uniqueIds(pat.inner, `${prefix}p${i}-`);
    if (i > 0 && !opts.refs) inner = inner.replace(/<(\w+)\b[^>]*\bclass="(?:ref|axis)"[^>]*?(\/>|>[\s\S]*?<\/\1>)/g, '');
    const name = pat.attrs['data-pattern'] || `pattern${i}`;
    names.push(name);
    const fade = i > 0 ? ` opacity="${light}"` : '';
    layers.push(
      `<g class="mic-pattern${i ? ' mic-pattern-alt' : ''}" data-pattern="${esc(name)}"${fade}` +
      ` transform="translate(${fmt(cx)} ${fmt(cy)}) rotate(${fmt(axis)}) scale(${fmt(s)})"${carried(pat.attrs)}>` +
      `${inner}</g>`,
    );
  });
  layers.reverse(); // first pattern drawn last of the patterns, i.e. on top of the light ones

  x0 -= pad; y0 -= pad; x1 += pad; y1 += pad;
  const bodyName = body.attrs['data-body'] || 'body';
  const title = opts.title ?? `${bodyName}${names.length ? ', ' + names.join(' / ') : ''}`;
  const size = (opts.width ? ` width="${esc(opts.width)}"` : '') + (opts.height ? ` height="${esc(opts.height)}"` : '');
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${fmt(x0)} ${fmt(y0)} ${fmt(x1 - x0)} ${fmt(y1 - y0)}"${size}` +
    ` class="mic${opts.className ? ' ' + esc(opts.className) : ''}" role="img" data-body="${esc(bodyName)}"` +
    ` data-patterns="${esc(names.join(' '))}">` +
    `<title>${esc(title)}</title>` +
    layers.join('') +
    `<g class="mic-body"${carried(body.attrs)}>${uniqueIds(body.inner, `${prefix}b-`)}</g>` +
    `</svg>`
  );
}

/** One pattern behind one body. patternSvg may be empty/null for the body alone. */
export function renderMic(bodySvg, patternSvg, opts = {}) {
  return renderPatterns(bodySvg, patternSvg ? [patternSvg] : [], opts);
}

/**
 * Convenience: draw a catalogue record. `load(path)` returns (a promise of) the SVG text for
 * 'body/<name>.svg' or 'pattern/<name>.svg' relative to this folder; results are cached per loader.
 */
const caches = new WeakMap();
export async function drawRecord(rec, map, load, opts = {}) {
  if (!caches.has(load)) caches.set(load, new Map());
  const cache = caches.get(load);
  const get = (p) => { if (!cache.has(p)) cache.set(p, Promise.resolve(load(p))); return cache.get(p); };
  const body = bodyOf(rec, map);
  const patterns = patternsOf(rec, map, body);
  const [b, ...ps] = await Promise.all([get(`body/${body}.svg`), ...patterns.map((n) => get(`pattern/${n}.svg`))]);
  const id = rec.identity || {};
  return {
    body, patterns,
    svg: renderPatterns(b, ps, { title: `${id.full_name || id.model || ''} (${body}, ${patterns.join(' / ')})`, ...opts }),
  };
}
