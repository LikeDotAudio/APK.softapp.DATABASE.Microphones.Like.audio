/* The polar-pattern button bar. The buttons themselves — labels, which corpus
 * pattern names each one claims, which curves to draw — come from config.json. */

import { $, element } from "./dom.js";
import { currentConfiguration, usable } from "./config.js";
import { iconSvg } from "./polar.js";
import { state } from "./state.js";

export const patterns = () => usable(currentConfiguration().patterns);

export const patternByKey = (key) => patterns().find((pattern) => pattern.key === key);

export function renderPatternBar() {
  const bar = $("patbarButtons") || $("patbar");
  if (!bar) return;
  bar.innerHTML = "";
  for (const pattern of patterns()) {
    const button = element("button", "pat");
    button.type = "button";
    button.dataset.key = pattern.key;
    button.title = pattern.label + " · " + pattern.count.toLocaleString() + " " + (pattern.noun || "mics");
    button.setAttribute("aria-label", pattern.label);
    button.setAttribute("aria-pressed", "false");
    button.innerHTML = iconSvg(pattern.icon, pattern.glyph);
    bar.appendChild(button);
  }
}

/* A row passes if it answers ANY of the selected buttons. The bar mixes two
   kinds of question — "which polar patterns does it offer" and "is it a
   wireless system" — and OR-ing them is what lets cardioid + wireless mean
   "either", which is the only reading that returns anything at all. */
export function patternPass(row) {
  if (!state.patterns.size) return true;
  for (const key of state.patterns) {
    const pattern = patternByKey(key);
    if (!pattern) continue;
    if (pattern.kind) { if ((row.kind || "mic") === pattern.kind) return true; continue; }
    if (pattern.multi && row.multi) return true;
    if (pattern.tube && row.tube) return true;
    if ((row.patterns || []).some((name) => pattern.match.includes(name))) return true;
  }
  return false;
}
