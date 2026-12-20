/* The brand pane: every brand, its surviving models, and keyboard walking. */

import { $, element } from "./dom.js";
import { brandView, filtersActive } from "./filters.js";
import { go } from "./hash.js";
import { state } from "./state.js";
import { openScope } from "./views.js";

export function renderTree() {
  const host = $("tree");
  host.innerHTML = "";
  const fragment = document.createDocumentFragment();
  const filtering = !!state.query || filtersActive();
  let shownBrands = 0, shownModels = 0;

  /* Entry point for browsing the catalogue without committing to a brand. */
  const all = element("div", "brand");
  const allRow = element("div", "brand-row");
  allRow.append(
    element("div", "twisty"),
    element("div", "brand-name", "All microphones"),
    element("div", "count", String(state.index.total_models)));
  allRow.addEventListener("click", () => openScope(null));
  all.dataset.all = "1";
  all.appendChild(allRow);
  if (!state.scope) all.classList.add("sel");
  fragment.appendChild(all);

  for (const brand of state.index.brands) {
    const hit = brandView(brand);
    if (!hit) continue;
    shownBrands++;
    shownModels += hit.models.length;

    const node = element("div", "brand");
    node.dataset.slug = brand.slug;
    if (state.brand === brand.slug) node.classList.add("sel", "open");
    // A text search narrows to a handful of brands, so open them; a pattern
    // filter alone still spans most of the list, so leave those collapsed.
    if (state.query && !hit.brandHit) node.classList.add("open");

    const row = element("div", "brand-row");
    const twisty = element("div", "twisty", "▶");
    twisty.addEventListener("click", (clickEvent) => { clickEvent.stopPropagation(); node.classList.toggle("open"); });
    const count = filtering && hit.models.length !== brand.count
      ? hit.models.length + "/" + brand.count
      : String(brand.count);
    row.append(twisty, element("div", "brand-name", brand.name), element("div", "count", count));
    row.addEventListener("click", () => { node.classList.add("open"); openScope(brand.slug); });
    node.appendChild(row);

    const childBox = element("div", "brand-kids");
    for (const model of hit.models) {
      const leaf = element("div", "leaf");
      leaf.dataset.slug = model.slug;
      if (state.brand === brand.slug && state.model === model.slug) leaf.classList.add("sel");
      leaf.append(element("span", "dot t-" + (model.type || "unknown")), element("span", null, model.model || model.slug));
      leaf.title = [model.model, model.subtitle].filter(Boolean).join(" — ");
      leaf.addEventListener("click", () => go(brand.slug, model.slug));
      childBox.appendChild(leaf);
    }
    node.appendChild(childBox);
    fragment.appendChild(node);
  }

  host.appendChild(fragment);
  if (!shownBrands) host.appendChild(element("div", "empty", "No matches"));
  $("brandCount").textContent = filtering
    ? shownBrands + " brands · " + shownModels + " models"
    : state.index.total_brands + " brands";
}

export function syncTreeSelection() {
  document.querySelectorAll("#tree .brand").forEach((brandNode) => {
    const on = brandNode.dataset.all ? !state.scope : brandNode.dataset.slug === state.brand;
    brandNode.classList.toggle("sel", on);
    if (on) brandNode.classList.add("open");
    brandNode.querySelectorAll(".leaf").forEach((leaf) =>
      leaf.classList.toggle("sel", on && leaf.dataset.slug === state.model));
  });
  const selected = document.querySelector("#tree .leaf.sel") ||
    document.querySelector("#tree .brand.sel");
  if (selected) selected.scrollIntoView({ block: "nearest" });
}

/* ↑/↓ walk the microphones currently showing in the tree, so a filtered list can be
   paged through from the keyboard without reaching for the mouse. */
export function stepTree(delta) {
  let leaves = [...document.querySelectorAll("#tree .brand.open .leaf")];
  if (!leaves.length) {
    const first = document.querySelector("#tree .brand[data-slug]");
    if (!first) return;
    first.classList.add("open");
    leaves = [...first.querySelectorAll(".leaf")];
    if (!leaves.length) return;
  }
  const at = leaves.findIndex((leaf) => leaf.classList.contains("sel"));
  const to = at < 0
    ? (delta > 0 ? 0 : leaves.length - 1)
    : Math.min(leaves.length - 1, Math.max(0, at + delta));
  if (to !== at) leaves[to].click();      // reuses the leaf's own navigation
}
