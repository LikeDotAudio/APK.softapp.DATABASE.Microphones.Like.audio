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
      .then((r) => { if (!r.ok) throw httpError(r, "data/x230_report.json"); return r.json(); })
      .catch((err) => { reportPromise = null; throw err; });
  }
  return reportPromise;
}

/* JSON as nodes rather than markup — no innerHTML anywhere near a data file.
   One pass: quoted runs (a key if a colon follows), literals, numbers. */
const JSON_TOKEN = /("(?:\\.|[^"\\])*"\s*:?)|(\btrue\b|\bfalse\b|\bnull\b)|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)/g;

function jsonNodes(text) {
  const frag = document.createDocumentFragment();
  let last = 0, m;
  JSON_TOKEN.lastIndex = 0;
  while ((m = JSON_TOKEN.exec(text)) !== null) {
    if (m.index > last) frag.appendChild(document.createTextNode(text.slice(last, m.index)));
    const cls = m[1] ? (m[1].trimEnd().endsWith(":") ? "jk" : "js") : m[2] ? "jl" : "jn";
    frag.appendChild(element("span", cls, m[0]));
    last = m.index + m[0].length;
  }
  if (last < text.length) frag.appendChild(document.createTextNode(text.slice(last)));
  return frag;
}

function schemaCard(schemas) {
  const box = element("div", "x230card");
  box.appendChild(element("h3", null, "The schema, in JSON"));

  const bar = element("div", "x230tabs");
  const blurb = element("p", "x230sum2");
  const file = element("div", "x230no");
  const pre = element("pre", "jsoncode");

  const show = (spec, btn) => {
    bar.querySelectorAll("button").forEach((b) => b.classList.toggle("on", b === btn));
    blurb.textContent = spec.blurb;
    file.textContent = spec.filename + " · " +
      Object.keys(spec.schema.properties || {}).length + " top-level properties";
    pre.innerHTML = "";
    pre.appendChild(jsonNodes(JSON.stringify(spec.schema, null, 2)));
  };

  schemas.forEach((spec, i) => {
    const btn = element("button", "chip", spec.title);
    btn.type = "button";
    btn.addEventListener("click", () => show(spec, btn));
    bar.appendChild(btn);
    if (!i) setTimeout(() => show(spec, btn), 0);
  });

  box.append(bar, blurb, file, pre);
  return box;
}

/* How completely the catalogue answers the profile, parameter by parameter. */
function statsCard(stats) {
  const box = element("div", "x230card");
  box.appendChild(element("h3", null, "How complete the catalogue is"));

  const tiles = element("div", "x230tiles");
  const tile = (value, label) => {
    const t = element("div", "x230tile");
    t.appendChild(element("b", null, value));
    t.appendChild(element("span", null, label));
    tiles.appendChild(t);
  };
  const answered = stats.parameters.filter((p) => p.mapped > 0).length;
  const silent = stats.parameters.filter((p) => p.fill_pct === 0).length;
  tile(stats.records.total.toLocaleString(), "records read");
  tile(stats.score.median + "%", "median score");
  tile(answered + " / " + stats.parameters.length, "parameters ever answered");
  tile(String(silent), "answered by nothing");
  box.appendChild(tiles);

  for (const note of stats.notes || []) box.appendChild(element("p", "x230sum2", note));

  /* Score distribution. */
  box.appendChild(element("h4", null, "Score distribution"));
  const hist = element("div", "x230hist");
  const peak = Math.max(...stats.score.histogram.map((b) => b.count), 1);
  for (const bucket of stats.score.histogram) {
    const col = element("div", "x230bar" + (bucket.count ? "" : " zero"));
    const fill = element("i");
    fill.style.height = ((bucket.count / peak) * 100).toFixed(1) + "%";
    fill.title = bucket.count.toLocaleString() + " records scoring " + bucket.label;
    col.append(element("span", "n", bucket.count ? bucket.count.toLocaleString() : ""),
      fill, element("span", "x", bucket.label));
    hist.appendChild(col);
  }
  box.appendChild(hist);

  /* Per-parameter fill, best first. */
  box.appendChild(element("h4", null, "Fill rate, parameter by parameter"));
  box.appendChild(element("p", "x230sum2",
    "The denominator is the records the parameter was actually asked of — mapped, absent or " +
    "unknown. Records whose block never existed, and parameters the draft never bound, are " +
    "left out rather than counted as failures."));

  const table = element("table", "x230tab");
  const head = element("tr");
  ["Parameter", "Class", "Asked of", "Answered", "Fill", ""].forEach((h) =>
    head.appendChild(element("th", null, h)));
  table.appendChild(head);
  for (const p of stats.parameters) {
    const tr = element("tr", p.fill_pct === null ? "open" : null);
    tr.appendChild(element("td", "nm", p.profile_name));
    tr.appendChild(element("td", null, p.oca_class || "—"));
    tr.appendChild(element("td", "num", p.asked ? p.asked.toLocaleString() : "—"));
    tr.appendChild(element("td", "num", p.asked ? p.mapped.toLocaleString() : "—"));
    tr.appendChild(element("td", "num", p.fill_pct === null ? "never asked" : p.fill_pct + "%"));
    const barCell = element("td", "fillcell");
    if (p.fill_pct !== null) {
      const bar = element("div", "x230fill");
      const got = element("i");
      got.style.width = p.fill_pct + "%";
      bar.appendChild(got);
      barCell.appendChild(bar);
    }
    tr.appendChild(barCell);
    table.appendChild(tr);
  }
  const wrap = element("div", "tablewrap");
  wrap.appendChild(table);
  box.appendChild(wrap);
  return box;
}

/* The narrative is plain text apart from **bold** runs. */
function rich(text) {
  const frag = document.createDocumentFragment();
  String(text).split(/\*\*/).forEach((part, i) => {
    if (!part) return;
    frag.appendChild(i % 2 ? element("b", null, part) : document.createTextNode(part));
  });
  return frag;
}

function card(title, node, cls) {
  const box = element("div", "x230card" + (cls ? " " + cls : ""));
  if (title) box.appendChild(element("h3", null, title));
  if (node) box.appendChild(node);
  return box;
}

/* The four-part binding, drawn from a real row so the example cannot go stale. */
function bindingExample(p, blockName) {
  const wrap = element("div", "x230bind4");
  const step = (label, value, note) => {
    const s = element("div", "x230step");
    s.appendChild(element("span", "k", label));
    s.appendChild(element("span", "v", value || "—"));
    if (note) s.appendChild(element("span", "n", note));
    wrap.appendChild(s);
  };
  step("AES42 parameter", p.aes42_name, "what the microphone world calls it");
  step("Class", p.oca.class, "what kind of control it is");
  step("Block", blockName(p.block), "where in the device it lives");
  step("Role name", p.oca.role_name, "what a controller searches for");
  step("Property", (p.oca.property || []).join(" / "), "the field carrying the value");
  return wrap;
}

function diagramCard(d) {
  const box = element("div", "x230card x230diag");
  box.appendChild(element("h3", null, d.title));

  const chain = element("div", "x230chain");
  (d.chain || []).forEach((n, i) => {
    if (i) chain.appendChild(element("span", "arr", "→"));
    const node = element("div", "x230node" + (n.control_point ? " cp" : "") +
      (n.shape === "circle" ? " round" : ""));
    node.appendChild(element("span", "lb", n.label));
    (n.parts || []).forEach((part) => node.appendChild(element("span", "pt", part)));
    chain.appendChild(node);
  });
  box.appendChild(chain);

  if (d.boundary) {
    box.appendChild(element("div", "x230bnd",
      d.boundary.left + " │ " + d.boundary.right + " — the divide falls after " + d.boundary.after));
  }

  const ports = element("div", "x230ports");
  /* An input flows from the port inwards, an output from the chain outwards, so
     the arrows have to run opposite ways or the drawing lies. */
  const list = (label, items, inbound) => {
    if (!items || !items.length) return;
    const row = element("div", "x230port");
    row.appendChild(element("span", "k", label));
    items.forEach((p) => {
      const via = p.via || [];
      const path = inbound ? [p.label].concat(via) : via.concat([p.label]);
      const chip = element("span", "tag f-" + (p.flow || "audio") + (p.control_point ? " cp" : ""),
        path.join(" → "));
      row.appendChild(chip);
    });
    ports.appendChild(row);
  };
  list("In", d.inputs, true);
  list("Out", d.outputs, false);
  if (d.control) {
    const row = element("div", "x230port");
    row.appendChild(element("span", "k", "Control"));
    row.appendChild(element("span", "tag f-control", d.control.label + " · " + d.control.protocol +
      (d.control.transport ? " over " + d.control.transport : "")));
    ports.appendChild(row);
  }
  box.appendChild(ports);
  box.appendChild(element("p", "x230sum2", d.summary));
  return box;
}

function paramTable(params, blockName) {
  const table = element("table", "x230tab");
  const head = element("tr");
  ["Parameter", "AES42", "Class", "Block / applies to", "Role", "Property", "Unit"]
    .forEach((h) => head.appendChild(element("th", null, h)));
  table.appendChild(head);

  for (const p of params) {
    const tr = element("tr", p.oca.resolved ? null : "open");
    tr.appendChild(element("td", "nm", p.profile_name));
    tr.appendChild(element("td", null, p.aes42_name || "—"));
    const cls = element("td", null, p.oca.class || p.oca.class_raw);
    if (!p.oca.resolved) cls.className = "ph";
    tr.appendChild(cls);
    tr.appendChild(element("td", null, p.section === "rf"
      ? Object.entries(p.applicability || {}).map(([k, v]) => blockName(k) + (v === "m" ? "?" : "")).join(", ")
      : (p.block ? blockName(p.block) : "—")));
    tr.appendChild(element("td", null, p.oca.role_name || "—"));
    tr.appendChild(element("td", null, (p.oca.property || []).join(" / ") || "—"));
    tr.appendChild(element("td", null, p.unit || "—"));
    const why = [p.remarks, p.oca.remarks, p.notes].filter(Boolean).join("\n\n");
    if (why) tr.title = why;
    table.appendChild(tr);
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
  }).catch((err) => {
    host.innerHTML = "";
    const slot = element("div", "empty");
    host.appendChild(slot);
    if (!problemInto(slot, err, { subject: "X230 data files", onRetry: renderX230View })) slot.textContent = "Could not load the X230 data files — " + err.message;
  });
}

function build(p, report) {
  const wrap = element("div", "x230wrap");
  const blockName = (key) => (p.blocks.find((b) => b.key === key) || {}).name || key;

  /* --- masthead --- */
  const head = element("div", "x230mast");
  head.appendChild(element("h2", null, p.profile.title));
  const meta = element("div", "x230meta");
  [p.profile.id, p.profile.status, p.profile.revision, p.profile.date,
    p.profile.parameter_source + " → " + p.profile.control_protocol]
    .filter(Boolean).forEach((t) => meta.appendChild(element("span", "tag", t)));
  head.appendChild(meta);
  head.appendChild(element("p", "x230purpose", p.profile.purpose));
  head.appendChild(element("div", "x230src", "Transcribed from " + p.source.workbook +
    (p.source.diagram_document ? " and " + p.source.diagram_document : "")));
  wrap.appendChild(head);

  /* --- the binding, worked --- */
  const pad = p.parameters.find((x) => x.key === "pad") || p.parameters[0];
  const ex = element("div");
  ex.appendChild(bindingExample(pad, blockName));
  ex.appendChild(element("p", "x230sum2",
    "Read left to right: “" + pad.aes42_name + "” resolves to " + pad.oca.class +
    " at role " + pad.oca.role_name + " inside the " + blockName(pad.block) +
    " block, read and written through " + (pad.oca.property || []).join(" / ") + ". " +
    (pad.oca.remarks || "").replace(/\n/g, " ")));
  wrap.appendChild(card("How a parameter is bound", ex));

  /* --- narrative --- */
  for (const sec of p.narrative || []) {
    const body = element("div", "x230prose");
    sec.body.forEach((para) => {
      const node = element("p");
      node.appendChild(rich(para));
      body.appendChild(node);
    });
    wrap.appendChild(card(sec.heading, body));
  }

  /* --- blocks --- */
  const blocks = element("div", "x230blocks");
  for (const b of p.blocks) {
    const box = element("div", "x230bcard d-" + b.domain);
    box.appendChild(element("div", "n", b.name));
    box.appendChild(element("div", "d", b.domain));
    box.appendChild(element("div", "p", b.purpose || ""));
    if (b.notes) box.appendChild(element("div", "no", b.notes));
    blocks.appendChild(box);
  }
  wrap.appendChild(card("Blocks", blocks));

  /* --- diagrams --- */
  const diag = element("div", "x230diags");
  (p.diagrams || []).forEach((d) => diag.appendChild(diagramCard(d)));
  wrap.appendChild(card("The three typical block diagrams", diag));

  /* --- the schemas, in full --- */
  if (report && report.schemas && report.schemas.length) {
    wrap.appendChild(schemaCard(report.schemas));
  }

  /* --- parameters --- */
  const audio = p.parameters.filter((x) => x.section === "audio");
  const rf = p.parameters.filter((x) => x.section === "rf");
  const params = element("div");
  params.appendChild(element("h4", null, "Microphone parameters (" + audio.length + ")"));
  params.appendChild(paramTable(audio, blockName));
  params.appendChild(element("h4", null, "Radio parameters (" + rf.length + ") — “?” marks a block the parameter may apply to"));
  params.appendChild(paramTable(rf, blockName));
  wrap.appendChild(card("Every parameter in the profile", params));

  /* --- corpus statistics --- */
  if (report && report.statistics) wrap.appendChild(statsCard(report.statistics));

  /* --- enumerations --- */
  const en = p.enumerations && p.enumerations.polar_pattern_position;
  if (en) {
    const body = element("div");
    body.appendChild(element("p", "x230sum2", en.description));
    const t = element("table", "x230tab");
    const h = element("tr");
    ["Position", "Name", "Gradient coefficient"].forEach((x) => h.appendChild(element("th", null, x)));
    t.appendChild(h);
    for (const pos of en.positions) {
      const tr = element("tr");
      tr.appendChild(element("td", "nm", String(pos.position)));
      tr.appendChild(element("td", null, pos.name));
      tr.appendChild(element("td", null, pos.gradient == null ? "—" : String(pos.gradient)));
      t.appendChild(tr);
    }
    body.appendChild(t);
    (en.notes || []).forEach((n) => body.appendChild(element("div", "x230no", n)));
    wrap.appendChild(card("Polar pattern positions", body));
  }

  /* --- open issues --- */
  if (p.open_issues && p.open_issues.length) {
    const ul = element("ul", "x230issues");
    for (const issue of p.open_issues) {
      const li = element("li");
      li.appendChild(element("span", "s", issue.source || "—"));
      li.appendChild(document.createTextNode(issue.summary));
      ul.appendChild(li);
    }
    wrap.appendChild(card("What the draft leaves open", ul));
  }

  /* --- crosswalk --- */
  if (p.crosswalk) {
    const body = element("div");
    body.appendChild(element("p", "x230sum2", p.crosswalk.description));
    const t = element("table", "x230tab");
    const h = element("tr");
    ["Catalogue pattern", "Profile position", "Gradient", "Note"].forEach((x) => h.appendChild(element("th", null, x)));
    t.appendChild(h);
    for (const row of p.crosswalk.pattern_positions || []) {
      const tr = element("tr", row.position == null ? "open" : null);
      tr.appendChild(element("td", "nm", row.corpus));
      tr.appendChild(element("td", null, row.position == null ? "none" : row.position + " · " + row.position_name));
      tr.appendChild(element("td", null, row.gradient == null ? "—" : String(row.gradient)));
      tr.appendChild(element("td", null, row.note || ""));
      t.appendChild(tr);
    }
    body.appendChild(t);

    const legend = element("div", "x230legend");
    for (const term of p.crosswalk.statuses || []) {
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
