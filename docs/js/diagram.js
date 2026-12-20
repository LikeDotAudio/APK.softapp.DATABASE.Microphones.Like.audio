/* Draws a signal chain as inline SVG (Scalable Vector Graphics), in the manner of the AES (Audio Engineering Society) X230
 * typical-block-diagram sheets: boxes left to right, arrows between them, feeds
 * arriving from below, and a terminal label where the signal leaves.
 *
 * Nothing here decides what a microphone contains — chain.js does that from the
 * record. This module only lays out and paints what it is handed, which is why
 * the drawing under one microphone differs from the next. */

import { currentConfiguration } from "./config.js";
import { element } from "./dom.js";

const SVG_NAMESPACE = "http://www.w3.org/2000/svg";

const svgElement = (tag, attributes) => {
  const node = document.createElementNS(SVG_NAMESPACE, tag);
  for (const name in attributes) node.setAttribute(name, attributes[name]);
  return node;
};

/* Geometry. Blocks are sized from their captions so nothing overflows. */
const PAD = 14;          // canvas margin
const BOX_HEIGHT = 78;
const GAP = 34;          // arrow length between blocks
const CHAR = 5.6;        // approximate advance of the caption font
const MINIMUM_WIDTH = 76;
const TITLE_HEIGHT = 15;
const FEED_DROP = 62;
const ROW_GAP = 26;      // between parallel signal paths
const SUB_GAP = 12;      // between the diaphragms stacked in one column

const flowColor = (flow) => {
  const flowEntry = (currentConfiguration().chainFlows || []).find((candidate) => candidate.key === flow);
  return flowEntry ? flowEntry.css : "var(--muted)";
};

function boxWidth(block) {
  const longest = Math.max(
    block.label.length,
    ...(block.lines.length ? block.lines.map((line) => String(line).length) : [0]));
  return Math.max(MINIMUM_WIDTH, Math.round(longest * CHAR) + 22);
}

/* One block: the outline plus its captions. */
function drawBlock(group, block, left, top) {
  const width = block.drawnWidth;
  const centreHorizontal = left + width / 2;
  const stroke = flowColor(block.flow);

  if (block.shape === "circle") {
    const radius = Math.min(width, BOX_HEIGHT) / 2;
    group.appendChild(svgElement("ellipse", {
      cx: centreHorizontal, cy: top + BOX_HEIGHT / 2, rx: width / 2, ry: radius,
      class: "dg-shape", style: "stroke:" + stroke,
    }));
  } else if (block.shape === "triangle") {
    group.appendChild(svgElement("path", {
      d: `M${left} ${top} L${left + width} ${top + BOX_HEIGHT / 2} L${left} ${top + BOX_HEIGHT} Z`,
      class: "dg-shape", style: "stroke:" + stroke,
    }));
  } else if (block.shape === "antenna") {
    group.appendChild(svgElement("rect", {
      x: left, y: top, width: width, height: BOX_HEIGHT, rx: 4, class: "dg-shape", style: "stroke:" + stroke,
    }));
    group.appendChild(svgElement("path", {
      d: `M${centreHorizontal} ${top - 2} l-7 -11 M${centreHorizontal} ${top - 2} l7 -11 M${centreHorizontal} ${top - 2} l0 -13`,
      class: "dg-ant", style: "stroke:" + stroke,
    }));
  } else {
    group.appendChild(svgElement("rect", {
      x: left, y: top, width: width, height: BOX_HEIGHT, rx: 4, class: "dg-shape", style: "stroke:" + stroke,
    }));
  }

  const labelLeft = block.shape === "triangle" ? left + width * 0.38 : centreHorizontal;
  const title = svgElement("text", { x: labelLeft, y: top + 20, class: "dg-title" });
  title.textContent = block.label;
  group.appendChild(title);

  block.lines.slice(0, 3).forEach((line, lineIndex) => {
    const caption = svgElement("text", {
      x: labelLeft,
      y: top + 20 + TITLE_HEIGHT + lineIndex * 13,
      class: "dg-cap" + (block.muted ? " dg-muted" : ""),
    });
    caption.textContent = String(line);
    group.appendChild(caption);
  });
}

function drawArrow(group, fromHorizontal, fromVertical, toHorizontal, flow, toVertical) {
  const color = flowColor(flow);
  const end = toVertical == null ? fromVertical : toVertical;
  group.appendChild(svgElement("path", {
    d: `M${fromHorizontal} ${fromVertical} L${toHorizontal - 7} ${end}`, class: "dg-line", style: "stroke:" + color,
  }));
  group.appendChild(svgElement("path", {
    d: `M${toHorizontal} ${end} l-8 -4.5 l0 9 Z`, class: "dg-head", style: "fill:" + color,
  }));
}

/* Wire one column of blocks to the next. Equal counts run straight across;
   anything else meets on a vertical bus in the gap, which is how two
   diaphragms reach one matrix and two channels reach one connector. */
function connect(group, from, to, fromHorizontal, toHorizontal, flow) {
  if (!from.length || !to.length) return;
  if (from.length === to.length) {
    from.forEach((source, sourceIndex) => drawArrow(group, fromHorizontal, source.centreVertical, toHorizontal, flow, to[sourceIndex].centreVertical));
    return;
  }
  const color = flowColor(flow);
  const busHorizontal = fromHorizontal + (toHorizontal - fromHorizontal) / 2;
  const verticals = [...from, ...to].map((point) => point.centreVertical);
  for (const source of from) {
    group.appendChild(svgElement("path", {
      d: `M${fromHorizontal} ${source.centreVertical} L${busHorizontal} ${source.centreVertical}`, class: "dg-line", style: "stroke:" + color,
    }));
  }
  group.appendChild(svgElement("path", {
    d: `M${busHorizontal} ${Math.min(...verticals)} L${busHorizontal} ${Math.max(...verticals)}`,
    class: "dg-line", style: "stroke:" + color,
  }));
  for (const target of to) drawArrow(group, busHorizontal, target.centreVertical, toHorizontal, flow);
}

/* Rows are parallel signal paths (a stereo pair), cells are the blocks stacked
   inside one column of one row (the two diaphragms of a dual capsule). A microphone
   with neither is one row of one-block cells, which is the ordinary drawing. */
function rowsOf(chain, body) {
  const split = chain.split;
  const channels = split && split.channels;
  const elements = split && split.elements;
  const inChannel = channels ? new Set(channels.keys) : null;
  const paths = channels ? body.filter((block) => inChannel.has(block.key)) : body;
  const cellOf = (block) => (elements && elements.keys.includes(block.key)
    ? elements.labels.map((label) => ({ ...block, label }))
    : [block]);

  return {
    rows: (channels ? channels.labels : [null]).map((label) => ({ label, cells: paths.map(cellOf) })),
    tail: channels ? body.filter((block) => !inChannel.has(block.key)) : [],
  };
}

export function drawDiagram(chain) {
  const blocks = chain.blocks.map((block) => ({ ...block, drawnWidth: boxWidth(block) }));
  const terminal = blocks.length && blocks[blocks.length - 1].terminal
    ? blocks[blocks.length - 1] : null;
  const body = terminal ? blocks.slice(0, -1) : blocks;
  const { rows, tail } = rowsOf(chain, body);

  const top = PAD + (blocks.some((block) => block.shape === "antenna") ? 18 : 0);
  const labelWidth = rows[0].label ? Math.max(...rows.map((row) => row.label.length)) * 6.4 + 14 : 0;

  /* Vertical: a cell is as tall as its stack, a row as tall as its tallest
     cell, and every cell is centred on its row. */
  const cellHeight = (cell) => cell.length * BOX_HEIGHT + (cell.length - 1) * SUB_GAP;
  const rowHeights = rows.map((row) => Math.max(BOX_HEIGHT, ...row.cells.map(cellHeight)));
  const rowTop = [];
  rowHeights.reduce((runningTop, rowHeight, rowIndex) => { rowTop[rowIndex] = runningTop; return runningTop + rowHeight + ROW_GAP; }, top);
  const stackBottom = rowTop[rows.length - 1] + rowHeights[rows.length - 1];
  const middleVertical = (top + stackBottom) / 2;

  /* Horizontal: one column per stage, wide enough for the widest block in it. */
  const columnCount = rows[0].cells.length;
  const columnWidths = [];
  for (let column = 0; column < columnCount; column++) {
    columnWidths[column] = Math.max(...rows.map((row) => Math.max(...row.cells[column].map((block) => block.drawnWidth))));
  }
  const columnLefts = [];
  let cursor = PAD + labelWidth;
  for (let column = 0; column < columnCount; column++) { columnLefts.push(cursor); cursor += columnWidths[column] + GAP; }
  const tailLefts = [];
  for (const block of tail) { tailLefts.push(cursor); cursor += block.drawnWidth + GAP; }

  const terminalWidth = terminal ? Math.max(70, terminal.label.length * 6.4 + 10) : 0;
  const width = cursor - GAP + (terminal ? GAP + terminalWidth : 0) + PAD;
  const height = stackBottom + (chain.feeds.length ? FEED_DROP + 34 : 0) + PAD;

  const svg = svgElement("svg", {
    class: "dg", viewBox: `0 0 ${width} ${height}`,
    width, height, role: "img",
    // A pane narrower than the drawing scales it down instead of scrolling —
    // but only so far. Below about three quarters the captions stop being
    // legible, so past that the wrapper takes over and scrolls.
    style: `min-width:${Math.round(width * 0.74)}px`,
    // Left-align when the canvas is narrower than the pane, rather than
    // floating the chain in the middle of an empty box.
    preserveAspectRatio: "xMinYMid meet",
    "aria-label": (rows[0].label ? rows.map((row) => row.label).join(" and ") + ": " : "") +
      chain.blocks.map((block) => block.label).join(" → "),
  });

  const group = svgElement("g", {});
  svg.appendChild(group);

  /* Draw every row, remembering where each block landed so the wiring — and
     the feeds below — can find them again. */
  const placed = [];               // {key, flow, centreHorizontal, centreVertical, top, bottom, right}
  const columnEnds = [];           // the last cell of each row, for the join
  rows.forEach((row, rowIndex) => {
    const mid = rowTop[rowIndex] + rowHeights[rowIndex] / 2;
    if (row.label) {
      const rowLabel = svgElement("text", { x: PAD, y: mid + 4, class: "dg-row" });
      rowLabel.textContent = row.label;
      group.appendChild(rowLabel);
    }

    const drawnCells = row.cells.map((cell, column) => {
      const stackTop = mid - cellHeight(cell) / 2;
      return cell.map((block, stackIndex) => {
        const blockTop = stackTop + stackIndex * (BOX_HEIGHT + SUB_GAP);
        drawBlock(group, block, columnLefts[column], blockTop);
        const spot = {
          key: block.key, flow: block.flow, centreHorizontal: columnLefts[column] + block.drawnWidth / 2, centreVertical: blockTop + BOX_HEIGHT / 2,
          top: blockTop, bottom: blockTop + BOX_HEIGHT, right: columnLefts[column] + block.drawnWidth,
        };
        placed.push(spot);
        return spot;
      });
    });

    drawnCells.forEach((cell, column) => {
      if (column) connect(group, drawnCells[column - 1], cell, columnLefts[column] - GAP, columnLefts[column], row.cells[column - 1][0].flow);
    });
    columnEnds.push(...drawnCells[drawnCells.length - 1]);
  });

  /* Past the split the paths share one line of blocks down the middle. */
  let last = columnEnds;
  tail.forEach((block, tailIndex) => {
    const blockTop = middleVertical - BOX_HEIGHT / 2;
    drawBlock(group, block, tailLefts[tailIndex], blockTop);
    const spot = {
      key: block.key, flow: block.flow, centreHorizontal: tailLefts[tailIndex] + block.drawnWidth / 2, centreVertical: middleVertical,
      top: blockTop, bottom: blockTop + BOX_HEIGHT, right: tailLefts[tailIndex] + block.drawnWidth,
    };
    placed.push(spot);
    connect(group, last, [spot], tailLefts[tailIndex] - GAP, tailLefts[tailIndex], last[0].flow);
    last = [spot];
  });

  if (terminal) {
    const terminalLeft = cursor - GAP + GAP;
    connect(group, last, [{ centreVertical: middleVertical }], cursor - GAP, terminalLeft, terminal.flow);
    const terminalLabel = svgElement("text", { x: terminalLeft + 6, y: middleVertical + 4, class: "dg-term" });
    terminalLabel.textContent = terminal.label;
    group.appendChild(terminalLabel);
    if (terminal.lines.length) {
      const terminalCaption = svgElement("text", { x: terminalLeft + 6, y: middleVertical + 18, class: "dg-cap dg-left" });
      terminalCaption.textContent = String(terminal.lines[0]);
      group.appendChild(terminalCaption);
    }
  }

  /* Feeds run along a rail under the drawing and turn up into their target.
     A stereo microphone has two preamps, so the riser carries on through the stack
     and arrives at each of them rather than picking one. */
  chain.feeds.forEach((feed, feedIndex) => {
    const targets = placed.filter((spot) => spot.key === feed.into).sort((first, second) => second.centreVertical - first.centreVertical);
    if (!targets.length) return;
    const riserHorizontal = targets[0].centreHorizontal;
    const railVertical = stackBottom + FEED_DROP - feedIndex * 22;
    const color = flowColor(feed.flow);
    const label = feed.label + (feed.lines.length ? " · " + feed.lines.join(" · ") : "");

    const feedLabel = svgElement("text", { x: PAD, y: railVertical + 4, class: "dg-feed", style: "fill:" + color });
    feedLabel.textContent = label;
    group.appendChild(feedLabel);

    const railStart = PAD + label.length * CHAR + 10;
    group.appendChild(svgElement("path", {
      d: `M${railStart} ${railVertical} L${riserHorizontal} ${railVertical} L${riserHorizontal} ${targets[0].bottom + 8}`,
      class: "dg-line dg-dash", style: "stroke:" + color,
    }));
    targets.forEach((target, targetIndex) => {
      group.appendChild(svgElement("path", {
        d: `M${target.centreHorizontal} ${target.bottom} l-4.5 8 l9 0 Z`,
        class: "dg-head", style: "fill:" + color,
      }));
      const above = targets[targetIndex + 1];
      if (above) {
        group.appendChild(svgElement("path", {
          d: `M${target.centreHorizontal} ${target.top} L${target.centreHorizontal} ${above.bottom + 8}`,
          class: "dg-line dg-dash", style: "stroke:" + color,
        }));
      }
    });
  });

  const wrap = element("div", "dgwrap");
  wrap.appendChild(svg);
  return wrap;
}

/* The legend: only the flows this particular drawing actually uses. */
export function drawLegend(chain) {
  const used = new Set([
    ...chain.blocks.map((block) => block.flow),
    ...chain.feeds.map((feed) => feed.flow),
  ]);
  const legend = element("div", "dglegend");
  for (const flowEntry of currentConfiguration().chainFlows || []) {
    if (!used.has(flowEntry.key)) continue;
    const item = element("span");
    const swatch = element("i");
    swatch.style.background = flowEntry.css;
    item.append(swatch, document.createTextNode(flowEntry.label));
    legend.appendChild(item);
  }
  return legend;
}

/* Everything the drawing was built from, block by block. This is the point of
   the exercise: no box appears that can't be pointed back at a field. */
export function drawDetails(chain) {
  const table = element("table", "dgdetail");
  const head = element("tr");
  ["Block", "Shown", "From"].forEach((heading) => head.appendChild(element("th", null, heading)));
  table.appendChild(head);

  const rows = [...chain.blocks, ...((chain.split && chain.split.notes) || []), ...chain.feeds];
  for (const entry of rows) {
    const detail = entry.detail.length ? entry.detail : [["—", "—"]];
    detail.forEach(([field, value], fieldIndex) => {
      const tableRow = element("tr");
      if (fieldIndex === 0) {
        const blockCell = element("td", "dgb", entry.label);
        blockCell.rowSpan = detail.length;
        tableRow.appendChild(blockCell);
        const shown = element("td", "dgs", entry.lines.join(" / ") || "—");
        shown.rowSpan = detail.length;
        tableRow.appendChild(shown);
      }
      const sourceCell = element("td", "dgf");
      sourceCell.appendChild(element("code", null, field));
      if (value != null && value !== field) {
        sourceCell.appendChild(document.createTextNode("  "));
        sourceCell.appendChild(element("span", "dgv", String(value)));
      }
      tableRow.appendChild(sourceCell);
      table.appendChild(tableRow);
    });
  }

  const wrap = element("div", "tablewrap");
  wrap.appendChild(table);
  return wrap;
}
