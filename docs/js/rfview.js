/* The Wireless tab: every RF (Radio Frequency) system in the catalogue, filtered by band and by
 * where it sits in the spectrum.
 *
 * These records have their own schema — no capsule, no polar pattern, but a
 * tuning range, a preset count and coordination settings — so they get their
 * own view rather than being flattened into the microphone table. They still
 * appear in Browse alongside each vendor's microphones; this is the RF-shaped
 * way in. */

import { $, element } from "./dom.js";
import { currentConfiguration, usable } from "./config.js";
import { ensureRf } from "./data.js";
import { go } from "./hash.js";
import { problemInto } from "./softapp.js";
import { state } from "./state.js";

const formatMegahertz = (value) => (value == null ? "—" : value.toLocaleString(undefined, { maximumFractionDigits: 3 }));

/* A system counts as being in a segment if any part of its coverage overlaps
   it, so a wideband tuner shows up under every segment it can reach. */
function inSegment(record, segment) {
  const coverage = record.rf.coverage;
  if (!segment || segment.key === "all") return true;
  if (coverage.start_mhz == null || coverage.end_mhz == null) return false;
  return coverage.end_mhz >= segment.min && (segment.max == null || coverage.start_mhz < segment.max);
}

export function rfRows() {
  const query = state.rfQuery;
  const segment = (currentConfiguration().rfSpectrum || []).find((segmentEntry) => segmentEntry.key === state.rfSpectrum);
  const rows = (state.rf || []).filter((record) => {
    if (state.rfBand !== "all" && !record.classification.bands.includes(state.rfBand)) return false;
    if (!inSegment(record, segment)) return false;
    if (query) {
      const haystack = (record.identity.full_name + " " +
        record.rf.ranges.map((rangeEntry) => rangeEntry.name).join(" ")).toLowerCase();
      if (!haystack.includes(query)) return false;
    }
    return true;
  });

  const byModel = (first, second) =>
    first.identity.model.localeCompare(second.identity.model, undefined, { numeric: true });
  const sorters = {
    brand: (first, second) => first.identity.manufacturer.localeCompare(second.identity.manufacturer) || byModel(first, second),
    model: byModel,
    low: (first, second) => (first.rf.coverage.start_mhz ?? Infinity) - (second.rf.coverage.start_mhz ?? Infinity),
    span: (first, second) => (second.rf.coverage.span_mhz ?? -1) - (first.rf.coverage.span_mhz ?? -1),
    ranges: (first, second) => second.rf.range_count - first.rf.range_count || byModel(first, second),
  };
  return rows.sort(sorters[state.rfSort] || sorters.brand);
}

/* A coverage bar placing the system on the spectrum the whole dataset spans. */
function coverageBar(record, lowest, highest) {
  const track = element("div", "rftrack");
  const span = highest - lowest || 1;
  for (const rangeEntry of record.rf.ranges) {
    if (rangeEntry.start_mhz == null || rangeEntry.end_mhz == null) continue;
    const segment = element("b");
    segment.style.left = (((rangeEntry.start_mhz - lowest) / span) * 100).toFixed(2) + "%";
    segment.style.width = Math.max(0.4, ((rangeEntry.end_mhz - rangeEntry.start_mhz) / span) * 100).toFixed(2) + "%";
    segment.title = rangeEntry.name + " · " + formatMegahertz(rangeEntry.start_mhz) + "–" + formatMegahertz(rangeEntry.end_mhz) + " MHz";
    track.appendChild(segment);
  }
  return track;
}

export function renderRfView() {
  const host = $("rfGrid");

  if (!state.rf) {
    $("rfStat").textContent = "";
    host.innerHTML = "";
    host.appendChild(element("div", "empty", "Loading wireless systems…"));
    ensureRf().then(renderRfView).catch((error) => {
      host.innerHTML = "";
      const slot = element("div", "empty");
      host.appendChild(slot);
      if (!problemInto(slot, error, { subject: "data/rf.json", onRetry: renderRfView })) slot.textContent = "Could not load data/rf.json — " + error.message;
    });
    return;
  }

  const rows = rfRows();
  const all = state.rf;
  const totalRanges = rows.reduce((total, record) => total + record.rf.range_count, 0);
  $("rfStat").textContent = rows.length === all.length
    ? all.length + " systems · " + totalRanges + " tuning ranges"
    : rows.length + " of " + all.length + " systems · " + totalRanges + " ranges";

  host.innerHTML = "";
  if (!rows.length) {
    host.appendChild(element("div", "empty", "No wireless system matches those filters"));
    return;
  }

  /* Every bar is drawn against the same axis so two systems can be compared by
     eye; the axis is the whole dataset, not the filtered subset. */
  const starts = all.map((record) => record.rf.coverage.start_mhz).filter((start) => start != null);
  const ends = all.map((record) => record.rf.coverage.end_mhz).filter((end) => end != null);
  const lowest = Math.min(...starts), highest = Math.max(...ends);
  $("rfAxis").innerHTML = "";
  for (const tick of [lowest, lowest + (highest - lowest) / 4, lowest + (highest - lowest) / 2, lowest + (3 * (highest - lowest)) / 4, highest]) {
    $("rfAxis").appendChild(element("span", null, Math.round(tick) + " MHz"));
  }

  const fragment = document.createDocumentFragment();
  for (const record of rows) {
    const card = element("div", "rfcard");
    card.dataset.brand = record.source.brand_slug;
    card.dataset.slug = record.source.model_slug;

    const head = element("div", "rfhead");
    head.append(
      element("span", "rfbrand", record.identity.manufacturer),
      element("span", "rfmodel", record.identity.model));
    for (const band of record.classification.bands) head.appendChild(element("span", "tag", band));
    head.appendChild(element("span", "tag", record.rf.range_count + " range" +
      (record.rf.range_count === 1 ? "" : "s")));
    if (record.rf.presets.max != null) {
      head.appendChild(element("span", "tag", record.rf.presets.max.toLocaleString() + " presets"));
    }

    const coverageText = element("div", "rfcov", formatMegahertz(record.rf.coverage.start_mhz) + " – " +
      formatMegahertz(record.rf.coverage.end_mhz) + " MHz  ·  " +
      formatMegahertz(record.rf.coverage.tunable_mhz) + " MHz tunable");

    card.append(head, coverageBar(record, lowest, highest), coverageText);
    card.addEventListener("click", () => go(record.source.brand_slug, record.source.model_slug));
    fragment.appendChild(card);
  }
  host.appendChild(fragment);
}

export function renderRfControls() {
  const configuration = currentConfiguration();
  const bar = $("rfFilters");
  if (bar.dataset.built) return;
  bar.dataset.built = "1";

  const makeSelect = (id, options, onPick) => {
    const select = element("select");
    select.id = id;
    for (const option of usable(options)) {
      const optionElement = element("option", null, option.count != null && option.key !== "all"
        ? option.label + " (" + option.count + ")" : option.label);
      optionElement.value = option.key;
      select.appendChild(optionElement);
    }
    select.addEventListener("change", () => { onPick(select.value); renderRfView(); });
    bar.appendChild(select);
    return select;
  };

  const searchInput = element("input");
  searchInput.type = "search";
  searchInput.id = "rfSearch";
  searchInput.placeholder = "Filter by make, model or range…";
  searchInput.autocomplete = "off";
  let timer;
  searchInput.addEventListener("input", () => {
    clearTimeout(timer);
    const query = searchInput.value.trim().toLowerCase();
    timer = setTimeout(() => { state.rfQuery = query; renderRfView(); }, 120);
  });
  bar.appendChild(searchInput);

  makeSelect("rfBand", configuration.rfBands, (value) => { state.rfBand = value; });
  makeSelect("rfSpectrum", configuration.rfSpectrum, (value) => { state.rfSpectrum = value; });
  makeSelect("rfSort", configuration.rfSorts, (value) => { state.rfSort = value; });
}
