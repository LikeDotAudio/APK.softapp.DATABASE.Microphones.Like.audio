/* The Tags view: the whole site vocabulary, searchable and sortable, and the
 * bridge back into Browse with one of them applied. */

import { $, element } from "./dom.js";
import { PAGE } from "./config.js";
import { ensureTags } from "./data.js";
import { state } from "./state.js";
import { problemInto } from "./softapp.js";
import { applyFilters, showView } from "./views.js";

export function renderTagView() {
  const grid = $("tagGrid");
  grid.innerHTML = "";

  if (!state.tagList) {
    $("tagStat").textContent = "";
    grid.appendChild(element("div", "empty", "Loading tags…"));
    ensureTags().then(renderTagView).catch((error) => {
      grid.innerHTML = "";
      const slot = element("div", "empty");
      grid.appendChild(slot);
      if (!problemInto(slot, error, { subject: "data/tags.json", onRetry: renderTagView })) slot.textContent = "Could not load data/tags.json — " + error.message;
    });
    return;
  }

  const query = state.tagQuery;
  const rows = state.tagList.filter((tag) => !query || tag.name.toLowerCase().includes(query));
  const byName = (first, second) => first.name.localeCompare(second.name);
  const sorters = {
    count: (first, second) => second.count - first.count || byName(first, second),
    "count-asc": (first, second) => first.count - second.count || byName(first, second),
    name: byName,
    "name-desc": (first, second) => byName(second, first),
  };
  rows.sort(sorters[state.tagSort] || sorters.count);

  $("tagStat").textContent = query
    ? rows.length + " of " + state.tagList.length + " tags"
    : state.tagList.length + " tags · " +
      state.tagList.reduce((total, tag) => total + tag.count, 0).toLocaleString() + " assignments";

  if (!rows.length) {
    grid.appendChild(element("div", "empty", "No tag matches “" + query + "”"));
    return;
  }

  /* Bar widths are relative to the most-used tag in the *whole* vocabulary, so
     filtering the list doesn't silently rescale what a bar means. */
  const largestCount = state.tagList[0] ? Math.max(...state.tagList.map((tag) => tag.count)) : 1;
  const fragment = document.createDocumentFragment();
  for (const tag of rows) {
    const cell = element("button", "tagcell");
    cell.type = "button";
    cell.dataset.tag = tag.name;
    if (state.tag === tag.name) cell.classList.add("on");
    cell.append(element("span", "n", tag.name), element("span", "c", tag.count.toLocaleString()));
    const bar = element("span", "bar");
    bar.style.width = Math.max(2, Math.round((tag.count / largestCount) * 100)) + "%";
    cell.appendChild(bar);
    cell.title = tag.name + " · " + tag.count + " microphone" + (tag.count === 1 ? "" : "s");
    fragment.appendChild(cell);
  }
  grid.appendChild(fragment);
}

/* Selecting a tag hands you back to the browse panes with it applied. */
export function openTag(name) {
  return ensureTags().then(() => {
    state.tag = state.tagMembers.has(name) ? name : null;
    state.limit = PAGE();
    state.scope = null;      // a tag spans brands, so widen to the whole catalogue
    if (location.hash !== "#/") location.hash = "#/";
    showView("browse");
    applyFilters();
  });
}
