/* Entry point: load the sidecar data, build the controls from it, wire events. */

import { $, element, escapeHtml } from "./dom.js";
import { PAGE, loadConfiguration } from "./config.js";
import { renderControls } from "./controls.js";
import { loadIndex } from "./data.js";
import { clearFilters } from "./filters.js";
import { renderGallery } from "./gallery.js";
import { initialiseInstall } from "./install.js";
import { renderModels } from "./models.js";
import { renderPatternBar } from "./patterns.js";
import { state } from "./state.js";
import { openTag, renderTagView } from "./tagview.js";
import { renderTree, stepTree } from "./tree.js";
import { applyFilters, route } from "./views.js";
import { describeApp, problemInto } from "./softapp.js";

/* ------------------------------------------------------------------- boot */
async function boot() {
  // Before the data: an install offer does not depend on it, and a failed
  // fetch should still leave an installable app.
  initialiseInstall();
  describeApp();
  try {
    await loadConfiguration();
    renderControls();
    renderPatternBar();
    await loadIndex();
  } catch (loadError) {
    showLoadError(loadError);
    return;
  }
  state.limit = PAGE();
  const catalogueIndex = state.index;
  $("stat").textContent = [
    catalogueIndex.total_microphones.toLocaleString() + " mics",
    catalogueIndex.total_rf ? catalogueIndex.total_rf + " wireless" : null,
    catalogueIndex.total_brands + " brands",
  ].filter(Boolean).join(" · ");
  wireFilterBar();
  renderTree();
  route();
}

function showLoadError(loadError) {
  const local = location.protocol === "file:";
  $("tree").innerHTML = "";
  const box = element("div", "notice");
  $("tree").appendChild(box);
  const drawn = local
    ? problemInto(box, loadError, { code: "unsupported_browser", subject: "data/config.json",
        fix: ["From the repository root run: python3 -m http.server -d docs 8000, then open http://localhost:8000/ — browsers block fetch() and ES modules from file://."] })
    : problemInto(box, loadError, { subject: "data files", onRetry: () => location.reload() });
  if (drawn) return;
  box.innerHTML = local
    ? "<b>Open this over HTTP.</b><p>Browsers block <code>fetch()</code> and ES modules from " +
      "<code>file://</code>, so the data files can't load. From the repository root run:</p>" +
      "<code>python3 -m http.server -d docs 8000</code>" +
      "<p>then visit <a href='http://localhost:8000/'>http://localhost:8000/</a></p>"
    : "<b>Could not load the data files.</b><p>" + escapeHtml(loadError.message) +
      "</p><p>Generate them first:</p><code>python3 docs/build_data.py</code>";
}

/* -------------------------------------------------------- filter bar events
   The controls are built at boot, so these bind after renderControls(). */
function wireFilterBar() {
  $("form").addEventListener("change", (changeEvent) => { state.form = changeEvent.target.value; applyFilters(); });
  $("price").addEventListener("change", (changeEvent) => { state.price = changeEvent.target.value; applyFilters(); });
  $("x230Band").addEventListener("change", (changeEvent) => { state.x230 = changeEvent.target.value; applyFilters(); });
  $("sort").addEventListener("change", (changeEvent) => {
    state.sort = changeEvent.target.value;
    state.limit = PAGE();
    renderModels();
  });
}

/* ------------------------------------------------------------------ events */
let searchTimer;
$("search").addEventListener("input", (inputEvent) => {
  clearTimeout(searchTimer);
  const query = inputEvent.target.value.trim().toLowerCase();
  searchTimer = setTimeout(() => {
    state.query = query;
    applyFilters();
  }, 120);
});

const patternBar = $("patbar");
if (patternBar) {
  patternBar.addEventListener("click", (clickEvent) => {
    const button = clickEvent.target.closest(".pat");
    if (!button) return;
    const key = button.dataset.key;
    if (state.patterns.has(key)) state.patterns.delete(key);
    else state.patterns.add(key);
    applyFilters();
  });
}

document.addEventListener("click", (clickEvent) => {
  const chip = clickEvent.target.closest(".chip");
  if (!chip) return;
  if (chip.id === "reset") clearFilters();
  else if (chip.id === "tagChip") state.tag = null;
  else if (chip.dataset.type) state.type = chip.dataset.type;
  else if (chip.dataset.trait) {
    if (state.traits.has(chip.dataset.trait)) state.traits.delete(chip.dataset.trait);
    else state.traits.add(chip.dataset.trait);
  } else if (chip.dataset.avail) state.currentOnly = !state.currentOnly;
  applyFilters();
});

let tagSearchTimer;
$("tagSearch").addEventListener("input", (inputEvent) => {
  clearTimeout(tagSearchTimer);
  const query = inputEvent.target.value.trim().toLowerCase();
  tagSearchTimer = setTimeout(() => { state.tagQuery = query; renderTagView(); }, 120);
});
$("tagSort").addEventListener("change", (changeEvent) => {
  state.tagSort = changeEvent.target.value;
  renderTagView();
});
let gallerySearchTimer;
$("galSearch").addEventListener("input", (inputEvent) => {
  clearTimeout(gallerySearchTimer);
  const query = inputEvent.target.value.trim().toLowerCase();
  gallerySearchTimer = setTimeout(() => {
    state.galleryQuery = query;
    renderGallery();
  }, 120);
});

$("tagGrid").addEventListener("click", (clickEvent) => {
  const cell = clickEvent.target.closest(".tagcell");
  if (cell) openTag(cell.dataset.tag);
});

$("theme").addEventListener("click", () => {
  const now = document.documentElement.getAttribute("data-theme");
  const next = now === "dark" ? "light" : now === "light" ? "" : "dark";
  if (next) document.documentElement.setAttribute("data-theme", next);
  else document.documentElement.removeAttribute("data-theme");
  try {
    next ? localStorage.setItem("mic-theme", next) : localStorage.removeItem("mic-theme");
  } catch (storageError) { /* private mode */ }
});

window.addEventListener("hashchange", route);

document.addEventListener("keydown", (keyEvent) => {
  if (keyEvent.key === "/" && keyEvent.target !== $("search")) { keyEvent.preventDefault(); $("search").focus(); }
  if (keyEvent.key === "Escape" && keyEvent.target === $("search")) {
    $("search").value = "";
    $("search").dispatchEvent(new Event("input"));
    $("search").blur();
  }

  if (keyEvent.key !== "ArrowDown" && keyEvent.key !== "ArrowUp") return;
  if (document.querySelector("main").hidden) return;          // not on the browse view
  const target = keyEvent.target;
  // Arrows belong to the field the user is actually editing, except the search
  // box — typing a query then arrowing into the hits is the point.
  if (target !== $("search") &&
      (target.tagName === "INPUT" || target.tagName === "SELECT" || target.tagName === "TEXTAREA")) return;
  keyEvent.preventDefault();
  stepTree(keyEvent.key === "ArrowDown" ? 1 : -1);
});

boot();
