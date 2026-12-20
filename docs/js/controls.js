/* The filter bar, built from config.json rather than written into the markup.
 *
 * index.html ships two empty rows; everything inside them — which transducer
 * chips exist, which form factors and price bands are offered, which sort
 * orders — comes from data/config.json, counted against the corpus. */

import { $, element, fillSelect } from "./dom.js";
import { currentConfiguration, usable } from "./config.js";
import { iconSvg } from "./polar.js";

function chip(attribute, key, label, count, icon, glyph) {
  const button = element("button", "chip");
  button.type = "button";
  button.dataset[attribute] = key;
  if (count != null) button.title = label + " · " + count.toLocaleString() + " microphones";
  else button.title = label;

  if (icon || glyph) {
    button.innerHTML = iconSvg(icon, glyph) + "<span>" + label + "</span>";
  } else {
    button.textContent = label;
  }
  return button;
}

export function renderControls() {
  const vocabulary = currentConfiguration();

  const firstRow = $("frowType");
  firstRow.innerHTML = "";
  for (const typeChip of usable(vocabulary.types)) {
    firstRow.appendChild(chip("type", typeChip.key, typeChip.label, typeChip.count, typeChip.icon, typeChip.glyph));
  }
  const form = element("select");
  form.id = "form";
  form.title = "Form factor";
  fillSelect(form, [{ key: "all", label: "Any form factor" }].concat(usable(vocabulary.forms)),
    { showCounts: true });

  const price = element("select");
  price.id = "price";
  price.title = "MSRP range";
  fillSelect(price, usable(vocabulary.priceBands), { showCounts: true });

  /* Not id="x230" — that belongs to the X230 tab's <section>, and a duplicate
     id would hand showView() this control to hide instead. */
  const x230 = element("select");
  x230.id = "x230Band";
  x230.title = "AES-X230 score — how much of the profile this catalogue can fill in";
  fillSelect(x230, usable(vocabulary.x230Bands), { showCounts: true });

  const sort = element("select");
  sort.id = "sort";
  sort.title = "Sort order";
  fillSelect(sort, vocabulary.sorts);

  const secondRow = $("frowMore");
  secondRow.innerHTML = "";

  for (const traitChip of usable(vocabulary.traits)) {
    secondRow.appendChild(chip("trait", traitChip.key, traitChip.label, traitChip.count, traitChip.icon, traitChip.glyph));
  }
  const current = vocabulary.availability.find((availability) => availability.key === "current");
  if (current && current.count) {
    firstRow.appendChild(chip("avail", "current", current.label, current.count, null, "current"));
  }

  const tagChip = element("button", "chip on tagchip");
  tagChip.type = "button";
  tagChip.id = "tagChip";
  tagChip.hidden = true;
  secondRow.appendChild(tagChip);

  const reset = element("button", "chip clear");
  reset.type = "button";
  reset.id = "reset";
  reset.hidden = true;
  reset.title = "Clear filters";
  reset.innerHTML = iconSvg(null, "clear") + "<span>Clear filters</span>";
  secondRow.appendChild(reset);

  const detailControls = $("detailControls");
  if (detailControls) {
    detailControls.innerHTML = "";
    detailControls.appendChild(form);
    detailControls.appendChild(price);
    detailControls.appendChild(x230);
    detailControls.appendChild(sort);
  }

  fillSelect($("tagSort"), vocabulary.tagSorts);
}
