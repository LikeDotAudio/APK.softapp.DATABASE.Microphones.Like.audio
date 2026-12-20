/* Turning a record into a signal chain.
 *
 * The blocks and their order are configuration (vocabulary.MICROPHONE_CHAIN / RF_CHAIN); this
 * module holds the extractors those blocks name. An extractor reads one record
 * and returns:
 *
 *   { lines:  captions to draw inside the block
 *     detail: [[field, value], …] — the record fields it actually read }
 *
 * `detail` is what the table under the drawing lists, so every box on screen
 * can be traced back to the data that put it there. Returning null means the
 * block has nothing to show and an optional block is dropped, which is what
 * makes each drawing specific: a microphone with no pad gets no attenuator. */

import { currentConfiguration } from "./config.js";
import { cap, formatNumber } from "./dom.js";

const first = (value) => (Array.isArray(value) ? value[0] : value);
const clean = (text) => (text == null || text === "" || text === "n/a" ? null : String(text));

/* Tags carry the construction details the specification tables don't: tube types,
   transformer coupling, capsule lineage. */
const tagList = (microphone) =>
  (microphone.classification.tags || []).map((tag) => (typeof tag === "string" ? tag : tag.name));

const hasTag = (microphone, name) => tagList(microphone).includes(name);

/* Valve part numbers appear as bare tags — 12ax7, ef86, vf14, 6072… */
const TUBE_TAG = /^(\d{1,2}[a-z]{1,3}\d{0,2}[a-z]?|ef\d+|vf\d+|ac\d+|k\d+[a-z]?)$/i;
const KNOWN_NON_TUBE = new Set(["k47", "k67", "k87", "k48", "m7", "m8", "603s", "5840", "6072"]);

function tubeTypes(microphone) {
  return tagList(microphone).filter((tag) => TUBE_TAG.test(tag) && !KNOWN_NON_TUBE.has(tag.toLowerCase()));
}

/* ------------------------------------------------------- more than one path

   Two records in the corpus need more than a single row of boxes, and one
   needs both at once:

   - a stereo microphone is two capsules and two amplifier chains in one body, so it
     is drawn as two chains meeting at the connector;
   - a microphone offering omni *and* figure-8 cannot be doing it with one diaphragm.
     That pair is the signature of a dual-backplate capsule: two cardioid
     elements whose outputs are summed with variable polarity, which is the
     pattern matrix. Front and rear are drawn separately, feeding it.

   A multipattern stereo microphone — the C700S — is both, so each channel gets its
   own pair of diaphragms and its own matrix. */

/* Patterns that describe how a pair of capsules is being combined, not what
   one diaphragm hears. They belong to the array, so they are kept out of the
   element list and cited against the stereo split instead. */
const ARRAY_PATTERN = /stereo|blumlein|binaural|ambisonic|surround/i;

const patternsOf = (microphone) => (microphone.specifications.pickup_patterns || [])
  .map((patternRow) => patternRow.pattern_base || patternRow.pattern).filter(Boolean);

const unique = (list) => [...new Set(list)];

const elementPatterns = (microphone) => unique(patternsOf(microphone).filter((pattern) => !ARRAY_PATTERN.test(pattern)));

const arrayPatterns = (microphone) => unique(patternsOf(microphone).filter((pattern) => ARRAY_PATTERN.test(pattern)));

/* Omni and figure-8 from one capsule means two diaphragms — no single element
   does both. Three or more selectable patterns says the same thing the long
   way round, and catches the omni/cardioid/figure-8 classic. */
function dualDiaphragm(microphone) {
  const elementList = elementPatterns(microphone);
  const has = (re) => elementList.some((pattern) => re.test(pattern));
  return (has(/^omni/i) && has(/bidirectional|figure/i)) ||
    (microphone.classification.is_multipattern && elementList.length >= 3);
}

/* What splits this chain, if anything: channels across, diaphragms within. */
export function splitOf(microphone) {
  if (microphone.classification.kind === "rf") return null;
  const stereo = !!microphone.classification.is_stereo;
  const dual = dualDiaphragm(microphone);
  if (!stereo && !dual) return null;

  const modes = arrayPatterns(microphone);
  const elementList = elementPatterns(microphone);
  const split = { channels: null, elements: null, notes: [] };

  if (stereo) {
    /* Mid-side is the one array whose two paths are not a left and a right;
       calling them so would misname what the drawing shows. */
    const midSide = modes.some((mode) => /mid-side/i.test(mode));
    split.channels = midSide && modes.length === 1 ? "mid-side" : "stereo";
    split.notes.push({
      key: split.channels,
      detail: [["classification.is_stereo", "true"]].concat(
        modes.length ? [["specifications.pickup_patterns[].pattern", modes.join(", ")]] : []),
    });
  }
  if (dual) {
    split.elements = "dual";
    split.notes.push({
      key: "dual",
      detail: [
        ["specifications.pickup_patterns[].pattern", elementList.join(", ")],
        ["classification.is_multipattern", String(!!microphone.classification.is_multipattern)],
      ],
    });
  }
  return split;
}

/* ------------------------------------------------------------ microphone */

const EXTRACTORS = {
  transducer(microphone) {
    const classification = microphone.classification;
    const capsule = microphone.specifications.capsule || {};
    const split = splitOf(microphone);
    /* What one diaphragm hears. When the chain splits, the patterns belong to
       the blocks that make them — the matrix, or the stereo pair — so the
       capsule is left saying only what it is. */
    const patterns = split
      ? (split.elements ? [] : elementPatterns(microphone))
      : (microphone.specifications.pickup_patterns || []).map((patternRow) => patternRow.pattern).filter(Boolean);
    const lines = [cap(classification.transducer_type || "unknown")];
    const diameter = capsule.diaphragm_diameter_mm || capsule.capsule_diameter_mm;
    if (patterns.length) {
      lines.push(classification.is_multipattern && patterns.length > 1
        ? patterns.length + " patterns"
        : patterns[0]);
    }
    if (diameter) lines.push(formatNumber(diameter, " mm"));

    const detail = [["classification.transducer_type", classification.transducer_type]];
    if (patterns.length) detail.push(["specifications.pickup_patterns[].pattern", patterns.join(", ")]);
    if (capsule.diaphragm_diameter_mm) {
      detail.push(["specifications.capsule.diaphragm_diameter_mm", formatNumber(capsule.diaphragm_diameter_mm, " mm")]);
    } else if (capsule.capsule_diameter_mm) {
      detail.push(["specifications.capsule.capsule_diameter_mm", formatNumber(capsule.capsule_diameter_mm, " mm")]);
    }
    if (classification.form_factor) detail.push(["classification.form_factor", classification.form_factor]);
    return { lines, detail };
  },

  /* The network that turns two diaphragms into a chosen pattern. Only a microphone
     whose data implies a dual-backplate capsule gets one. */
  patternMatrix(microphone) {
    const split = splitOf(microphone);
    if (!split || !split.elements) return null;
    const elementList = elementPatterns(microphone);
    return {
      lines: elementList.length > 3 ? [elementList.length + " patterns"] : elementList,
      detail: elementList.map((pattern) => ["specifications.pickup_patterns[].pattern", pattern]),
    };
  },

  pads(microphone) {
    const pads = (microphone.specifications.pads || []).map((pad) => clean(pad.raw)).filter(Boolean);
    if (!pads.length) return null;
    return {
      lines: pads.slice(0, 3),
      detail: pads.map((pad) => ["specifications.pads[].raw", pad]),
    };
  },

  filters(microphone) {
    const filters = (microphone.specifications.filters || []).map((filter) => clean(filter.raw)).filter(Boolean);
    if (!filters.length) return null;
    return {
      lines: filters.slice(0, 3),
      detail: filters.map((filter) => ["specifications.filters[].raw", filter]),
    };
  },

  /* Ribbons and passive dynamics have no active stage; drawing one would be a
     lie, so the block drops out for them. */
  preamp(microphone) {
    const classification = microphone.classification;
    const power = microphone.specifications.power || {};
    const tubes = tubeTypes(microphone);
    const active = classification.is_tube || power.requires_phantom_power ||
      classification.transducer_type === "condenser" || power.has_battery_compartment;
    if (!active) return null;

    const lines = [];
    const detail = [];
    if (classification.is_tube) {
      lines.push("Tube");
      detail.push(["classification.is_tube", "true"]);
      if (tubes.length) {
        lines.push(tubes.join(", ").toUpperCase());
        detail.push(["classification.tags", tubes.join(", ")]);
      }
    } else {
      lines.push("FET / solid state");
      detail.push(["classification.transducer_type", classification.transducer_type]);
    }
    if (hasTag(microphone, "transformerless")) {
      lines.push("transformerless");
      detail.push(["classification.tags", "transformerless"]);
    }
    return { lines, detail };
  },

  output(microphone) {
    const lines = [];
    const detail = [];
    if (hasTag(microphone, "transformer-coupled")) {
      lines.push("Transformer");
      detail.push(["classification.tags", "transformer-coupled"]);
    } else if (hasTag(microphone, "transformerless")) {
      lines.push("Transformerless");
      detail.push(["classification.tags", "transformerless"]);
    }
    const impedance = microphone.specifications.impedance || {};
    if (impedance.ohms != null) {
      lines.push(formatNumber(impedance.ohms, " Ω"));
      detail.push(["specifications.impedance.ohms", formatNumber(impedance.ohms, " Ω")]);
    } else if (clean(impedance.raw)) {
      lines.push(impedance.raw);
      detail.push(["specifications.impedance.raw", impedance.raw]);
    }
    return lines.length ? { lines, detail } : null;
  },

  connector(microphone) {
    const interfaces = microphone.specifications.interfaces || [];
    if (!interfaces.length) {
      return { lines: ["unspecified"], detail: [["specifications.interfaces", "(none listed)"]] };
    }
    return {
      lines: interfaces.map((interfaceEntry) => interfaceEntry.connector + (interfaceEntry.count > 1 ? " ×" + interfaceEntry.count : "")),
      detail: interfaces.map((interfaceEntry) => ["specifications.interfaces[].raw", interfaceEntry.raw]),
    };
  },

  power(microphone) {
    const power = (microphone.specifications || {}).power || {};
    const lines = [];
    const detail = [];
    if (power.requires_phantom_power) {
      const voltages = (power.phantom_voltage_v || []).map((voltage) => voltage + "V").join(", ");
      lines.push("Phantom" + (voltages ? " " + voltages : ""));
      detail.push(["specifications.power.requires_phantom_power", "true"]);
      if (voltages) detail.push(["specifications.power.phantom_voltage_v", voltages]);
    }
    if (power.includes_tube_power_supply) {
      lines.push("Tube PSU");
      detail.push(["specifications.power.includes_tube_power_supply", "true"]);
    }
    if (power.has_battery_compartment) {
      lines.push("Battery" + (power.battery_type ? " · " + power.battery_type : ""));
      detail.push(["specifications.power.has_battery_compartment", "true"]);
      if (power.battery_type) detail.push(["specifications.power.battery_type", power.battery_type]);
    }
    return lines.length ? { lines, detail } : null;
  },

  /* -------------------------------------------------------------- wireless */

  rfTransducer() {
    /* The RF (Radio Frequency) dataset describes the radio, not the capsule feeding it. Saying so
       is more useful than inventing a transducer that isn't in the data. */
    return {
      lines: ["capsule", "not in dataset"],
      muted: true,
      detail: [["—", "the RF source describes the radio only"]],
    };
  },

  rfPreamp(record) {
    return {
      lines: ["gain stage"],
      muted: true,
      detail: [["—", "implied by the system class, not itemised in the source"]],
    };
  },

  rfAdc(record) {
    const presets = record.rf.presets || {};
    const lines = ["encode"];
    const detail = [];
    if (presets.max != null) {
      lines.push(presets.max.toLocaleString() + " presets");
      detail.push(["rf.presets.max", presets.max.toLocaleString()]);
      if (presets.min != null && presets.min !== presets.max) {
        detail.push(["rf.presets.min", presets.min.toLocaleString()]);
      }
    }
    return { lines, detail };
  },

  rfTransmitter(record) {
    const coverage = record.rf.coverage;
    const lines = [record.classification.bands.join("/") || "RF"];
    const detail = [["classification.bands", record.classification.bands.join(", ") || "—"]];
    if (coverage.start_mhz != null && coverage.end_mhz != null) {
      lines.push(coverage.start_mhz + "–" + coverage.end_mhz);
      detail.push(["rf.coverage.start_mhz", coverage.start_mhz + " MHz"]);
      detail.push(["rf.coverage.end_mhz", coverage.end_mhz + " MHz"]);
    }
    detail.push(["rf.range_count", String(record.rf.range_count)]);
    return { lines, detail };
  },

  rfAntenna(record) {
    const bands = record.classification.bands;
    return {
      lines: bands.length ? bands : ["RF"],
      detail: [["classification.bands", bands.join(", ") || "—"]],
    };
  },

  rfOut(record) {
    const coverage = record.rf.coverage;
    const lines = [];
    const detail = [];
    if (coverage.tunable_mhz != null) {
      lines.push(coverage.tunable_mhz + " MHz tunable");
      detail.push(["rf.coverage.tunable_mhz", coverage.tunable_mhz + " MHz"]);
    }
    if (coverage.span_mhz != null) detail.push(["rf.coverage.span_mhz", coverage.span_mhz + " MHz"]);
    return { lines: lines.length ? lines : ["RF out"], detail };
  },

  rfControl(record) {
    /* Coordination settings are the control surface this dataset does describe. */
    const seen = new Map();
    for (const rangeEntry of record.rf.ranges) {
      for (const key of ["bandwidth", "imd_3", "imd_3_tx_3rd", "imd_5"]) {
        const setting = rangeEntry[key];
        if (setting && setting.mode === "value") seen.set(key, setting.mhz);
      }
    }
    if (!seen.size) return null;
    return {
      lines: [...seen.keys()].map((key) => key.replace(/_/g, "")),
      detail: [...seen.entries()].map(([key, spacing]) => ["rf.ranges[]." + key, spacing + " MHz spacing"]),
    };
  },
};

/* Which chain a record uses, and the blocks that survive its data. */
export function buildChain(record) {
  const isRf = record.classification && record.classification.kind === "rf";
  const kind = isRf ? "rf" : "mic";
  const chainDefinition = isRf ? currentConfiguration().rfChain : currentConfiguration().micChain;
  const blocks = [];

  for (const blockDefinition of chainDefinition) {
    const extractor = EXTRACTORS[blockDefinition.source];
    const got = extractor ? extractor(record) : null;
    if (!got && blockDefinition.optional) continue;
    blocks.push({
      ...blockDefinition,
      shape: blockDefinition.shape || "box",
      flow: blockDefinition.flow || "audio",
      lines: got ? got.lines : [],
      muted: !!(got && got.muted),
      detail: got ? got.detail : [],
    });
  }

  const feeds = [];
  for (const feedDefinition of currentConfiguration().chainFeeds) {
    if (feedDefinition.kinds && !feedDefinition.kinds.includes(kind)) continue;
    if (!blocks.some((block) => block.key === feedDefinition.into)) continue;
    const extractor = EXTRACTORS[feedDefinition.source];
    const got = extractor ? extractor(record) : null;
    if (!got && feedDefinition.optional) continue;
    feeds.push({
      ...feedDefinition,
      flow: feedDefinition.flow || "control",
      lines: got ? got.lines : [],
      detail: got ? got.detail : [],
    });
  }

  return { kind, blocks, feeds, split: isRf ? null : splitFor(record, blocks) };
}

/* The split, resolved against the blocks that survived and the words config.json
   gives each case. `keys` names the blocks that exist once per path — for a
   stereo microphone that is the whole chain up to the connector the pair shares. */
function splitFor(microphone, blocks) {
  const found = splitOf(microphone);
  if (!found) return null;
  const words = (key) => (currentConfiguration().chainSplits || []).find((split) => split.key === key);
  const body = blocks.filter((block) => !block.terminal);
  if (!body.length) return null;          // nothing to run in parallel

  const channelWords = found.channels && words(found.channels);
  const elementWords = found.elements && words(found.elements);
  if (!channelWords && !elementWords) return null;

  return {
    channels: channelWords ? { ...channelWords, keys: body.map((block) => block.key) } : null,
    elements: elementWords ? { ...elementWords, keys: ["transducer"] } : null,
    notes: found.notes.map((note) => {
      const noteWords = words(note.key) || { label: note.key.toUpperCase(), labels: [] };
      return { label: noteWords.label, lines: [noteWords.labels.join(" / ")], detail: note.detail, flow: "audio" };
    }),
  };
}
