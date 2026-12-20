/* The sortable table under the statistics charts. Columns, type options and
 * pattern options all come from config.json. */

import { cap, element, money } from "./dom.js";
import { currentConfiguration, patternDisplay, usable } from "./config.js";
import { allModels } from "./data.js";
import { countBy } from "./charts.js";
import { exportCsv } from "./csv.js";
import { go } from "./hash.js";
import { patterns, patternByKey } from "./patterns.js";
import { typePass, typesOf } from "./filters.js";

const PAGE_ROWS = 250;

const explorer = {
  query: "", type: "all", status: "all", pattern: "all",
  sort: "brand", direction: 1, limit: PAGE_ROWS,
};

const showPatterns = (list) => (list || []).map(patternDisplay).join(", ") || "—";

const typeColor = (transducerType) => (currentConfiguration().typeColors || {})[transducerType || "unknown"] || "var(--faint)";

export function explorerRows() {
  const query = explorer.query.toLowerCase();
  const pattern = explorer.pattern === "all" ? null : patternByKey(explorer.pattern);
  const rows = allModels().filter((row) => {
    if (!typePass(row, explorer.type)) return false;
    if (explorer.status !== "all" && row.avail !== explorer.status) return false;
    if (pattern && !(pattern.multi ? row.multi : (row.patterns || []).some((name) => pattern.match.includes(name)))) return false;
    if (query && !((row.brand + " " + row.model + " " + (row.subtitle || "")).toLowerCase().includes(query))) return false;
    return true;
  });
  const sortKey = explorer.sort, direction = explorer.direction;
  rows.sort((first, second) => {
    let firstValue = first[sortKey], secondValue = second[sortKey];
    if (sortKey === "patterns") { firstValue = (firstValue || []).length; secondValue = (secondValue || []).length; }
    if (firstValue == null && secondValue == null) return 0;
    if (firstValue == null) return 1;              // blanks always sink
    if (secondValue == null) return -1;
    const comparison = typeof firstValue === "number"
      ? firstValue - secondValue
      : String(firstValue).localeCompare(String(secondValue), undefined, { numeric: true });
    return comparison * direction || String(first.model).localeCompare(String(second.model), undefined, { numeric: true });
  });
  return rows;
}

export function buildExplorer() {
  const columns = currentConfiguration().explorerColumns;
  const box = element("div");
  const bar = element("div", "expbar");

  const searchInput = element("input");
  searchInput.type = "search";
  searchInput.placeholder = "Filter brand, model or subtitle…";
  searchInput.value = explorer.query;
  searchInput.addEventListener("input", () => {
    explorer.query = searchInput.value.trim();
    explorer.limit = PAGE_ROWS;
    refresh();
  });

  const makeSelect = (choices, current, on) => {
    const select = element("select");
    choices.forEach(([value, label]) => {
      const option = element("option", null, label);
      option.value = value;
      if (value === current) option.selected = true;
      select.appendChild(option);
    });
    select.addEventListener("change", () => { on(select.value); explorer.limit = PAGE_ROWS; refresh(); });
    return select;
  };

  /* Counted over every type a row answers to, which is what the filter below
     matches — so a kit of condensers and dynamics is in both tallies. */
  const typeChoices = [["all", "All types"]].concat(
    countBy(allModels(), typesOf).map(([transducerType, count]) => [transducerType, cap(transducerType) + " (" + count + ")"]));
  const patternChoices = [["all", "All patterns"]].concat(
    patterns().map((pattern) => [pattern.key, pattern.label.replace(/ \(.*\)$/, "")]));
  const statusChoices = usable(currentConfiguration().availability).map((availability) => [availability.key, availability.label]);

  bar.append(
    searchInput,
    makeSelect(typeChoices, explorer.type, (value) => { explorer.type = value; }),
    makeSelect(patternChoices, explorer.pattern, (value) => { explorer.pattern = value; }),
    makeSelect(statusChoices, explorer.status, (value) => { explorer.status = value; }),
  );

  const count = element("span", "note");
  count.style.cssText = "font-size:12px;color:var(--muted)";
  bar.appendChild(count);
  bar.appendChild(element("div", "grow"));

  const csv = element("button", "iconbtn", "Download CSV");
  csv.addEventListener("click", () => exportCsv(explorerRows(), csv));
  bar.appendChild(csv);

  const wrap = element("div", "tablewrap");
  const table = element("table", "data");
  const thead = element("thead");
  const headerRow = element("tr");
  for (const column of columns) {
    const headerCell = element("th", null, column.label);
    headerCell.addEventListener("click", () => {
      if (explorer.sort === column.key) explorer.direction = -explorer.direction;
      else { explorer.sort = column.key; explorer.direction = 1; }
      refresh();
    });
    headerRow.appendChild(headerCell);
  }
  thead.appendChild(headerRow);
  const tbody = element("tbody");
  table.append(thead, tbody);
  wrap.appendChild(table);

  const more = element("div", "more");
  box.append(bar, wrap, more);

  /* One cell, rendered according to what the column says it is. */
  function cell(column, row) {
    if (column.key === "model") {
      const tableCell = element("td", "wrap");
      tableCell.appendChild(element("strong", null, row.model || row.slug));
      if (row.subtitle) {
        tableCell.appendChild(document.createElement("br"));
        const small = element("small", null, row.subtitle);
        small.style.color = "var(--faint)";
        tableCell.appendChild(small);
      }
      return tableCell;
    }
    if (column.key === "type") {
      const tableCell = element("td");
      const swatch = element("span", "swatch");
      swatch.style.background = typeColor(row.type);
      tableCell.append(swatch, document.createTextNode(cap(row.type || "unknown")));
      return tableCell;
    }
    if (column.patternNames) return element("td", "wrap", showPatterns(row.patterns));
    if (column.num) {
      const value = row[column.key];
      return element("td", "num", value == null ? "—" : (column.key === "msrp" ? money(value) : String(value)));
    }
    return element("td", null, cap(row[column.key]) || "—");
  }

  function refresh() {
    const rows = explorerRows();
    count.textContent = rows.length.toLocaleString() + " of " +
      allModels().length.toLocaleString() + " models";
    [...headerRow.children].forEach((headerCell, columnIndex) => {
      headerCell.textContent = columns[columnIndex].label;
      if (explorer.sort === columns[columnIndex].key) {
        headerCell.appendChild(element("span", "ind", explorer.direction > 0 ? " ▲" : " ▼"));
      }
    });

    tbody.innerHTML = "";
    const shown = rows.slice(0, explorer.limit);
    const fragment = document.createDocumentFragment();
    for (const row of shown) {
      const tableRow = element("tr");
      for (const column of columns) tableRow.appendChild(cell(column, row));
      tableRow.addEventListener("click", () => go(row.brandSlug, row.slug));
      fragment.appendChild(tableRow);
    }
    tbody.appendChild(fragment);

    more.innerHTML = "";
    if (rows.length > shown.length) {
      const button = element("button", "iconbtn",
        "Show " + Math.min(PAGE_ROWS, rows.length - shown.length) + " more (" +
        shown.length.toLocaleString() + " of " + rows.length.toLocaleString() + " shown)");
      button.addEventListener("click", () => { explorer.limit += PAGE_ROWS; refresh(); });
      more.appendChild(button);
    }
  }

  refresh();
  return box;
}
