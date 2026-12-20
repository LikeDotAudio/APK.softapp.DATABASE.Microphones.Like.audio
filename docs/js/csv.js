/* Full-dataset CSV (Comma-Separated Values) export.
 *
 * The columns are configuration (data/config.json -> csvColumns), not code: each entry
 * is a label plus a dotted path into a microphone record, with a handful of
 * `kind`s for the shapes a path alone can't reach. Adding a column is an edit
 * to docs/vocabulary.py. */

import { currentConfiguration } from "./config.js";
import { dig, element } from "./dom.js";
import { loadBrand } from "./data.js";
import { hashFor } from "./hash.js";
import { state } from "./state.js";

export function csvCell(value) {
  const text = Array.isArray(value)
    ? value.filter((item) => item != null && item !== "").join("; ")
    : value == null ? "" : typeof value === "boolean" ? (value ? "yes" : "no") : String(value);
  return /[",\r\n]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
}

/* Per-pattern figures are prefixed with the pattern name when a microphone has more
   than one, so a multipattern record keeps all its numbers in a single row. */
function perPattern(microphone, valueOf) {
  const rows = dig(microphone, "specifications.pickup_patterns") || [];
  return rows
    .map((pattern) => {
      const value = valueOf(pattern);
      return value == null || value === "" ? null : (rows.length > 1 ? pattern.pattern + ": " + value : String(value));
    })
    .filter(Boolean);
}

export function csvValue(column, microphone, row) {
  switch (column.kind) {
    case "link":
      return location.origin + location.pathname + hashFor(row.brandSlug, row.slug);
    case "bool":
      return !!dig(microphone, column.path);
    case "list": {
      const list = dig(microphone, column.path) || [];
      return list.map((item) => (column.field ? item && item[column.field] : item));
    }
    case "perPattern":
      return perPattern(microphone, (pattern) => pattern[column.field]);
    case "freqPerPattern":
      return perPattern(microphone, (pattern) => {
        const frequencyResponse = pattern.frequency_response || {};
        return frequencyResponse.low_hz != null && frequencyResponse.high_hz != null ? frequencyResponse.low_hz + "–" + frequencyResponse.high_hz : frequencyResponse.raw;
      });
    default:
      return dig(microphone, column.path);
  }
}

/* The index rows a caller passes in are deliberately thin, so a full export
   pulls the per-brand detail files for whatever is on screen first. */
export async function exportCsv(rows, button) {
  const columns = currentConfiguration().csvColumns;
  const slugs = [...new Set(rows.map((row) => row.brandSlug))];
  const label = button && button.textContent;
  if (button) button.disabled = true;
  const missed = [];
  let lastError = null;
  try {
    for (let start = 0; start < slugs.length; start += 12) {
      if (button) {
        button.textContent = "Loading " + Math.min(start + 12, slugs.length) + "/" + slugs.length + "…";
      }
      await Promise.all(slugs.slice(start, start + 12).map((brandSlug) => loadBrand(brandSlug).catch((error) => { missed.push(brandSlug); lastError = error; return null; })));
    }
    if (button) button.textContent = "Building CSV…";

    const lines = [columns.map((column) => csvCell(column.label)).join(",")];
    for (const row of rows) {
      const microphone = (state.brandData.get(row.brandSlug) || {})[row.slug];
      lines.push(columns.map((column) => csvCell(microphone ? csvValue(column, microphone, row) : "")).join(","));
    }

    const blob = new Blob(["﻿" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
    const anchor = element("a");
    anchor.href = URL.createObjectURL(blob);
    anchor.download = "microphones-" + rows.length + ".csv";
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(anchor.href), 5000);
    // A brand file that did not load leaves its rows blank in the CSV: say which, not nothing.
    if (missed.length && window.APKSoftapp) window.APKSoftapp.showProblem(lastError, {
      subject: "CSV export",
      detail: missed.length + " brand file(s) did not load (" + missed.slice(0, 6).join(", ") + (missed.length > 6 ? "…" : "") + "); their rows are blank in the CSV.",
      fix: ["Export again once the data files load; rebuild them with python3 docs/build_data.py if they are missing."],
      onRetry: () => exportCsv(rows, button),
    });
  } finally {
    if (button) { button.textContent = label; button.disabled = false; }
  }
}
