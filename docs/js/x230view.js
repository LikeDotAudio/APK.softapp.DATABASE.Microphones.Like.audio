/* The X230 tab: what the profile is, how it works, and every parameter in it.
 *
 * Nothing on this page is written here. The prose, the blocks, the diagram
 * summaries, the parameter table and the list of things the draft left open all
 * come out of data/x230.json — so the tab cannot drift away from the profile the
 * device pages are read against. See docs/js/x230.js for that reading. */

import { $, element } from "./dom.js";
import { ensureX230, x230 } from "./x230.js";
import { httpError, problemInto } from "./softapp.js";

/* The schemas and the corpus statistics are their own fetch: every device page
   loads x230.json for its panel, and none of them needs this. */
let reportPromise = null;

function ensureReport() {
  if (!reportPromise) {
    reportPromise = fetch("data/x230_report.json")
      .then((response) => { if (!response.ok) throw httpError(response, "data/x230_report.json"); return response.json(); })
      .catch((error) => { reportPromise = null; throw error; });
  }
  return reportPromise;
}

/* JSON (JavaScript Object Notation) as nodes rather than markup — no innerHTML anywhere near a data file.
   One pass: quoted runs (a key if a colon follows), literals, numbers. */
const JSON_TOKEN = /("(?:\\.|[^"\\])*"\s*:?)|(\btrue\b|\bfalse\b|\bnull\b)|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)/g;

function jsonNodes(text) {
  const fragment = document.createDocumentFragment();
  let last = 0, match;
  JSON_TOKEN.lastIndex = 0;
  while ((match = JSON_TOKEN.exec(text)) !== null) {
    if (match.index > last) fragment.appendChild(document.createTextNode(text.slice(last, match.index)));
    const className = match[1] ? (match[1].trimEnd().endsWith(":") ? "jk" : "js") : match[2] ? "jl" : "jn";
    fragment.appendChild(element("span", className, match[0]));
    last = match.index + match[0].length;
  }
  if (last < text.length) fragment.appendChild(document.createTextNode(text.slice(last)));
  return fragment;
}

function schemaCard(schemas) {
  const box = element("div", "x230card");
  box.appendChild(element("h3", null, "The schema, in JSON"));

  const bar = element("div", "x230tabs");
  const blurb = element("p", "x230sum2");
  const file = element("div", "x230no");
  const preformatted = element("pre", "jsoncode");

  const show = (schemaEntry, button) => {
    bar.querySelectorAll("button").forEach((candidate) => candidate.classList.toggle("on", candidate === button));
    blurb.textContent = schemaEntry.blurb;
    file.textContent = schemaEntry.filename + " · " +
      Object.keys(schemaEntry.schema.properties || {}).length + " top-level properties";
    preformatted.innerHTML = "";
    preformatted.appendChild(jsonNodes(JSON.stringify(schemaEntry.schema, null, 2)));
  };

  schemas.forEach((schemaEntry, schemaIndex) => {
    const button = element("button", "chip", schemaEntry.title);
    button.type = "button";
    button.addEventListener("click", () => show(schemaEntry, button));
    bar.appendChild(button);
    if (!schemaIndex) setTimeout(() => show(schemaEntry, button), 0);
  });

  box.append(bar, blurb, file, preformatted);
  return box;
}

/* How completely the catalogue answers the profile, parameter by parameter. */
function statsCard(stats) {
  const box = element("div", "x230card");
  box.appendChild(element("h3", null, "How complete the catalogue is"));

  const tiles = element("div", "x230tiles");
  const tile = (value, label) => {
    const tileElement = element("div", "x230tile");
    tileElement.appendChild(element("b", null, value));
    tileElement.appendChild(element("span", null, label));
    tiles.appendChild(tileElement);
  };
  const answered = stats.parameters.filter((parameter) => parameter.mapped > 0).length;
  const silent = stats.parameters.filter((parameter) => parameter.fill_pct === 0).length;
  tile(stats.records.total.toLocaleString(), "records read");
  tile(stats.score.median + "%", "median score");
  tile(answered + " / " + stats.parameters.length, "parameters ever answered");
  tile(String(silent), "answered by nothing");
  box.appendChild(tiles);

  for (const note of stats.notes || []) box.appendChild(element("p", "x230sum2", note));

  /* Score distribution. */
  box.appendChild(element("h4", null, "Score distribution"));
  const histogramElement = element("div", "x230hist");
  const peak = Math.max(...stats.score.histogram.map((bucket) => bucket.count), 1);
  for (const bucket of stats.score.histogram) {
    const column = element("div", "x230bar" + (bucket.count ? "" : " zero"));
    const fill = element("i");
    fill.style.height = ((bucket.count / peak) * 100).toFixed(1) + "%";
    fill.title = bucket.count.toLocaleString() + " records scoring " + bucket.label;
    column.append(element("span", "n", bucket.count ? bucket.count.toLocaleString() : ""),
      fill, element("span", "x", bucket.label));
    histogramElement.appendChild(column);
  }
  box.appendChild(histogramElement);

  /* Per-parameter fill, best first. */
  box.appendChild(element("h4", null, "Fill rate, parameter by parameter"));
  box.appendChild(element("p", "x230sum2",
    "The denominator is the records the parameter was actually asked of — mapped, absent or " +
    "unknown. Records whose block never existed, and parameters the draft never bound, are " +
    "left out rather than counted as failures."));

  const table = element("table", "x230tab");
  const head = element("tr");
  ["Parameter", "Class", "Asked of", "Answered", "Fill", ""].forEach((heading) =>
    head.appendChild(element("th", null, heading)));
  table.appendChild(head);
  for (const parameter of stats.parameters) {
    const tableRow = element("tr", parameter.fill_pct === null ? "open" : null);
    tableRow.appendChild(element("td", "nm", parameter.profile_name));
    tableRow.appendChild(element("td", null, parameter.oca_class || "—"));
    tableRow.appendChild(element("td", "num", parameter.asked ? parameter.asked.toLocaleString() : "—"));
    tableRow.appendChild(element("td", "num", parameter.asked ? parameter.mapped.toLocaleString() : "—"));
    tableRow.appendChild(element("td", "num", parameter.fill_pct === null ? "never asked" : parameter.fill_pct + "%"));
    const barCell = element("td", "fillcell");
    if (parameter.fill_pct !== null) {
      const bar = element("div", "x230fill");
      const got = element("i");
      got.style.width = parameter.fill_pct + "%";
      bar.appendChild(got);
      barCell.appendChild(bar);
    }
    tableRow.appendChild(barCell);
    table.appendChild(tableRow);
  }
  const wrap = element("div", "tablewrap");
  wrap.appendChild(table);
  box.appendChild(wrap);
  return box;
}

/* The narrative is plain text apart from **bold** runs. */
function rich(text) {
  const fragment = document.createDocumentFragment();
  String(text).split(/\*\*/).forEach((part, partIndex) => {
    if (!part) return;
    fragment.appendChild(partIndex % 2 ? element("b", null, part) : document.createTextNode(part));
  });
  return fragment;
}

function card(title, node, className) {
  const box = element("div", "x230card" + (className ? " " + className : ""));
  if (title) box.appendChild(element("h3", null, title));
  if (node) box.appendChild(node);
  return box;
}

/* The four-part binding, drawn from a real row so the example cannot go stale. */
function bindingExample(parameter, blockName) {
  const wrap = element("div", "x230bind4");
  const step = (label, value, note) => {
    const stepElement = element("div", "x230step");
    stepElement.appendChild(element("span", "k", label));
    stepElement.appendChild(element("span", "v", value || "—"));
    if (note) stepElement.appendChild(element("span", "n", note));
    wrap.appendChild(stepElement);
  };
  step("AES42 parameter", parameter.aes42_name, "what the microphone world calls it");
  step("Class", parameter.oca.class, "what kind of control it is");
  step("Block", blockName(parameter.block), "where in the device it lives");
  step("Role name", parameter.oca.role_name, "what a controller searches for");
  step("Property", (parameter.oca.property || []).join(" / "), "the field carrying the value");
  return wrap;
}

function diagramCard(diagram) {
  const box = element("div", "x230card x230diag");
  box.appendChild(element("h3", null, diagram.title));

  const chain = element("div", "x230chain");
  (diagram.chain || []).forEach((chainNode, chainIndex) => {
    if (chainIndex) chain.appendChild(element("span", "arr", "→"));
    const node = element("div", "x230node" + (chainNode.control_point ? " cp" : "") +
      (chainNode.shape === "circle" ? " round" : ""));
    node.appendChild(element("span", "lb", chainNode.label));
    (chainNode.parts || []).forEach((part) => node.appendChild(element("span", "pt", part)));
    chain.appendChild(node);
  });
  box.appendChild(chain);

  if (diagram.boundary) {
    box.appendChild(element("div", "x230bnd",
      diagram.boundary.left + " │ " + diagram.boundary.right + " — the divide falls after " + diagram.boundary.after));
  }

  const ports = element("div", "x230ports");
  /* An input flows from the port inwards, an output from the chain outwards, so
     the arrows have to run opposite ways or the drawing lies. */
  const list = (label, items, inbound) => {
    if (!items || !items.length) return;
    const row = element("div", "x230port");
    row.appendChild(element("span", "k", label));
    items.forEach((port) => {
      const via = port.via || [];
      const path = inbound ? [port.label].concat(via) : via.concat([port.label]);
      const chip = element("span", "tag f-" + (port.flow || "audio") + (port.control_point ? " cp" : ""),
        path.join(" → "));
      row.appendChild(chip);
    });
    ports.appendChild(row);
  };
  list("In", diagram.inputs, true);
  list("Out", diagram.outputs, false);
  if (diagram.control) {
    const row = element("div", "x230port");
    row.appendChild(element("span", "k", "Control"));
    row.appendChild(element("span", "tag f-control", diagram.control.label + " · " + diagram.control.protocol +
      (diagram.control.transport ? " over " + diagram.control.transport : "")));
    ports.appendChild(row);
  }
  box.appendChild(ports);
  box.appendChild(element("p", "x230sum2", diagram.summary));
  return box;
}

function parameterTable(parameters, blockName) {
  const table = element("table", "x230tab");
  const head = element("tr");
  ["Parameter", "AES42", "Class", "Block / applies to", "Role", "Property", "Unit"]
    .forEach((heading) => head.appendChild(element("th", null, heading)));
  table.appendChild(head);

  for (const parameter of parameters) {
    const tableRow = element("tr", parameter.oca.resolved ? null : "open");
    tableRow.appendChild(element("td", "nm", parameter.profile_name));
    tableRow.appendChild(element("td", null, parameter.aes42_name || "—"));
    const classCell = element("td", null, parameter.oca.class || parameter.oca.class_raw);
    if (!parameter.oca.resolved) classCell.className = "ph";
    tableRow.appendChild(classCell);
    tableRow.appendChild(element("td", null, parameter.section === "rf"
      ? Object.entries(parameter.applicability || {}).map(([blockKey, marking]) => blockName(blockKey) + (marking === "m" ? "?" : "")).join(", ")
      : (parameter.block ? blockName(parameter.block) : "—")));
    tableRow.appendChild(element("td", null, parameter.oca.role_name || "—"));
    tableRow.appendChild(element("td", null, (parameter.oca.property || []).join(" / ") || "—"));
    tableRow.appendChild(element("td", null, parameter.unit || "—"));
    const why = [parameter.remarks, parameter.oca.remarks, parameter.notes].filter(Boolean).join("\n\n");
    if (why) tableRow.title = why;
    table.appendChild(tableRow);
  }
  return table;
}

let built = false;

export function renderX230View() {
  const host = $("x230");
  if (built) return;

  host.innerHTML = "";
  host.appendChild(element("div", "empty", "Loading the profile…"));

  Promise.all([ensureX230(), ensureReport()]).then(([, report]) => {
    built = true;
    host.innerHTML = "";
    host.appendChild(build(x230(), report));
  }).catch((error) => {
    host.innerHTML = "";
    const slot = element("div", "empty");
    host.appendChild(slot);
    if (!problemInto(slot, error, { subject: "X230 data files", onRetry: renderX230View })) slot.textContent = "Could not load the X230 data files — " + error.message;
  });
}

function build(profile, report) {
  const wrap = element("div", "x230wrap");
  const blockName = (key) => (profile.blocks.find((block) => block.key === key) || {}).name || key;

  /* --- masthead --- */
  const head = element("div", "x230mast");
  head.appendChild(element("h2", null, profile.profile.title));
  const meta = element("div", "x230meta");
  [profile.profile.id, profile.profile.status, profile.profile.revision, profile.profile.date,
    profile.profile.parameter_source + " → " + profile.profile.control_protocol]
    .filter(Boolean).forEach((tag) => meta.appendChild(element("span", "tag", tag)));
  head.appendChild(meta);
  head.appendChild(element("p", "x230purpose", profile.profile.purpose));
  head.appendChild(element("div", "x230src", "Transcribed from " + profile.source.workbook +
    (profile.source.diagram_document ? " and " + profile.source.diagram_document : "")));
  wrap.appendChild(head);

  /* --- the binding, worked --- */
  const pad = profile.parameters.find((parameter) => parameter.key === "pad") || profile.parameters[0];
  const ex = element("div");
  ex.appendChild(bindingExample(pad, blockName));
  ex.appendChild(element("p", "x230sum2",
    "Read left to right: “" + pad.aes42_name + "” resolves to " + pad.oca.class +
    " at role " + pad.oca.role_name + " inside the " + blockName(pad.block) +
    " block, read and written through " + (pad.oca.property || []).join(" / ") + ". " +
    (pad.oca.remarks || "").replace(/\n/g, " ")));
  wrap.appendChild(card("How a parameter is bound", ex));

  /* --- narrative --- */
  for (const section of profile.narrative || []) {
    const body = element("div", "x230prose");
    section.body.forEach((para) => {
      const node = element("p");
      node.appendChild(rich(para));
      body.appendChild(node);
    });
    wrap.appendChild(card(section.heading, body));
  }

  /* --- blocks --- */
  const blocks = element("div", "x230blocks");
  for (const block of profile.blocks) {
    const box = element("div", "x230bcard d-" + block.domain);
    box.appendChild(element("div", "n", block.name));
    box.appendChild(element("div", "d", block.domain));
    box.appendChild(element("div", "p", block.purpose || ""));
    if (block.notes) box.appendChild(element("div", "no", block.notes));
    blocks.appendChild(box);
  }
  wrap.appendChild(card("Blocks", blocks));

  /* --- diagrams --- */
  const diagrams = element("div", "x230diags");
  (profile.diagrams || []).forEach((diagram) => diagrams.appendChild(diagramCard(diagram)));
  wrap.appendChild(card("The three typical block diagrams", diagrams));

  /* --- the schemas, in full --- */
  if (report && report.schemas && report.schemas.length) {
    wrap.appendChild(schemaCard(report.schemas));
  }

  /* --- parameters --- */
  const audio = profile.parameters.filter((parameter) => parameter.section === "audio");
  const rf = profile.parameters.filter((parameter) => parameter.section === "rf");
  const params = element("div");
  params.appendChild(element("h4", null, "Microphone parameters (" + audio.length + ")"));
  params.appendChild(parameterTable(audio, blockName));
  params.appendChild(element("h4", null, "Radio parameters (" + rf.length + ") — “?” marks a block the parameter may apply to"));
  params.appendChild(parameterTable(rf, blockName));
  wrap.appendChild(card("Every parameter in the profile", params));

  /* --- corpus statistics --- */
  if (report && report.statistics) wrap.appendChild(statsCard(report.statistics));

  /* --- enumerations --- */
  const positionEnumeration = profile.enumerations && profile.enumerations.polar_pattern_position;
  if (positionEnumeration) {
    const body = element("div");
    body.appendChild(element("p", "x230sum2", positionEnumeration.description));
    const positionTable = element("table", "x230tab");
    const headerRow = element("tr");
    ["Position", "Name", "Gradient coefficient"].forEach((heading) => headerRow.appendChild(element("th", null, heading)));
    positionTable.appendChild(headerRow);
    for (const position of positionEnumeration.positions) {
      const tableRow = element("tr");
      tableRow.appendChild(element("td", "nm", String(position.position)));
      tableRow.appendChild(element("td", null, position.name));
      tableRow.appendChild(element("td", null, position.gradient == null ? "—" : String(position.gradient)));
      positionTable.appendChild(tableRow);
    }
    body.appendChild(positionTable);
    (positionEnumeration.notes || []).forEach((note) => body.appendChild(element("div", "x230no", note)));
    wrap.appendChild(card("Polar pattern positions", body));
  }

  /* --- open issues --- */
  if (profile.open_issues && profile.open_issues.length) {
    const issueList = element("ul", "x230issues");
    for (const issue of profile.open_issues) {
      const li = element("li");
      li.appendChild(element("span", "s", issue.source || "—"));
      li.appendChild(document.createTextNode(issue.summary));
      issueList.appendChild(li);
    }
    wrap.appendChild(card("What the draft leaves open", issueList));
  }

  /* --- crosswalk --- */
  if (profile.crosswalk) {
    const body = element("div");
    body.appendChild(element("p", "x230sum2", profile.crosswalk.description));
    const crosswalkTable = element("table", "x230tab");
    const headerRow = element("tr");
    ["Catalogue pattern", "Profile position", "Gradient", "Note"].forEach((heading) => headerRow.appendChild(element("th", null, heading)));
    crosswalkTable.appendChild(headerRow);
    for (const row of profile.crosswalk.pattern_positions || []) {
      const tableRow = element("tr", row.position == null ? "open" : null);
      tableRow.appendChild(element("td", "nm", row.corpus));
      tableRow.appendChild(element("td", null, row.position == null ? "none" : row.position + " · " + row.position_name));
      tableRow.appendChild(element("td", null, row.gradient == null ? "—" : String(row.gradient)));
      tableRow.appendChild(element("td", null, row.note || ""));
      crosswalkTable.appendChild(tableRow);
    }
    body.appendChild(crosswalkTable);

    const legend = element("div", "x230legend");
    for (const term of profile.crosswalk.statuses || []) {
      const item = element("div");
      item.appendChild(element("span", "tag x230st s-" + term.key, term.label));
      item.appendChild(element("span", null, term.description));
      legend.appendChild(item);
    }
    body.appendChild(element("h4", null, "How a device page reports each parameter"));
    body.appendChild(legend);
    wrap.appendChild(card("Reading this catalogue against the profile", body, "x230cross"));
  }

  return wrap;
}
