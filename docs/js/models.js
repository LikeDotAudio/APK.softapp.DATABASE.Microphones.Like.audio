/* The middle pane: one card per microphone, paged. */

import { $, cap, element, money } from "./dom.js";
import { PAGE, currentConfiguration } from "./config.js";
import { visibleModels } from "./filters.js";
import { go } from "./hash.js";
import { state } from "./state.js";

/* The transducer chips. One for what the record is, and — for a kit of more
   than one type — a second naming what is in the box.
 *
 * The first chip is labelled from the vocabulary rather than from the raw key,
 * so the tag on a record reads exactly like the filter chip that selects it:
 * click "Mixed kit" and every result is tagged "Mixed kit". `types` is the
 * kit's own list of member types, absent on a microphone. */
const typeLabel = (key) => {
  const entry = ((currentConfiguration() || {}).types || []).find((typeEntry) => typeEntry.key === key);
  return (entry && entry.label) || cap(key);
};

export function typeTags(type, types) {
  const key = type || "unknown";
  const chip = element("span", "tag type t-" + key, typeLabel(key));
  if (key !== "mixed" || !types || !types.length) return [chip];
  chip.title = "A kit of more than one transducer type";
  /* Named in the order the box holds them, most microphones first. */
  const mix = element("span", "tag mix", types.map(cap).join(" + "));
  mix.title = "Every transducer type in this kit — it answers to each of these chips";
  return [chip, mix];
}

/* "4-mic kit" — the count is what distinguishes a stereo pair from a drum pack
   at a glance, and it is the number the kit's own subtitle keeps saying. */
export function kitTag(kit) {
  const chip = element("span", "tag kit", kit.n + "-mic kit");
  chip.title = kit.n + " microphones" +
    (kit.models > 1 ? " across " + kit.models + " models" : " of one model") +
    " — the type, patterns and specs shown are inherited from them";
  return chip;
}

export function modelCard(model, brand, showBrand) {
  const card = element("div", "card");
  card.dataset.slug = model.slug;
  if (state.brand === brand.slug && state.model === model.slug) card.classList.add("sel");

  const thumb = element("div", "thumb");
  if (model.thumb) {
    const image = element("img");
    image.loading = "lazy";
    image.src = model.thumb;
    image.alt = "";
    image.addEventListener("error", () => image.remove());
    thumb.appendChild(image);
  }

  const information = element("div", "info");
  if (showBrand) information.appendChild(element("div", "brandline", brand.name));
  information.appendChild(element("div", "title", model.model || model.slug));
  if (model.subtitle) information.appendChild(element("div", "desc", model.subtitle));

  const meta = element("div", "meta");
  typeTags(model.type, model.kit && model.kit.types).forEach((tagElement) => meta.appendChild(tagElement));
  if (model.msrp != null) meta.appendChild(element("span", "tag price", money(model.msrp)));
  if (model.avail === "discontinued") meta.appendChild(element("span", "tag disc", "Discontinued"));
  if (model.tube) meta.appendChild(element("span", "tag", "Tube"));
  if (model.multi) meta.appendChild(element("span", "tag", "Multipattern"));
  if (model.stereo) meta.appendChild(element("span", "tag", "Stereo"));
  if (model.kit) meta.appendChild(kitTag(model.kit));
  else if (model.set) meta.appendChild(element("span", "tag", "Set"));
  if (model.year) meta.appendChild(element("span", "tag", String(model.year)));
  /* How much of the AES-X230 profile this record can fill in. Banded by tenths
     so the colour reads as "how well documented" without needing a legend. */
  if (model.x230 != null) {
    const chip = element("span", "tag x230pct q" + Math.min(9, Math.floor(model.x230 / 10)),
      "X230 " + model.x230 + "%");
    chip.title = "AES-X230: the catalogue fills in " + model.x230 +
      "% of the profile parameters that apply to this device";
    meta.appendChild(chip);
  }
  information.appendChild(meta);

  card.append(thumb, information);
  card.addEventListener("click", () => go(brand.slug, model.slug));
  return card;
}

export function renderModels() {
  const host = $("models");
  const brand = state.byBrand.get(state.scope) || null;
  const page = PAGE();
  host.innerHTML = "";

  $("modelHead").textContent = brand ? brand.name : "All microphones";

  const rows = visibleModels(brand);
  const total = brand ? brand.count : state.index.total_models;
  $("modelCount").textContent = rows.length === total
    ? total.toLocaleString() + " models"
    : rows.length.toLocaleString() + " of " + total.toLocaleString();

  if (!rows.length) {
    host.appendChild(element("div", "empty", "No models match the filters"));
    return;
  }

  /* The all-brands sweep can be 1,700 cards — hand them out a page at a time,
     appending in place so the scroll position survives "show more". */
  let drawn = 0;
  const more = element("button", "showmore");
  more.type = "button";

  const draw = () => {
    const stop = Math.min(drawn + page, rows.length);
    const fragment = document.createDocumentFragment();
    for (; drawn < stop; drawn++) {
      fragment.appendChild(modelCard(rows[drawn].row, rows[drawn].brand, !brand));
    }
    host.insertBefore(fragment, more.isConnected ? more : null);
    state.limit = drawn;
    const left = rows.length - drawn;
    if (left) {
      more.textContent =
        "Show " + Math.min(page, left) + " more · " + left.toLocaleString() + " left";
      if (!more.isConnected) host.appendChild(more);
    } else {
      more.remove();
    }
  };

  more.addEventListener("click", draw);
  const target = Math.min(Math.max(state.limit, page), rows.length);
  while (drawn < target) draw();
}
