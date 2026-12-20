/* Which microphones survive the current facets, and in what order.
 *
 * Both panes filter through here: the brand tree so its counts agree with the
 * list, and the model list itself. */

import { currentConfiguration } from "./config.js";
import { patternPass } from "./patterns.js";
import { state } from "./state.js";

export const microphoneKey = (row, brand) => brand.slug + "/" + row.slug;

/* Every transducer type a row answers to. A microphone has one; a kit is a box,
   so it answers to each type inside it as well as to its own "mixed" — a drum
   pack of dynamics and condensers belongs under both chips. docs/build_data.py
   totals the chip counts the same way, so a count always matches its list. */
export const typesOf = (row) => row.types || [row.type || "unknown"];

export const typePass = (row, key) => key === "all" || typesOf(row).includes(key);

export const textPass = (row) => {
  const query = state.query;
  return !query ||
    (row.model || "").toLowerCase().includes(query) ||
    (row.subtitle || "").toLowerCase().includes(query);
};

export function tagPass(row, brand) {
  if (!state.tag) return true;
  const members = state.tagMembers.get(state.tag);
  return !!members && members.has(microphoneKey(row, brand));
}

export function pricePass(row) {
  if (state.price === "any") return true;
  const band = (currentConfiguration().priceBands || []).find((band) => band.key === state.price);
  if (!band) return true;
  if (band.none) return row.msrp == null;
  if (row.msrp == null) return false;
  return row.msrp >= band.min && (band.max == null || row.msrp < band.max);
}

/* How much of the X230 profile the catalogue can fill in for this record —
   computed at build time by docs/x230_read.py and carried on the index row. */
export function x230Pass(row) {
  if (state.x230 === "any") return true;
  const band = (currentConfiguration().x230Bands || []).find((band) => band.key === state.x230);
  if (!band) return true;
  if (band.none) return row.x230 == null;
  if (row.x230 == null) return false;
  return row.x230 >= band.min && (band.max == null || row.x230 < band.max);
}

/* Everything the facet controls ask of a model, AND-ed together. */
export function facetPass(row, brand) {
  if (!typePass(row, state.type)) return false;
  if (state.form !== "all" && row.form !== state.form) return false;
  if (state.currentOnly && row.avail !== "current") return false;
  for (const trait of state.traits) if (!row[trait]) return false;
  return pricePass(row) && x230Pass(row) && tagPass(row, brand);
}

export function filtersActive() {
  return state.type !== "all" || state.form !== "all" || state.price !== "any" ||
    state.x230 !== "any" ||
    state.traits.size > 0 || state.currentOnly || state.patterns.size > 0 || !!state.tag;
}

export function clearFilters() {
  state.type = "all";
  state.form = "all";
  state.price = "any";
  state.x230 = "any";
  state.traits.clear();
  state.currentOnly = false;
  state.patterns.clear();
  state.tag = null;
}

export function filterSummary() {
  const configuration = currentConfiguration();
  if (!configuration) return "Brands";
  const parts = [];

  if (state.query) {
    parts.push("“" + state.query + "”");
  }

  if (state.type && state.type !== "all") {
    const typeChip = (configuration.types || []).find((entry) => entry.key === state.type);
    if (typeChip) parts.push(typeChip.label);
  }

  if (state.patterns && state.patterns.size) {
    for (const key of state.patterns) {
      const pattern = (configuration.patterns || []).find((entry) => entry.key === key);
      if (pattern) parts.push(pattern.label);
    }
  }

  if (state.traits && state.traits.size) {
    for (const key of state.traits) {
      const trait = (configuration.traits || []).find((entry) => entry.key === key);
      if (trait) parts.push(trait.label);
    }
  }

  if (state.currentOnly) {
    parts.push("Current");
  }

  if (state.form && state.form !== "all") {
    const form = (configuration.forms || []).find((entry) => entry.key === state.form);
    if (form) parts.push(form.label);
    else parts.push(state.form);
  }

  if (state.price && state.price !== "any") {
    const priceBand = (configuration.priceBands || []).find((entry) => entry.key === state.price);
    if (priceBand) parts.push(priceBand.label);
  }

  if (state.x230 && state.x230 !== "any") {
    const x230Band = (configuration.x230Bands || []).find((entry) => entry.key === state.x230);
    if (x230Band) parts.push(x230Band.label);
  }

  if (state.tag) {
    parts.push("tag: " + state.tag);
  }

  return parts.length ? parts.join(" · ") : "Brands";
}

/* Which models of a brand survive the search box, the pattern buttons and the
   facet controls — null means the brand itself drops out of the tree. */
export function brandView(brand) {
  const query = state.query;
  const brandHit = !query ||
    brand.name.toLowerCase().includes(query) || brand.slug.toLowerCase().includes(query);
  const models = brand.models.filter((row) =>
    patternPass(row) && facetPass(row, brand) && (brandHit || textPass(row)));
  return models.length ? { brandHit, models } : null;
}

/* Rows that survive search + patterns + facets, sorted. `brand` null sweeps the
   whole catalogue. Rows are {row, brand} so the all-brands list can label its cards. */
export function visibleModels(brand) {
  const query = state.query;
  const groups = brand ? [brand] : state.index.brands;
  const rows = [];
  for (const brandRecord of groups) {
    const brandHit = !query ||
      brandRecord.name.toLowerCase().includes(query) || brandRecord.slug.toLowerCase().includes(query);
    for (const row of brandRecord.models) {
      if (!patternPass(row) || !facetPass(row, brandRecord)) continue;
      if (!brandHit && !textPass(row)) continue;
      rows.push({ row, brand: brandRecord });
    }
  }
  const byName = (first, second) =>
    (first.row.model || "").localeCompare(second.row.model || "", undefined, { numeric: true });
  const byBrandName = (first, second) => first.brand.name.localeCompare(second.brand.name) || byName(first, second);
  const sorters = {
    name: brand ? byName : byBrandName,
    price: (first, second) => (first.row.msrp ?? Infinity) - (second.row.msrp ?? Infinity) || byName(first, second),
    "price-desc": (first, second) => (second.row.msrp ?? -1) - (first.row.msrp ?? -1) || byName(first, second),
    year: (first, second) => (second.row.year ?? -1) - (first.row.year ?? -1) || byName(first, second),
    x230: (first, second) => (first.row.x230 ?? Infinity) - (second.row.x230 ?? Infinity) || byName(first, second),
    "x230-desc": (first, second) => (second.row.x230 ?? -1) - (first.row.x230 ?? -1) || byName(first, second),
  };
  return rows.sort(sorters[state.sort] || byName);
}
