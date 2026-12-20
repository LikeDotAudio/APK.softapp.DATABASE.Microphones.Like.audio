/* The right-hand pane: one microphone, rendered in full. */

import { $, cap, element, has, formatNumber, money } from "./dom.js";
import { kitTag, typeTags } from "./models.js";
import { buildChain } from "./chain.js";
import { currentConfiguration } from "./config.js";
import { drawDetails, drawDiagram, drawLegend } from "./diagram.js";
import { loadBrand } from "./data.js";
import { go, parsePermalink } from "./hash.js";
import { appLink, externalLink, sanitize } from "./links.js";
import { state } from "./state.js";
import { openTag } from "./tagview.js";
import { x230Section } from "./x230.js";
import { problemInto } from "./softapp.js";

export async function renderDetail() {
  const host = $("detail");
  $("detailSub").textContent = "";
  if (!state.brand || !state.model) {
    host.innerHTML = "";
    host.appendChild(element("div", "empty", "Pick a microphone"));
    return;
  }
  host.innerHTML = "";
  host.appendChild(element("div", "empty", "Loading…"));

  let microphone, bundle;
  try {
    /* The whole brand file, not just this record: a kit draws the chain of each
       microphone it contains, and those records are in here beside it. */
    bundle = await loadBrand(state.brand);
    microphone = bundle[state.model];
  } catch (error) {
    host.innerHTML = "";
    const slot = element("div", "empty");
    host.appendChild(slot);
    if (!problemInto(slot, error, { subject: state.brand, onRetry: renderDetail })) slot.textContent = "Failed to load: " + error.message;
    return;
  }
  if (!microphone) {                                        // hand-typed or stale hash
    host.innerHTML = "";
    host.appendChild(element("div", "empty", "No model “" + state.model + "” in " + state.brand));
    return;
  }
  if (state.model !== microphone.source.model_slug) return; // superseded by a newer click
  host.innerHTML = "";
  const isRf = microphone.classification.kind === "rf";
  host.appendChild(isRf ? buildRfDetail(microphone) : buildDetail(microphone, bundle));
  host.scrollTop = 0;
  $("detailSub").textContent = isRf
    ? microphone.rf.range_count + " tuning range" + (microphone.rf.range_count === 1 ? "" : "s")
    : "";
}

/* The drawing, its legend, and the fields every box came from. */
function diagramSection(record) {
  const chain = buildChain(record);
  if (!chain.blocks.length) return null;
  const wrap = element("div", "dgblock");
  wrap.append(drawDiagram(chain), drawLegend(chain));
  wrap.appendChild(element("div", "note",
    "Drawn from this record — a block only appears when the data calls for it."));
  wrap.appendChild(drawDetails(chain));
  return section("Signal chain", wrap);
}

/* A kit has no signal chain of its own — it has as many as it has microphones,
   so each one is drawn from its own record rather than from the kit's inherited
   summary. Two of the same microphone still get one drawing, headed with the
   quantity: it is one chain, supplied twice. */
function kitDiagrams(kit, bundle) {
  const wrap = element("div");
  let drawn = 0;
  for (const member of kit.members) {
    const memberRecord = bundle && bundle[member.slug];
    if (!memberRecord) continue;                      // member outside this brand file
    const chain = buildChain(memberRecord);
    if (!chain.blocks.length) continue;

    const block = element("div", "dgblock kitchain");
    const head = element("div", "kithead");
    const name = element("button", "kitlink", (member.quantity > 1 ? member.quantity + " × " : "") +
      (member.name || member.model || member.slug));
    name.type = "button";
    name.title = "Open " + (member.name || member.model);
    name.addEventListener("click", () => go(member.brand, member.slug));
    head.appendChild(name);
    if (member.subtitle) head.appendChild(element("span", "sub", member.subtitle));
    block.append(head, drawDiagram(chain), drawLegend(chain), drawDetails(chain));
    wrap.appendChild(block);
    drawn++;
  }
  if (!drawn) return null;
  wrap.insertBefore(element("div", "note",
    "One chain per microphone in the kit, each drawn from that microphone's own " +
    "record — the kit itself has no capsule to describe."), wrap.firstChild);
  return section(drawn === 1 ? "Signal chain" : "Signal chain of each microphone", wrap);
}

/* Wireless systems carry none of the microphone specification fields, so they get their
   own layout rather than a microphone page with most of it missing. */
function buildRfDetail(record) {
  const root = element("div", "detail");
  const identity = record.identity, classification = record.classification, coverage = record.rf.coverage;

  root.appendChild(element("h1", null, identity.full_name));
  root.appendChild(element("div", "sub", classification.subtitle));

  const badges = element("div", "badges");
  badges.appendChild(element("span", "tag type t-wireless", "Wireless"));
  classification.bands.forEach((band) => badges.appendChild(element("span", "tag", band)));
  badges.appendChild(element("span", "tag", record.rf.range_count + " ranges"));
  root.appendChild(badges);

  const facts = definitionList([
    ["Manufacturer", identity.manufacturer],
    ["Model", identity.model],
    ["Coverage", coverage.start_mhz != null
      ? formatNumber(coverage.start_mhz, " MHz") + " – " + formatNumber(coverage.end_mhz, " MHz") : null],
    ["Envelope", formatNumber(coverage.span_mhz, " MHz")],
    ["Tunable", formatNumber(coverage.tunable_mhz, " MHz")],
    ["Presets", record.rf.presets.max != null
      ? (record.rf.presets.min === record.rf.presets.max
        ? String(record.rf.presets.max)
        : record.rf.presets.min + " – " + record.rf.presets.max) : null],
    ["Source", record.source.dataset],
  ]);
  if (facts) root.appendChild(section("System", facts));

  const diagramBlock = diagramSection(record);
  if (diagramBlock) root.appendChild(diagramBlock);

  /* ---- the per-range table, columns from config.json ---- */
  const columns = currentConfiguration().rfRangeColumns;
  const table = element("table", "data");
  const headerRow = element("tr");
  columns.forEach((column) => headerRow.appendChild(element("th", null, column.label)));
  table.appendChild(headerRow);
  for (const rangeEntry of record.rf.ranges) {
    const tableRow = element("tr");
    for (const column of columns) {
      const value = rangeEntry[column.path];
      if (column.kind === "setting") {
        const td = element("td");
        if (!value) td.textContent = "—";
        else if (value.mode === "value") td.textContent = formatNumber(value.mhz, " MHz");
        else { td.textContent = value.raw; td.className = "dim"; }
        tableRow.appendChild(td);
      } else if (column.num) {
        tableRow.appendChild(element("td", "num", value == null ? "—" : formatNumber(value) + (column.unit || "")));
      } else {
        tableRow.appendChild(element("td", null, value == null || value === "" ? "—" : String(value)));
      }
    }
    table.appendChild(tableRow);
  }
  const wrap = element("div", "tablewrap");
  wrap.appendChild(table);
  root.appendChild(section("Tuning ranges", wrap));

  root.appendChild(x230Section(record));
  return root;
}

function section(title, body) {
  const sectionElement = element("section", "block");
  sectionElement.appendChild(element("h3", null, title));
  sectionElement.appendChild(body);
  return sectionElement;
}

function definitionList(pairs) {
  const listElement = element("dl", "kv");
  let shownCount = 0;
  for (const [term, definition] of pairs) {
    if (!has(definition)) continue;
    listElement.appendChild(element("dt", null, term));
    if (definition instanceof Node) { const dd = element("dd"); dd.appendChild(definition); listElement.appendChild(dd); }
    else listElement.appendChild(element("dd", null, definition));
    shownCount++;
  }
  return shownCount ? listElement : null;
}

function boxed(title, node) {
  if (!node) return null;
  const boxElement = element("div", "box");
  boxElement.appendChild(element("h3", null, title));
  boxElement.lastChild.style.cssText = "margin:0 0 7px;font-size:11.5px;text-transform:uppercase;letter-spacing:.07em;color:var(--faint);font-weight:600";
  boxElement.appendChild(node);
  return boxElement;
}

/* A bare anchor with no text of its own — for wrapping an image. */
function linkWrap(url) {
  const anchor = element("a");
  anchor.href = url; anchor.target = "_blank"; anchor.rel = "noopener noreferrer";
  return anchor;
}

function buildDetail(microphone, bundle) {
  const root = element("div", "detail");
  const identity = microphone.identity, classification = microphone.classification, specifications = microphone.specifications || {};
  const price = microphone.pricing || {}, content = microphone.content || {}, media = microphone.media || {}, links = microphone.links || {};
  const kit = microphone.kit || null;

  /* --- header + hero --- */
  root.appendChild(element("h1", null, identity.full_name || identity.model));
  if (classification.subtitle) root.appendChild(element("div", "sub", classification.subtitle));

  const hero = element("div", "hero");
  const photo = media.primary_photo;
  if (photo && (photo.full_url || photo.thumb_url)) {
    const box = element("div", "photo");
    const image = element("img");
    image.src = photo.thumb_url || photo.full_url;
    image.alt = photo.alt || identity.full_name || "";
    image.addEventListener("error", () => box.remove());
    if (photo.full_url) { const anchor = linkWrap(photo.full_url); anchor.appendChild(image); box.appendChild(anchor); }
    else box.appendChild(image);
    hero.appendChild(box);
  }

  const facts = element("div", "facts");
  const badges = element("div", "badges");
  typeTags(classification.transducer_type, classification.transducer_types).forEach((tagElement) => badges.appendChild(tagElement));
  if (classification.form_factor) badges.appendChild(element("span", "tag", classification.form_factor));
  if (classification.is_tube) badges.appendChild(element("span", "tag", "Tube"));
  if (classification.is_multipattern) badges.appendChild(element("span", "tag", "Multipattern"));
  if (classification.is_stereo) badges.appendChild(element("span", "tag", "Stereo"));
  if (kit) badges.appendChild(kitTag({ n: kit.mic_count, models: kit.model_count }));
  else if (classification.product_type === "set") badges.appendChild(element("span", "tag", "Set"));
  if (price.availability === "discontinued") badges.appendChild(element("span", "tag disc", "Discontinued"));
  (classification.pattern_icons || []).forEach((patternIcon) => badges.appendChild(element("span", "tag", patternIcon)));
  facts.appendChild(badges);

  if (price.msrp_amount != null) {
    const priceElement = element("div", "price", money(price.msrp_amount));
    priceElement.appendChild(element("small", null, " " + (price.currency || "") + (price.msrp_raw ? " · " + price.msrp_raw : "")));
    facts.appendChild(priceElement);
  } else if (price.msrp_raw) {
    facts.appendChild(element("div", "price", price.msrp_raw));
  }

  const manuf = identity.manufacturer_url ? externalLink(identity.manufacturer_url, identity.manufacturer) : identity.manufacturer;
  const head = definitionList([
    ["Manufacturer", manuf],
    ["Model", identity.model],
    ["Released", content.release_year],
    ["Availability", cap(price.availability)],
    ["Source", microphone.source.permalink ? externalLink(microphone.source.permalink, "recordinghacks.com") : null],
  ]);
  if (head) { head.style.marginTop = "10px"; facts.appendChild(head); }
  hero.appendChild(facts);
  root.appendChild(hero);

  /* --- tags --- */
  if (has(classification.tags)) {
    const wrap = element("div", "badges");
    for (const tag of classification.tags) {
      const name = typeof tag === "string" ? tag : tag.name;
      const chip = element("button", "tag tagbtn", name);
      chip.type = "button";
      chip.title = "Browse everything tagged “" + name + "”";
      chip.addEventListener("click", () => openTag(name));
      wrap.appendChild(chip);
    }
    root.appendChild(section("Tags", wrap));
  }

  /* --- signal chain --- */
  const diagram = (kit && kitDiagrams(kit, bundle)) || diagramSection(microphone);
  if (diagram) root.appendChild(diagram);

  /* --- pickup patterns --- */
  if (has(specifications.pickup_patterns)) {
    const wrap = element("div", "grid2");
    for (const patternRow of specifications.pickup_patterns) {
      const frequencyResponse = patternRow.frequency_response || {};
      const range = frequencyResponse.low_hz != null && frequencyResponse.high_hz != null
        ? formatNumber(frequencyResponse.low_hz, " Hz") + " – " + formatNumber(frequencyResponse.high_hz, " Hz")
        : frequencyResponse.raw;
      const body = definitionList([
        ["Sensitivity", formatNumber(patternRow.sensitivity_mv_pa, " mV/Pa")],
        ["Frequency", range],
        ["Variant", patternRow.pattern_variant],
      ]) || element("div", "sub", patternRow.raw || "—");
      const patternBox = boxed(patternRow.pattern || patternRow.pattern_base || "Pattern", body);
      wrap.appendChild(patternBox);
    }
    root.appendChild(section("Pickup patterns", wrap));
  }

  /* --- specifications --- */
  const specificationCards = element("div", "grid2");
  const push = (title, node) => { const boxElement = boxed(title, node); if (boxElement) specificationCards.appendChild(boxElement); };

  if (specifications.capsule) push("Capsule", definitionList([
    ["Diaphragm Ø", formatNumber(specifications.capsule.diaphragm_diameter_mm, " mm")],
    ["Capsule Ø", formatNumber(specifications.capsule.capsule_diameter_mm, " mm")],
    ["Gauge", formatNumber(specifications.capsule.diaphragm_gauge_microns, " µm")],
    ["Raw", specifications.capsule.raw],
  ]));
  if (specifications.ribbon) push("Ribbon", definitionList([
    ["Material", specifications.ribbon.material],
    ["Length", formatNumber(specifications.ribbon.length_mm, " mm")],
    ["Width", formatNumber(specifications.ribbon.width_mm, " mm")],
    ["Gauge", formatNumber(specifications.ribbon.gauge_microns, " µm")],
    ["Detail", specifications.ribbon.description || specifications.ribbon.raw],
  ]));
  if (specifications.coil) push("Voice coil", definitionList([
    ["Diameter", formatNumber(specifications.coil.diameter_mm, " mm")],
    ["Raw", specifications.coil.raw !== "n/a" ? specifications.coil.raw : null],
  ]));
  if (specifications.spl_noise) push("SPL & noise", definitionList([
    ["Max SPL", formatNumber(specifications.spl_noise.max_spl_db, " dB")],
    ["SPL note", specifications.spl_noise.max_spl_note],
    ["Self noise", formatNumber(specifications.spl_noise.self_noise_dba, " dB-A")],
    ["Noise note", specifications.spl_noise.self_noise_note],
  ]));
  if (specifications.impedance) push("Impedance", definitionList([
    ["Output Z", formatNumber(specifications.impedance.ohms, " Ω")],
    ["Category", specifications.impedance.category],
    ["Raw", specifications.impedance.ohms == null && specifications.impedance.raw !== "n/a" ? specifications.impedance.raw : null],
  ]));
  if (specifications.physical) push("Physical", definitionList([
    ["Weight", specifications.physical.weight && specifications.physical.weight.raw !== "n/a" ? specifications.physical.weight.raw : null],
    ["Length", specifications.physical.length && specifications.physical.length.raw !== "n/a" ? specifications.physical.length.raw : null],
    ["Max Ø", specifications.physical.max_diameter && specifications.physical.max_diameter.raw !== "n/a" ? specifications.physical.max_diameter.raw : null],
  ]));
  if (specifications.power) {
    const voltages = specifications.power.phantom_voltage_v;
    push("Power", definitionList([
      ["Phantom", specifications.power.requires_phantom_power ? "Required" : (specifications.power.requires_phantom_power === false ? "Not required" : null)],
      ["Voltage", Array.isArray(voltages) && voltages.length ? voltages.map((voltage) => voltage + "V").join(", ") : null],
      ["PSU", specifications.power.includes_tube_power_supply ? "Tube PSU included" : null],
      ["Battery", specifications.power.has_battery_compartment ? (specifications.power.battery_type || "Yes") : null],
      ["Other", (specifications.power.other || []).join("; ")],
    ]));
  }
  if (has(specifications.interfaces)) {
    const interfaceList = element("div");
    specifications.interfaces.forEach((interfaceEntry) =>
      interfaceList.appendChild(element("div", null, interfaceEntry.connector + (interfaceEntry.count > 1 ? " ×" + interfaceEntry.count : ""))));
    push("Connectors", interfaceList);
  }
  if (has(specifications.pads) || has(specifications.filters)) {
    const padList = element("div");
    (specifications.pads || []).forEach((pad) => padList.appendChild(element("div", null, pad.raw)));
    (specifications.filters || []).forEach((filter) => padList.appendChild(element("div", null, filter.raw)));
    push("Pads & filters", padList);
  }
  if (has(specifications.compatible_capsules)) {
    const capsuleList = element("div");
    specifications.compatible_capsules.forEach((capsule) => {
      const line = element("div", null, capsule.name || capsule.raw);
      if (capsule.url) { line.textContent = ""; line.appendChild(externalLink(capsule.url, capsule.name || capsule.raw)); }
      capsuleList.appendChild(line);
    });
    push("Compatible capsules", capsuleList);
  }
  if (specificationCards.children.length) root.appendChild(section("Specifications", specificationCards));

  /* --- description --- */
  if (content.description_html) {
    const prose = element("div", "prose");
    prose.appendChild(sanitize(content.description_html));
    root.appendChild(section("Description", prose));
  } else if (content.description_text) {
    root.appendChild(section("Description", element("div", "prose", content.description_text)));
  }

  /* --- frequency graphs --- */
  if (has(microphone.frequency_graphs)) {
    const wrap = element("div", "graphs");
    for (const graph of microphone.frequency_graphs) {
      const box = element("div", "graph");
      const image = element("img");
      image.loading = "lazy";
      image.src = graph.image_url;
      image.alt = graph.alt || "";
      image.addEventListener("error", () => box.remove());
      box.appendChild(graph.compare_url ? (() => { const anchor = linkWrap(graph.compare_url); anchor.appendChild(image); return anchor; })() : image);
      box.appendChild(element("div", "cap", graph.pattern || graph.alt || ""));
      wrap.appendChild(box);
    }
    root.appendChild(section("Frequency response", wrap));
  }

  /* --- kit contents ---
     The microphones first, because they are what the kit is; the case and the
     clamps after. Each card opens that microphone's own record, where the specifications
     this page inherited came from. */
  if (microphone.set) {
    const wrap = element("div");
    if (kit && has(kit.members)) {
      const memberCards = element("div", "rel");
      for (const member of kit.members) memberCards.appendChild(kitCard(member));
      wrap.appendChild(memberCards);
      const sum = definitionList([
        ["Microphones", kit.mic_count + " in " + kit.model_count +
          (kit.model_count === 1 ? " model" : " models")],
        ["Bought separately", kit.parts_msrp != null ? money(kit.parts_msrp) : null],
        ["Kit price", price.msrp_amount != null ? money(price.msrp_amount) : null],
        ["Difference", kit.parts_msrp != null && price.msrp_amount != null
          ? (price.msrp_amount <= kit.parts_msrp ? "−" : "+") +
            money(Math.abs(price.msrp_amount - kit.parts_msrp)) +
            " against the parts" : null],
      ]);
      if (sum) { sum.style.marginTop = "10px"; wrap.appendChild(sum); }
    } else if (has(microphone.set.included_microphones)) {
      const includedCards = element("div", "rel");
      for (const included of microphone.set.included_microphones) includedCards.appendChild(relatedCard(included, included.quantity_in_set));
      wrap.appendChild(includedCards);
    }
    const accessories = microphone.set.included_accessories || {};
    const accessoryList = definitionList(Object.entries(accessories).map(([accessoryName, value]) => [accessoryName.replace(/_/g, " ").replace(/^./, (firstLetter) => firstLetter.toUpperCase()), value]));
    if (accessoryList) { accessoryList.style.marginTop = "10px"; wrap.appendChild(accessoryList); }
    if (kit) {
      wrap.appendChild(element("div", "note",
        "This kit has no specification of its own. Everything above — type, " +
        "patterns, tags and specs — is inherited from these microphones, and " +
        "only where every one of them agrees (" + kit.inherited.length +
        " fields filled in this way)."));
    }
    if (wrap.children.length) {
      root.appendChild(section(kit ? "Microphones in this kit" : "Included in this set", wrap));
    }
  }

  /* --- quotes --- */
  if (has(content.quotes)) {
    const wrap = element("div");
    for (const quote of content.quotes) {
      const blockquote = element("blockquote", null, quote.text);
      if (quote.cite) blockquote.appendChild(element("cite", null, "— " + quote.cite));
      wrap.appendChild(blockquote);
    }
    root.appendChild(section("Quotes", wrap));
  }

  /* --- related --- */
  if (has(microphone.related_microphones)) {
    const relatedCards = element("div", "rel");
    for (const related of microphone.related_microphones) relatedCards.appendChild(relatedCard(related));
    root.appendChild(section("Related microphones", relatedCards));
  }

  /* --- links --- */
  const linkGroups = [
    ["Documentation", links.documentation],
    ["Reviews & news", links.reviews_news],
    ["Awards", links.awards],
    ["Related products", links.related_products],
    ["Capsules", media.capsule_links],
    ["Other", links.other],
  ].filter(([, value]) => has(value));
  if (linkGroups.length) {
    const wrap = element("div", "grid2");
    for (const [title, items] of linkGroups) {
      const linkList = element("ul", "linklist");
      for (const link of items) {
        const li = element("li");
        const inApp = parsePermalink(link.url);
        li.appendChild(appLink(link.url, link.title || link.url));
        /* "internal" only ever meant "back to recordinghacks" — once the link
           lands in this browser instead, the label is noise. */
        if (!inApp && link.link_type && link.link_type !== "www") {
          li.appendChild(element("span", "lt", link.link_type));
        }
        linkList.appendChild(li);
      }
      wrap.appendChild(boxed(title, linkList));
    }
    root.appendChild(section("Links", wrap));
  }


  /* --- raw source tables --- */
  if (has(specifications.raw_tables)) {
    const details = element("details", "rawdump");
    details.appendChild(element("summary", null, "Raw spec tables (" + specifications.raw_tables.length + ")"));
    for (const rawTable of specifications.raw_tables) {
      const table = element("table", "raw");
      if (has(rawTable.headers)) {
        const headerRow = element("tr");
        rawTable.headers.forEach((heading) => headerRow.appendChild(element("th", null, heading)));
        table.appendChild(headerRow);
      }
      const cells = rawTable.cells || [];
      const columnCount = (rawTable.headers && rawTable.headers.length) || cells.length || 1;
      for (let start = 0; start < cells.length; start += columnCount) {
        const tableRow = element("tr");
        for (let column = 0; column < columnCount; column++) tableRow.appendChild(element("td", null, cells[start + column] || ""));
        table.appendChild(tableRow);
      }
      table.style.marginTop = "8px";
      details.appendChild(table);
    }
    root.appendChild(section("Source data", details));
  }

  root.appendChild(x230Section(microphone));
  return root;
}

/* One microphone of a kit: how many, what it is, and a way into its record.
   Unlike relCard it navigates by (brand, slug) rather than by parsing a
   permalink — the build already resolved which record this is. */
function kitCard(member) {
  const card = element("div", "rel-item");
  if (member.thumb) {
    const image = element("img");
    image.loading = "lazy";
    image.src = member.thumb;
    image.alt = "";
    image.addEventListener("error", () => image.remove());
    card.appendChild(image);
  }
  const nameElement = element("div", "n", (member.quantity > 1 ? member.quantity + " × " : "") + (member.name || member.model || member.slug));
  if (member.subtitle) nameElement.appendChild(element("span", null, member.subtitle));
  card.appendChild(nameElement);
  card.appendChild(element("span", "dot t-" + (member.type || "unknown")));
  card.title = [member.name, member.msrp != null ? money(member.msrp) + " each" : null]
    .filter(Boolean).join(" · ");
  card.addEventListener("click", () => go(member.brand, member.slug));
  return card;
}

function relatedCard(item, quantity) {
  const card = element("div", "rel-item");
  const image = element("img");
  const thumb = item.image && item.image.thumb_url;
  if (thumb) { image.loading = "lazy"; image.src = thumb; image.alt = ""; image.addEventListener("error", () => image.remove()); card.appendChild(image); }
  const nameElement = element("div", "n", (quantity && quantity > 1 ? quantity + "× " : "") + (item.name || item.title || ""));
  const note = item.relationship_note || item.subtitle;
  if (note) nameElement.appendChild(element("span", null, note));
  card.appendChild(nameElement);

  const target = parsePermalink(item.url);
  if (target) card.addEventListener("click", () => go(target.brand, target.model));
  else if (item.url) card.addEventListener("click", () => window.open(item.url, "_blank", "noopener"));
  return card;
}
