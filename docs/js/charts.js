/* Chart primitives for the statistics view: horizontal bars, stacked bars,
 * histograms, and the shared hover tooltip. No knowledge of microphones. */

import { $, element, escapeHtml } from "./dom.js";

export const countBy = (rows, keysOf) => {
  const counts = new Map();
  for (const row of rows) {
    for (const key of [].concat(keysOf(row))) {
      if (key == null) continue;
      counts.set(key, (counts.get(key) || 0) + 1);
    }
  }
  return [...counts.entries()].sort((first, second) => second[1] - first[1]);
};

export function median(numbers) {
  if (!numbers.length) return null;
  const sorted = numbers.slice().sort((first, second) => first - second);
  const middle = sorted.length >> 1;
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}
/* ------------------------------------------------------------ chart pieces */
export function tooltipFor(node, html) {
  node.addEventListener("mouseenter", () => {
    const tip = $("tip");
    tip.innerHTML = html;
    tip.hidden = false;
  });
  node.addEventListener("mousemove", (mouseEvent) => {
    const tip = $("tip");
    const pad = 14;
    const tipWidth = tip.offsetWidth, tipHeight = tip.offsetHeight;
    tip.style.left = Math.min(mouseEvent.clientX + pad, innerWidth - tipWidth - 8) + "px";
    tip.style.top = Math.max(8, mouseEvent.clientY - tipHeight - pad) + "px";
  });
  node.addEventListener("mouseleave", () => { $("tip").hidden = true; });
}

/* rows: [{label, value, css?, onClick?, tip?}] */
export function hbars(rows, options) {
  const { labelWidth = 122, total = null, max: largest = null } = options || {};
  const top = largest != null ? largest : Math.max(1, ...rows.map((row) => row.value));
  const box = element("div", "rows");
  box.style.setProperty("--labelw", labelWidth + "px");
  for (const row of rows) {
    const line = element("div", "row");
    const labelCell = element("div", "rl" + (row.onClick ? " link" : ""), row.label);
    labelCell.title = row.label;
    if (row.onClick) labelCell.addEventListener("click", row.onClick);

    const track = element("div", "track");
    const fill = element("b");
    fill.style.width = (row.value / top * 100).toFixed(2) + "%";
    fill.style.background = row.css || "var(--s1)";
    track.appendChild(fill);
    tooltipFor(track, row.tip || ("<b>" + escapeHtml(row.label) + "</b><br><span class='tv'>" +
      row.value.toLocaleString() + (total ? " · " + (row.value / total * 100).toFixed(1) + "%" : "") + "</span>"));

    const valueCell = element("div", "rv", row.value.toLocaleString());
    if (total) valueCell.appendChild(element("small", null, "  " + (row.value / total * 100).toFixed(1) + "%"));

    line.append(labelCell, track, valueCell);
    box.appendChild(line);
  }
  return box;
}

/* rows: [{label, parts:[{key,label,value,css}], total, onClick?}] */
export function stackedBars(rows, options) {
  const { labelWidth = 150 } = options || {};
  const top = Math.max(1, ...rows.map((row) => row.total));
  const box = element("div", "rows");
  box.style.setProperty("--labelw", labelWidth + "px");
  for (const row of rows) {
    const line = element("div", "row");
    const labelCell = element("div", "rl link", row.label);
    labelCell.title = row.label;
    if (row.onClick) labelCell.addEventListener("click", row.onClick);

    const track = element("div", "track");
    track.style.width = (row.total / top * 100).toFixed(2) + "%";
    for (const part of row.parts) {
      if (!part.value) continue;
      const segment = element("b");
      segment.style.flex = part.value + " 0 0";
      segment.style.background = part.css;
      tooltipFor(segment, "<b>" + escapeHtml(row.label) + "</b><br><span class='tv'>" + escapeHtml(part.label) + ": " +
        part.value + " of " + row.total + " · " + (part.value / row.total * 100).toFixed(0) + "%</span>");
      track.appendChild(segment);
    }
    const wrap = element("div");
    wrap.style.cssText = "display:flex";
    wrap.appendChild(track);

    line.append(labelCell, wrap, element("div", "rv", String(row.total)));
    box.appendChild(line);
  }
  return box;
}

/* bins: [{label, value}] */
export function histogram(bins) {
  const top = Math.max(1, ...bins.map((bin) => bin.value));
  const wrap = element("div");
  const plot = element("div", "hist");
  for (const bin of bins) {
    const column = element("div", "col");
    column.appendChild(element("em", null, bin.value.toLocaleString()));
    const bar = element("b");
    bar.style.height = (bin.value / top * 100).toFixed(1) + "%";
    column.appendChild(bar);
    tooltipFor(column, "<b>" + escapeHtml(bin.label) + "</b><br><span class='tv'>" + bin.value.toLocaleString() + " mics</span>");
    plot.appendChild(column);
  }
  const axis = element("div", "histx");
  bins.forEach((bin) => axis.appendChild(element("span", null, bin.label)));
  wrap.append(plot, axis);
  return wrap;
}

export function figure(title, note, body, wide) {
  const figureElement = element("figure", "fig" + (wide ? " wide" : ""));
  figureElement.appendChild(element("figcaption", null, title));
  if (note) figureElement.appendChild(element("div", "note", note));
  figureElement.appendChild(body);
  return figureElement;
}

export function legendFor(series) {
  const legend = element("div", "legend");
  for (const seriesEntry of series) {
    const item = element("span");
    const swatch = element("i");
    swatch.style.background = seriesEntry.css;
    item.append(swatch, document.createTextNode(seriesEntry.label));
    legend.appendChild(item);
  }
  return legend;
}

