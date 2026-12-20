/* Link construction and the sanitiser for scraped markup. */

import { element } from "./dom.js";
import { hashFor, parsePermalink } from "./hash.js";

export function externalLink(url, text) {
  const anchor = element("a", null, text || url);
  anchor.href = url;
  anchor.target = "_blank";
  anchor.rel = "noopener noreferrer";
  return anchor;
}

/* recordinghacks permalinks we also hold locally become in-app navigation;
   anything else opens in a new tab. */
export function appLink(url, text) {
  const target = parsePermalink(url);
  if (!target) return externalLink(url, text);
  const anchor = element("a", "inapp", text || url);
  anchor.href = hashFor(target.brand, target.model);
  return anchor;
}

/* Scraped HTML (HyperText Markup Language): keep the markup, drop anything executable. */
export function sanitize(html) {
  const template = document.createElement("template");
  template.innerHTML = html;
  template.content.querySelectorAll("script, style, iframe, object, embed, link, form")
    .forEach((node) => node.remove());
  template.content.querySelectorAll("*").forEach((node) => {
    [...node.attributes].forEach((attribute) => {
      const name = attribute.name.toLowerCase();
      if (name.startsWith("on") || (/^(href|src)$/.test(name) && /^\s*javascript:/i.test(attribute.value))) {
        node.removeAttribute(attribute.name);
      }
    });
    if (node.tagName !== "A") return;
    /* Prose links to other microphones in the corpus stay inside the browser; the
       rest leave for recordinghacks and the manufacturers. */
    const target = parsePermalink(node.getAttribute("href"));
    if (target) {
      node.setAttribute("href", hashFor(target.brand, target.model));
      node.className = "inapp";
      node.removeAttribute("target");
      node.removeAttribute("rel");
    } else {
      node.target = "_blank";
      node.rel = "noopener noreferrer";
    }
  });
  return template.content;
}
