/* The Statistics view. Everything here is derived from index.json in the
 * browser — no extra fetch, and it always agrees with what the tree is showing.
 *
 * The series, colours, histogram bins and charted flags all come from config.json. */

import { $, cap, element, money } from "./dom.js";
import { currentConfiguration } from "./config.js";
import { allModels } from "./data.js";
import { countBy, figure, hbars, histogram, legendFor, median, stackedBars } from "./charts.js";
import { buildExplorer } from "./explorer.js";
import { patterns } from "./patterns.js";
import { state } from "./state.js";

const typeColor = (transducerType) => (currentConfiguration().typeColors || {})[transducerType || "unknown"] || "var(--faint)";

/* Types outside the named series fold into one "other" slot. */
const typeBucket = (transducerType) => (currentConfiguration().typeSeriesKeys.includes(transducerType) ? transducerType : "other");

/* Does a model row carry the flag this attribute describes? */
function attributeHit(attribute, row) {
  if (attribute.equals != null) return row[attribute.field] === attribute.equals;
  if (attribute.present) return row[attribute.field] != null;
  return !!row[attribute.field];
}

export function renderStats() {
  const host = $("stats");
  host.innerHTML = "";
  const wrap = element("div", "statswrap");
  const rows = allModels();
  const modelCount = rows.length;

  /* ---- headline tiles ---- */
  const priced = rows.filter((row) => row.msrp != null).map((row) => row.msrp);
  const years = rows.filter((row) => row.year).map((row) => row.year);
  const types = new Map(countBy(rows, (row) => row.type || "unknown"));
  const tile = (valueText, label, sub) => {
    const tileElement = element("div", "tile");
    tileElement.appendChild(element("div", "n", valueText));
    tileElement.appendChild(element("div", "l", label));
    if (sub) tileElement.appendChild(element("div", "sub2", sub));
    return tileElement;
  };
  const percentOf = (count) => ((count / modelCount) * 100).toFixed(1) + "%";
  const tiles = element("div", "tiles");
  tiles.append(
    tile(modelCount.toLocaleString(), "Microphones", "across " + state.index.total_brands + " brands"),
    tile(String(state.index.total_brands), "Brands",
      "median " + median(state.index.brands.map((brand) => brand.count)) + " models each"),
    tile(money(median(priced)), "Median MSRP", priced.length + " priced · " +
      money(Math.min(...priced)) + "–" + money(Math.max(...priced))),
    tile(percentOf(types.get("condenser") || 0), "Condenser",
      (types.get("dynamic") || 0) + " dynamic · " + (types.get("ribbon") || 0) + " ribbon"),
    tile(String(rows.filter((row) => row.tube).length), "Tube mics",
      percentOf(rows.filter((row) => row.tube).length) + " of catalogue"),
    tile(String(rows.filter((row) => row.multi).length), "Multipattern",
      percentOf(rows.filter((row) => row.multi).length) + " of catalogue"),
    tile(percentOf(rows.filter((row) => row.avail === "discontinued").length), "Discontinued",
      rows.filter((row) => row.avail === "current").length + " still current"),
    tile(Math.min(...years) + "–" + Math.max(...years), "Release years",
      years.length + " dated models"),
  );
  wrap.append(element("h2", "vh", "The collection at a glance"), tiles);
  // The corpus this deploy carries (build_data.py stamps it into config.json).
  const corpus = currentConfiguration().corpus;
  if (corpus) {
    wrap.append(element("p", "sub2", "Corpus built " + corpus.built + " · source " + corpus.source_sha256 +
      " · " + corpus.microphones + " microphones, " + corpus.rf + " RF systems, " + corpus.brands + " brands"));
  }

  /* ---- charts ---- */
  const figs = element("div", "figs");

  // Transducer type — each type keeps the hue it wears everywhere else.
  const typeRows = countBy(rows, (row) => row.type || "unknown").map(([transducerType, count]) => ({
    label: cap(transducerType), value: count, css: typeColor(transducerType),
    onClick: () => { location.hash = "#/"; },
  }));
  figs.appendChild(figure("Transducer types",
    "Every microphone in the dataset, by capsule technology.",
    hbars(typeRows, { total: modelCount, labelWidth: 96 })));

  // Polar patterns — grouped exactly like the header buttons.
  const patternRows = patterns().map((pattern) => ({
    label: pattern.label.replace(/ \(.*\)$/, ""),
    value: pattern.count,
    css: "var(--s1)",
  })).sort((first, brand) => brand.value - first.value);
  figs.appendChild(figure("Polar patterns",
    "A switchable mic counts once for every pattern it offers, so these sum past " + modelCount + ".",
    hbars(patternRows, { total: modelCount, labelWidth: 148 })));

  // Form factor
  const formRows = countBy(rows, (row) => row.form || "unspecified")
    .map(([form, count]) => ({ label: cap(form), value: count, css: "var(--s1)" }));
  figs.appendChild(figure("Form factors", "Body style as catalogued by the source.",
    hbars(formRows, { total: modelCount, labelWidth: 104 })));

  // Price distribution
  figs.appendChild(figure("Price distribution",
    priced.length + " of " + modelCount + " models carry an MSRP.",
    histogram(currentConfiguration().priceHistogram.map((bucket) => ({
      label: bucket.label,
      value: priced.filter((price) => price >= bucket.min && (bucket.max == null || price < bucket.max)).length,
    })))));

  // Releases by decade
  const decades = countBy(rows.filter((row) => row.year), (row) => Math.floor(row.year / 10) * 10)
    .sort((first, second) => first[0] - second[0]);
  figs.appendChild(figure("Releases by decade", years.length + " models carry a release year.",
    histogram(decades.map(([decade, count]) => ({ label: decade + "s", value: count })))));

  // Attributes
  const attributes = currentConfiguration().statAttributes.map((attribute) => ({
    label: attribute.label,
    value: rows.filter((row) => attributeHit(attribute, row)).length,
    css: "var(--s1)",
  }));
  figs.appendChild(figure("Attributes", "Share of the catalogue carrying each flag.",
    hbars(attributes, { total: modelCount, max: modelCount, labelWidth: 110 })));

  wrap.append(element("h2", "vh", "Distributions"), figs);

  /* ---- type by brand (the wide one) ---- */
  wrap.append(element("h2", "vh", "Type by brand"), buildTypeByBrand(rows));

  /* ---- explorer ---- */
  wrap.append(element("h2", "vh", "Data explorer"), buildExplorer());

  host.appendChild(wrap);
}

function buildTypeByBrand(rows) {
  const series = currentConfiguration().typeSeries;
  const view = { top: 25, order: "total" };
  const figureElement = element("figure", "fig wide");
  figureElement.appendChild(element("figcaption", null, "Transducer mix by brand"));
  figureElement.appendChild(element("div", "note",
    "Bar length is the brand's catalogue size; segments are its split by type. " +
    "Click a brand to open it."));

  const bar = element("div", "figbar");
  const makeSelect = (label, options, onChange) => {
    const select = element("select");
    options.forEach((option) => {
      const optionElement = element("option", null, option.label);
      optionElement.value = option.key;
      select.appendChild(optionElement);
    });
    select.addEventListener("change", () => { onChange(select.value); draw(); });
    const wrapper = element("label", null, label + " ");
    wrapper.style.cssText = "font-size:11.5px;color:var(--muted)";
    wrapper.appendChild(select);
    return wrapper;
  };
  bar.append(
    makeSelect("Show", currentConfiguration().brandChartTops, (value) => { view.top = +value; }),
    makeSelect("Order by", currentConfiguration().brandChartOrders, (value) => { view.order = value; }),
  );
  figureElement.appendChild(bar);
  figureElement.appendChild(legendFor(series));

  const plot = element("div");
  figureElement.appendChild(plot);

  function draw() {
    const byBrand = new Map();
    for (const row of rows) {
      let brandEntry = byBrand.get(row.brandSlug);
      if (!brandEntry) {
        brandEntry = { label: row.brand, slug: row.brandSlug, total: 0 };
        series.forEach((seriesEntry) => { brandEntry[seriesEntry.key] = 0; });
        byBrand.set(row.brandSlug, brandEntry);
      }
      brandEntry.total++;
      brandEntry[typeBucket(row.type)]++;
    }
    let list = [...byBrand.values()];
    const share = (brandEntry, seriesKey) => brandEntry[seriesKey] / brandEntry.total;
    if (view.order === "name") list.sort((first, brand) => first.label.localeCompare(brand.label));
    else if (view.order === "total") list.sort((first, brand) => brand.total - first.total);
    else list.sort((first, brand) => share(brand, view.order) - share(first, view.order) || brand.total - first.total);
    list = list.slice(0, view.top);

    plot.innerHTML = "";
    plot.appendChild(stackedBars(list.map((brandEntry) => ({
      label: brandEntry.label,
      total: brandEntry.total,
      onClick: () => { location.hash = "#/" + encodeURIComponent(brandEntry.slug); },
      parts: series.map((seriesEntry) => ({ label: seriesEntry.label, value: brandEntry[seriesEntry.key], css: seriesEntry.css })),
    })), { labelWidth: 168 }));
    if (view.top < 999) {
      plot.appendChild(element("div", "note",
        "Showing " + list.length + " of " + byBrand.size + " brands."));
    }
  }
  draw();
  return figureElement;
}
