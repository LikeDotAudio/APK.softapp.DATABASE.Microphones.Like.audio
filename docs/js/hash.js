/* The URL (Uniform Resource Locator) is the app's address book: #/<brand>/<model>, plus #/tags, #/stats
 * and #/tag/<name>. Everything that needs to name a place uses these. */

import { state } from "./state.js";

export function hashFor(brand, model) {
  return brand
    ? "#/" + encodeURIComponent(brand) + (model ? "/" + encodeURIComponent(model) : "")
    : "#/";
}

export function go(brand, model) {
  location.hash = hashFor(brand, model);
}

export const hashParts = () =>
  location.hash.replace(/^#\/?/, "").split("/").filter(Boolean).map(decodeURIComponent);

/* A recordinghacks permalink, but only if we hold that microphone — otherwise
   the detail pane would route to something it cannot load. */
export function parsePermalink(url) {
  if (!url) return null;
  const match = /\/microphones\/([^\/?#]+)\/([^\/?#]+)\/?$/.exec(url);
  if (!match) return null;
  const brand = decodeURIComponent(match[1]);
  const model = decodeURIComponent(match[2]);
  const brandRecord = state.byBrand.get(brand);
  return brandRecord && brandRecord.models.some((row) => row.slug === model) ? { brand, model } : null;
}
