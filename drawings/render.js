// Microphone drawings: compose a body (body/<body>.svg) and polar pattern(s) (pattern/<pattern>.svg) into one SVG (Scalable Vector Graphics).
// ES module, no dependencies, plain string handling so it runs the same in a browser and in Node.
//
//   `import { bodyOf, patternsOf, renderMicrophone, renderPatterns, drawRecord } from './render.js';`
//   `const svg = renderMicrophone(bodySvgText, patternSvgText, { reach: 70 });`
//
// The contract the drawings keep is in README.md: bodies are viewBox 0 0 100 200 with `data-capsule="x y"` and
// `data-axis="deg"` (degrees, 0 up, clockwise); patterns are viewBox -100 -100 200 200, centre = diaphragm, on-axis up,
// 0 decibels at radius 80. drawings.json maps a Research/microphones.json record to a body and its patterns.

// ---------------------------------------------------------------------------------------------------------------
// Record -> body / patterns (drawings.json). check.py holds the same evaluation in Python.

function field(record, key) {
  if (key.includes('.')) {
    let value = record;
    for (const part of key.split('.')) value = value && typeof value === 'object' ? value[part] : undefined;
    return value;
  }
  return (record.classification || {})[key];
}

function equals(value, want) {
  if (Array.isArray(want)) return want.some((wanted) => equals(value, wanted));
  if (Array.isArray(value)) return value.includes(want);
  if (want === null) return value === null || value === undefined;
  return value === want;
}

/** True when `rec` satisfies a drawings.json `when` object. */
export function matches(record, when = {}) {
  for (const [key, want] of Object.entries(when)) {
    if (key === 'not') {
      if (matches(record, want)) return false;
      continue;
    }
    if (key.endsWith('~')) {
      const value = field(record, key.slice(0, -1));
      const texts = Array.isArray(value) ? value : [value];
      const re = new RegExp(want, 'i');
      if (!texts.some((text) => text !== null && text !== undefined && re.test(String(text)))) return false;
      continue;
    }
    if (!equals(field(record, key), want)) return false;
  }
  return true;
}

/** The body name for a catalogue record (first matching rule of map.bodies). */
export function bodyOf(record, map) {
  for (const rule of map.bodies) if (matches(record, rule.when || {})) return rule.body;
  return null;
}

/** The pattern names for a catalogue record, in the order the record lists them. */
export function patternsOf(record, map, body = bodyOf(record, map)) {
  const patternRules = map.patterns;
  let out = [];
  const add = (name) => { if (!out.includes(name)) out.push(name); };
  for (const icon of field(record, 'pattern_icons') || []) {
    let names = patternRules.names[icon];
    if (!names) continue;
    if (!Array.isArray(names)) names = names[body] || names['*'] || [];
    names.forEach(add);
  }
  const rules = (patternRules.byBody || {})[body] || {};
  if (rules.replace) {
    const replaced = [];
    for (const name of out) { const replacement = rules.replace[name] || name; if (!replaced.includes(replacement)) replaced.push(replacement); }
    out = replaced;
  }
  for (const flag of patternRules.flags || []) {
    if (!matches(record, flag.when || {})) continue;
    if ((flag.ifNone || []).some((name) => out.includes(name))) continue;
    if (flag.ifFewer !== undefined && out.length >= flag.ifFewer) continue;
    add(flag.add);
  }
  if (!out.length) out = [...(rules.empty || patternRules.empty || [])];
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
  const attributes = {};
  for (const match of open[1].matchAll(/([\w:-]+)\s*=\s*("([^"]*)"|'([^']*)')/g)) attributes[match[1]] = match[3] ?? match[4];
  let inner = text.slice(open.index + open[0].length, end < 0 ? undefined : end);
  inner = inner.replace(/<title\b[^>]*>[\s\S]*?<\/title>/gi, '').replace(/<!--[\s\S]*?-->/g, '').trim();
  const viewBox = (attributes.viewBox || '0 0 100 100').trim().split(/[\s,]+/).map(Number);
  return { attributes: attributes, inner, viewBox: viewBox };
}

function escapeAttribute(text) {
  return String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// Presentation attributes of a root <svg>, carried onto the <g> that replaces it.
function carried(attributes) {
  return Object.entries(attributes)
    .filter(([name]) => !ROOT_SKIP.test(name))
    .map(([name, value]) => ` ${name}="${escapeAttribute(value)}"`)
    .join('');
}

// Prefix every id (and its url(#…) / href="#…" references) so several drawings can share one page.
function uniqueIds(inner, prefix) {
  const ids = [...inner.matchAll(/\bid\s*=\s*"([^"]+)"/g)].map((match) => match[1]);
  if (!ids.length) return inner;
  const set = new Set(ids);
  return inner
    .replace(/\bid\s*=\s*"([^"]+)"/g, (match, id) => `id="${prefix}${id}"`)
    .replace(/url\(\s*#([^)\s]+)\s*\)/g, (match, id) => (set.has(id) ? `url(#${prefix}${id})` : match))
    .replace(/((?:xlink:)?href\s*=\s*")#([^"]+)"/g, (match, hrefStart, id) => (set.has(id) ? `${hrefStart}#${prefix}${id}"` : match));
}

const numberOr = (value, fallback) => (value === undefined || value === null || value === '' || isNaN(+value) ? fallback : +value);
const formatNumber = (number) => +number.toFixed(2);

/**
 * Several patterns on one body: patterns[0] solid, the rest light behind it (a switchable microphone).
 * options: `reach` (body units for 0 decibels, default 70), pad (margin, default 4), idPrefix, title, width, height,
 *       light (opacity of extra patterns, default 0.35), `refs` (keep the extras' reference circle, default false),
 *       className (extra class on the root).
 */
export function renderPatterns(bodySvg, patternSvgs = [], options = {}) {
  const body = parseSvg(bodySvg);
  const prefix = options.idPrefix ?? `mic${++counter}-`;
  const reach = numberOr(options.reach, 70);
  const pad = numberOr(options.pad, 4);
  const light = numberOr(options.light, 0.35);
  const [capsuleHorizontal, capsuleVertical] = (body.attributes['data-capsule'] || `${body.viewBox[0] + body.viewBox[2] / 2} ${body.viewBox[1] + body.viewBox[3] / 4}`)
    .trim().split(/[\s,]+/).map(Number);
  const axis = numberOr(body.attributes['data-axis'], 0);

  let [left, top, right, bottom] = [body.viewBox[0], body.viewBox[1], body.viewBox[0] + body.viewBox[2], body.viewBox[1] + body.viewBox[3]];
  const radians = (axis * Math.PI) / 180, cosine = Math.cos(radians), sine = Math.sin(radians);
  const layers = [];
  const names = [];
  patternSvgs.filter(Boolean).forEach((text, patternIndex) => {
    const patternDrawing = parseSvg(text);
    const scale = reach / 80;
    // the pattern's own viewBox, turned and scaled, must fit
    const [patternLeft, patternTop, patternWidth, patternHeight] = patternDrawing.viewBox;
    for (const [cornerHorizontal, cornerVertical] of [[patternLeft, patternTop], [patternLeft + patternWidth, patternTop], [patternLeft, patternTop + patternHeight], [patternLeft + patternWidth, patternTop + patternHeight]]) {
      const turnedHorizontal = capsuleHorizontal + scale * (cornerHorizontal * cosine - cornerVertical * sine), turnedVertical = capsuleVertical + scale * (cornerHorizontal * sine + cornerVertical * cosine);
      left = Math.min(left, turnedHorizontal); right = Math.max(right, turnedHorizontal); top = Math.min(top, turnedVertical); bottom = Math.max(bottom, turnedVertical);
    }
    let inner = uniqueIds(patternDrawing.inner, `${prefix}p${patternIndex}-`);
    if (patternIndex > 0 && !options.refs) inner = inner.replace(/<(\w+)\b[^>]*\bclass="(?:ref|axis)"[^>]*?(\/>|>[\s\S]*?<\/\1>)/g, '');
    const name = patternDrawing.attributes['data-pattern'] || `pattern${patternIndex}`;
    names.push(name);
    const fade = patternIndex > 0 ? ` opacity="${light}"` : '';
    layers.push(
      `<g class="mic-pattern${patternIndex ? ' mic-pattern-alt' : ''}" data-pattern="${escapeAttribute(name)}"${fade}` +
      ` transform="translate(${formatNumber(capsuleHorizontal)} ${formatNumber(capsuleVertical)}) rotate(${formatNumber(axis)}) scale(${formatNumber(scale)})"${carried(patternDrawing.attributes)}>` +
      `${inner}</g>`,
    );
  });
  layers.reverse(); // first pattern drawn last of the patterns, i.e. on top of the light ones

  left -= pad; top -= pad; right += pad; bottom += pad;
  const bodyName = body.attributes['data-body'] || 'body';
  const title = options.title ?? `${bodyName}${names.length ? ', ' + names.join(' / ') : ''}`;
  const size = (options.width ? ` width="${escapeAttribute(options.width)}"` : '') + (options.height ? ` height="${escapeAttribute(options.height)}"` : '');
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${formatNumber(left)} ${formatNumber(top)} ${formatNumber(right - left)} ${formatNumber(bottom - top)}"${size}` +
    ` class="mic${options.className ? ' ' + escapeAttribute(options.className) : ''}" role="img" data-body="${escapeAttribute(bodyName)}"` +
    ` data-patterns="${escapeAttribute(names.join(' '))}">` +
    `<title>${escapeAttribute(title)}</title>` +
    layers.join('') +
    `<g class="mic-body"${carried(body.attributes)}>${uniqueIds(body.inner, `${prefix}b-`)}</g>` +
    `</svg>`
  );
}

/** One pattern behind one body. patternSvg may be empty/null for the body alone. */
export function renderMicrophone(bodySvg, patternSvg, options = {}) {
  return renderPatterns(bodySvg, patternSvg ? [patternSvg] : [], options);
}

/**
 * Convenience: draw a catalogue record. `load(path)` returns (a promise of) the SVG text for
 * 'body/<name>.svg' or 'pattern/<name>.svg' relative to this folder; results are cached per loader.
 */
const caches = new WeakMap();
export async function drawRecord(record, map, load, options = {}) {
  if (!caches.has(load)) caches.set(load, new Map());
  const cache = caches.get(load);
  const get = (path) => { if (!cache.has(path)) cache.set(path, Promise.resolve(load(path))); return cache.get(path); };
  const body = bodyOf(record, map);
  const patterns = patternsOf(record, map, body);
  const [bodyText, ...patternTexts] = await Promise.all([get(`body/${body}.svg`), ...patterns.map((name) => get(`pattern/${name}.svg`))]);
  const identity = record.identity || {};
  return {
    body, patterns,
    svg: renderPatterns(bodyText, patternTexts, { title: `${identity.full_name || identity.model || ''} (${body}, ${patterns.join(' / ')})`, ...options }),
  };
}
