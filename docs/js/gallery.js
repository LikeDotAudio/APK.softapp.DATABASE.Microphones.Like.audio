/* The Gallery tab: every microphone in the catalogue as a picture, grouped by
 * manufacturer and ordered by model inside each one.
 *
 * Browse answers "what do I know about this microphone"; this answers "what does it
 * look like". It reads index.json — already in memory from boot — so nothing is
 * fetched here; the only cost is the photos, which the CDN serves and the
 * browser fetches lazily as the grid scrolls into view.
 *
 * The whole catalogue is drawn in one pass — no paging — so a scroll is a
 * scroll. */

import { $, element } from "./dom.js";
import { go } from "./hash.js";
import { state } from "./state.js";

/* Numeric collation so C 414 sorts before C 3000, and U 47 before U 87. */
const byModel = (first, second) =>
  (first.model || first.slug).localeCompare(second.model || second.slug, undefined, { numeric: true });

/* [{brand, models}] — manufacturer A→Z, models A→Z within, filtered by the
   search box. A manufacturer with nothing left after filtering drops out. */
export function galleryGroups() {
  const query = state.galleryQuery;
  const groups = [];
  for (const brand of state.index.brands) {
    const brandHit = query && brand.name.toLowerCase().includes(query);
    const models = brand.models.filter((model) =>
      !query || brandHit || (model.model || model.slug).toLowerCase().includes(query));
    if (models.length) groups.push({ brand: brand, models: models.slice().sort(byModel) });
  }
  return groups.sort((first, second) =>
    first.brand.name.localeCompare(second.brand.name, undefined, { numeric: true }));
}

function tile(model, brand) {
  const cell = element("button", "gcell");
  cell.type = "button";
  cell.title = brand.name + " " + (model.model || model.slug) + (model.subtitle ? " — " + model.subtitle : "");

  const box = element("span", "gthumb");
  if (model.thumb) {
    const image = element("img");
    image.loading = "lazy";
    image.decoding = "async";
    image.src = model.thumb;
    image.alt = brand.name + " " + (model.model || model.slug);
    /* A dead CDN link would otherwise leave a broken-image glyph in the grid;
       drop it and let the empty frame stand in. */
    image.addEventListener("error", () => { image.remove(); box.classList.add("none"); });
    box.appendChild(image);
  } else {
    box.classList.add("none");
  }

  cell.append(box, element("span", "gname", model.model || model.slug));
  cell.addEventListener("click", () => go(brand.slug, model.slug));
  return cell;
}

function groupNode(group) {
  const section = element("section", "ggroup");
  const head = element("h3", "ghead");
  head.append(element("span", "gb", group.brand.name),
    element("span", "gc", group.models.length.toLocaleString()));
  const grid = element("div", "ggrid");
  const fragment = document.createDocumentFragment();
  for (const model of group.models) fragment.appendChild(tile(model, group.brand));
  grid.appendChild(fragment);
  section.append(head, grid);
  return section;
}

export function renderGallery() {
  const host = $("galGrid");
  host.innerHTML = "";

  const groups = galleryGroups();
  const shown = groups.reduce((total, group) => total + group.models.length, 0);
  const total = state.index.total_models;
  $("galStat").textContent = state.galleryQuery
    ? shown.toLocaleString() + " of " + total.toLocaleString() + " models · " +
      groups.length + " brands"
    : total.toLocaleString() + " models · " + groups.length.toLocaleString() + " brands";

  if (!groups.length) {
    host.appendChild(element("div", "empty", "Nothing matches “" + state.galleryQuery + "”"));
    return;
  }

  /* Every manufacturer, every tile, one pass — scrolling the whole catalogue is
     the point of this view, and a "show more" button in the middle of it is a
     wall. The DOM (Document Object Model) cost is one `<img>` per model; none of them fetch anything
     until the browser scrolls them close to the viewport. */
  const fragment = document.createDocumentFragment();
  for (const group of groups) fragment.appendChild(groupNode(group));
  host.appendChild(fragment);
}
