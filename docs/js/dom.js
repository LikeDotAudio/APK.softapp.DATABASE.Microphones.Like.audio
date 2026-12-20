/* Small DOM (Document Object Model) and formatting helpers shared by every view. */

export const $ = (id) => document.getElementById(id);

export const element = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
};

export const escapeHtml = (text) => String(text == null ? "" : text).replace(/[&<>"']/g, (character) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[character]));

export const has = (value) => value !== null && value !== undefined && value !== "" &&
  !(Array.isArray(value) && !value.length) &&
  !(typeof value === "object" && !Array.isArray(value) && !Object.keys(value).length);

export const money = (amount) =>
  amount == null ? null : "$" + Number(amount).toLocaleString(undefined, { maximumFractionDigits: 0 });

export const formatNumber = (number, unit) =>
  number == null ? null : (+number).toLocaleString(undefined, { maximumFractionDigits: 2 }) + (unit || "");

export const cap = (text) => (text ? text.charAt(0).toUpperCase() + text.slice(1) : text);

/* Follow a dotted path into a record, giving up quietly if it runs out. */
export function dig(record, path) {
  let current = record;
  for (const part of path.split(".")) {
    if (current == null || typeof current !== "object") return undefined;
    current = current[part];
  }
  return current;
}

/* Fill a <select> from a config.json vocabulary of {key, label, count}. */
export function fillSelect(select, options, settings) {
  const { showCounts = false, skipEmpty = true } = settings || {};
  select.innerHTML = "";
  for (const option of options) {
    if (skipEmpty && option.count === 0) continue;
    const optionElement = element("option", null, showCounts && option.count != null && option.count > 0
      ? option.label + " (" + option.count.toLocaleString() + ")"
      : option.label);
    optionElement.value = option.key;
    select.appendChild(optionElement);
  }
}
