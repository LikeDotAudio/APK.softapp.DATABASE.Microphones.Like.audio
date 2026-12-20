/* The AES-X230 panel on a device page.
 *
 * The reading itself is not done here. docs/x230_read.py reads every record
 * against the profile at build time, because the score it produces is a facet —
 * the model list filters and sorts on it, so it has to be on the index row
 * before the first card is drawn. Doing it a second time in the browser would
 * be two implementations of one judgement, free to disagree with each other.
 *
 * So each record ships a compact report under `x230`, and this module expands
 * it back out against data/x230.json and draws it. The compact form drops
 * everything the profile already says (parameter names, classes, roles,
 * properties) and interns the strings every record repeats into a wordbook:
 *
 *   p  mapped percentage
 *   c  [total, mapped, absent, unknown, not-applicable, open-in-draft, applicable, runtime]
 *   b  per profile block, [status initial, why index]
 *   r  rows that carry something, [key, status code, values, access, why, evidence]
 *   n  the not-applicable majority, grouped [why index, [keys]]
 *
 * See x230_read.py compact() for the other half of this contract. */

import { element } from "./dom.js";
import { httpError, problemInto } from "./softapp.js";

/* ------------------------------------------------------------------ loading */

let promise = null;
let profile = null;

export function ensureX230() {
  if (!promise) {
    promise = fetch("data/x230.json")
      .then((response) => { if (!response.ok) throw httpError(response, "data/x230.json"); return response.json(); })
      .then((data) => { profile = data; return data; })
      .catch((error) => { promise = null; throw error; });
  }
  return promise;
}

/* Only valid once ensureX230() has resolved. */
export const x230 = () => profile;

/* ---------------------------------------------------------------- expanding */

const STATUS = { m: "mapped", a: "absent", u: "unknown", o: "undefined-in-profile", r: "runtime" };
const BLOCK_STATUS = { i: "instantiated", n: "not-instantiated", u: "unknown" };

export function expand(record) {
  const packed = record.x230;
  if (!packed) return null;
  const words = profile.wordbook || [];
  const word = (wordIndex) => (wordIndex == null || wordIndex < 0 ? null : words[wordIndex]);

  const order = new Map(profile.parameters.map((parameter, index) => [parameter.key, index]));
  const parameterByKey = new Map(profile.parameters.map((parameter) => [parameter.key, parameter]));

  const shell = (key) => {
    const parameter = parameterByKey.get(key) || {};
    const controlBinding = parameter.oca || {};
    return {
      key,
      profile_name: parameter.profile_name || key,
      section: parameter.section,
      block: parameter.block || null,
      oca_class: controlBinding.class || null,
      role_name: controlBinding.role_name || null,
      property: controlBinding.property || [],
      unit: parameter.unit || null,
      status: "unknown",
      value: null,
      values: [],
      access: null,
      evidence: [],
      why: null,
    };
  };

  const rows = [];
  for (const [key, code, values, access, why, evidence] of packed.r) {
    const row = shell(key);
    row.status = STATUS[code] || "unknown";
    row.values = values || [];
    row.access = word(access);
    row.why = word(why);
    row.evidence = (evidence || []).map(([path, value]) => ({ path: word(path), value }));
    rows.push(row);
  }
  for (const [why, keys] of packed.n || []) {
    for (const key of keys) {
      const row = shell(key);
      row.status = "not-applicable";
      row.why = word(why);
      rows.push(row);
    }
  }
  rows.sort((first, second) => (order.get(first.key) ?? 0) - (order.get(second.key) ?? 0));

  const [total, mapped, absent, unknown, na, open, applicable, runtime = 0] = packed.c;
  return {
    profile_id: profile.profile.id,
    profile_revision: profile.profile.revision || null,
    subject: {
      kind: record.classification && record.classification.kind === "rf" ? "rf" : "microphone",
      brand_slug: record.source.brand_slug || null,
      model_slug: record.source.model_slug || null,
      full_name: record.identity.full_name,
    },
    control: {
      aes70_declared: false,
      remote_control_points: rows.filter((row) => row.access === "aes70").length,
      note: (profile.crosswalk || {}).control_note || "",
    },
    coverage: {
      total, mapped, absent, unknown,
      not_applicable: na,
      undefined_in_profile: open,
      runtime,
      applicable,
      mapped_pct: packed.p,
    },
    blocks: profile.blocks.map((block, blockIndex) => {
      const [code, why] = (packed.b || [])[blockIndex] || ["u", -1];
      return { key: block.key, name: block.name, domain: block.domain,
        status: BLOCK_STATUS[code] || "unknown", why: word(why) || "" };
    }),
    parameters: rows,
  };
}

/* --------------------------------------------------------------- rendering */

const STATUS_LABEL = {
  mapped: "mapped",
  absent: "not implemented",
  unknown: "unknown",       /* the value cell prints the NULL; saying it twice is noise */
  "not-applicable": "n/a",
  "undefined-in-profile": "open in draft",
  runtime: "per-device · not scored",
};

const ACCESS_LABEL = { aes70: "AES70 control point", local: "local control only", "read-only": "reported value" };

function parameterRow(parameter) {
  const row = element("div", "x230row s-" + parameter.status);

  const head = element("div", "x230head");
  head.appendChild(element("span", "x230name", parameter.profile_name));
  head.appendChild(element("span", "x230st", STATUS_LABEL[parameter.status] || parameter.status));
  row.appendChild(head);

  if (parameter.values.length) {
    const valueCell = element("div", "x230val");
    parameter.values.forEach((line) => valueCell.appendChild(element("div", null, line)));
    row.appendChild(valueCell);
  } else if (parameter.value != null) {
    row.appendChild(element("div", "x230val", parameter.value));
  } else {
    row.appendChild(element("div", "x230val nul", parameter.status === "unknown" ? "NULL" : "—"));
  }

  const bind = [parameter.oca_class, parameter.role_name, (parameter.property || []).join(" / ")].filter(Boolean).join(" · ");
  if (bind) row.appendChild(element("div", "x230bind", bind));
  if (parameter.access) row.appendChild(element("div", "x230acc", ACCESS_LABEL[parameter.access] || parameter.access));
  if (parameter.why) row.appendChild(element("div", "x230why", parameter.why));
  if (parameter.evidence.length) {
    row.title = parameter.evidence.map((evidence) => evidence.path + " = " + evidence.value).join("\n");
  }
  return row;
}

function meter(coverage) {
  const bar = element("div", "x230meter");
  const parts = [
    ["mapped", coverage.mapped], ["absent", coverage.absent], ["unknown", coverage.unknown],
    ["undefined-in-profile", coverage.undefined_in_profile], ["runtime", coverage.runtime],
    ["not-applicable", coverage.not_applicable],
  ];
  for (const [key, count] of parts) {
    if (!count) continue;
    const segment = element("b", "s-" + key);
    segment.style.width = ((count / coverage.total) * 100).toFixed(2) + "%";
    segment.title = count + " " + (STATUS_LABEL[key] || key);
    bar.appendChild(segment);
  }
  return bar;
}

/* The detail-pane section. Returns immediately with a placeholder and fills in
   once the profile lands, so the caller stays synchronous. */
export function x230Section(record) {
  const host = element("section", "block x230");
  host.appendChild(element("h3", null, "AES-X230 profile"));
  const body = element("div");
  body.appendChild(element("div", "sub", "Reading the profile…"));
  host.appendChild(body);

  ensureX230()
    .then(() => {
      const report = expand(record);
      body.innerHTML = "";
      body.appendChild(report
        ? buildReport(report)
        : element("div", "sub", "This record carries no X230 reading — rebuild with docs/build_data.py."));
    })
    .catch((error) => {
      body.innerHTML = "";
      const slot = element("div", "sub");
      body.appendChild(slot);
      if (!problemInto(slot, error, { subject: "data/x230.json" })) slot.textContent = "Could not load data/x230.json — " + error.message;
    });

  return host;
}

function buildReport(report) {
  const wrap = element("div", "x230rep");
  const coverage = report.coverage;

  const score = element("div", "x230score");
  score.appendChild(element("b", null, coverage.mapped_pct == null ? "—" : coverage.mapped_pct + "%"));
  score.appendChild(element("span", null, coverage.mapped + " of " + coverage.applicable + " applicable parameters"));
  wrap.appendChild(score);

  wrap.appendChild(meter(coverage));
  wrap.appendChild(element("div", "x230sum",
    [coverage.unknown + " null", coverage.absent + " not implemented",
      coverage.not_applicable + " out of scope", coverage.undefined_in_profile + " open in the draft",
      coverage.runtime ? coverage.runtime + " per-device, not scored" : null]
      .filter(Boolean).join(" · ")));
  wrap.appendChild(element("div", "x230note", report.control.note));

  const chips = element("div", "badges");
  for (const block of report.blocks) {
    const chip = element("span", "tag x230blk b-" + block.status, block.name);
    chip.title = block.why;
    chips.appendChild(chip);
  }
  wrap.appendChild(chips);

  /* Out-of-scope parameters are the majority for an analog microphone, and
     listing thirty greyed rows would bury the six that carry data. */
  const live = report.parameters.filter((parameter) => parameter.status !== "not-applicable");
  const dead = report.parameters.filter((parameter) => parameter.status === "not-applicable");

  const byBlock = new Map();
  for (const parameter of live) {
    const key = parameter.block || (parameter.section === "rf" ? "radio" : "unplaced");
    if (!byBlock.has(key)) byBlock.set(key, []);
    byBlock.get(key).push(parameter);
  }
  const blockName = new Map(report.blocks.map((block) => [block.key, block.name]));
  for (const [key, rows] of byBlock) {
    wrap.appendChild(element("div", "x230grp",
      blockName.get(key) || (key === "radio" ? "Radio" : "Unplaced in the draft")));
    rows.forEach((parameter) => wrap.appendChild(parameterRow(parameter)));
  }

  if (dead.length) {
    const details = element("details", "x230na");
    details.appendChild(element("summary", null, dead.length + " parameters out of scope for this device"));
    dead.forEach((parameter) => details.appendChild(parameterRow(parameter)));
    wrap.appendChild(details);
  }
  return wrap;
}
