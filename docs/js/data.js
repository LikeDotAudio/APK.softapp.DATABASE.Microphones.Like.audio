/* Every fetch the browser makes, and the caches behind them.
 *
 * index.json boots the whole UI (User Interface); brand files and the tag vocabulary are pulled
 * only when something on screen needs them.
 *
 * All of them are fetched `no-cache`, which does not mean "do not cache" — it
 * means "revalidate before reuse". The host sends these files with a
 * Last-Modified and nothing else: no Cache-Control, no ETag. A browser handed
 * that guesses a freshness lifetime of its own, and the guess differs per file,
 * so index.json can sit in the cache for hours after config.json has been
 * refetched. Every one of these files is rebuilt in the same pass and has to
 * agree with the others and with the code reading it — a rebuilt config.json paired
 * with yesterday's index is a filter chip that returns nothing. Revalidating
 * costs one conditional request and a 304 when nothing changed; the service
 * worker still answers from its own cache when the network is gone. */

import { state } from "./state.js";
import { httpError } from "./softapp.js";

/* The data files are generated together and must arrive together. */
const FRESH = { cache: "no-cache" };

export async function loadIndex() {
  const response = await fetch("data/index.json", FRESH);
  if (!response.ok) throw httpError(response, "data/index.json");
  state.index = await response.json();
  state.byBrand.clear();
  state.index.brands.forEach((brand) => state.byBrand.set(brand.slug, brand));
  return state.index;
}

export async function loadBrand(slug) {
  if (state.brandData.has(slug)) return state.brandData.get(slug);
  const file = state.byBrand.get(slug).file;
  const response = await fetch("data/brands/" + encodeURIComponent(file) + ".json", FRESH);
  if (!response.ok) throw httpError(response, "data/brands/" + file + ".json");
  const data = await response.json();
  state.brandData.set(slug, data);
  return data;
}

/* tags.json is about 190 kilobytes of membership lists that only the tag view and an active
   tag filter need, so it loads on first use rather than at boot. */
let tagsPromise = null;

export function ensureTags() {
  if (!tagsPromise) {
    tagsPromise = fetch("data/tags.json", FRESH)
      .then((response) => { if (!response.ok) throw httpError(response, "data/tags.json"); return response.json(); })
      .then((data) => {
        state.tagList = data.tags;
        state.tagMembers = new Map(data.tags.map((tag) => [tag.name, new Set(tag.mics)]));
        return data;
      })
      .catch((error) => { tagsPromise = null; throw error; });
  }
  return tagsPromise;
}

/* rf.json holds every wireless system in full. The Wireless tab wants them all
   at once, so it fetches this rather than reaching into 16 brand files. */
let rfPromise = null;

export function ensureRf() {
  if (!rfPromise) {
    rfPromise = fetch("data/rf.json", FRESH)
      .then((response) => { if (!response.ok) throw httpError(response, "data/rf.json"); return response.json(); })
      .then((data) => {
        state.rf = data.systems;
        return data;
      })
      .catch((error) => { rfPromise = null; throw error; });
  }
  return rfPromise;
}

/* Every model row in the corpus, flattened and tagged with its brand. Built
   once — the index never changes after boot. */
let flatModels = null;

export function allModels() {
  if (flatModels) return flatModels;
  flatModels = [];
  for (const brand of state.index.brands) {
    for (const model of brand.models) {
      flatModels.push(Object.assign({ brand: brand.name, brandSlug: brand.slug }, model));
    }
  }
  return flatModels;
}
