# Microphones.Like.audio contracts

## Data files and schemas (`Research/`)

| File | Schema | Checked by |
|---|---|---|
| `microphones.json` | `microphone.schema.json` (required: `source, identity, classification, pricing, specifications`) | `docs/validate_research.py` |
| `Wireless Microphone_RF_Components.json` | `rf_component.schema.json` (after `build_rf.py` normalizes it) | same |
| `aes_x230_profile.json` | `aes_x230_profile.schema.json` | same |
| each X230 reading | `aes_x230_device.schema.json` | same |

All schemas are JSON Schema 2020-12.

## Record shapes and source files

| File | Shape |
|---|---|
| `Research/microphones.json` | list of records with top keys `source, identity, classification, pricing, specifications, frequency_graphs, related_microphones, content, links, media, extraction` (`set` for kits; derived `kit`, `x230` are recomputed). Record key: `source.brand_slug` + `source.model_slug`, the last duplicate wins (`docs/build_data.py:315-322`); records with `classification.kind` `rf` are ignored here (`:305-309`) |
| `Research/Wireless Microphone_RF_Components.json` | `{manufacturer: {model: {range: {range, start_freq, end_freq, num_presets, prebuilt, vhf_uhf, bandwidth, imd_3, imd_3_tx_3rd, imd_5}}}}`, all strings (`docs/build_rf.py:71-108`). `EV` and `Audio Technica` alias to microphone brands (`:28-31`); RF model slugs are prefixed `rf-` (`:151`); a setting becomes `{mode: default\|disabled\|value, mhz, raw}` (`:52-63`) |
| `drawings/drawings.json` | `{about, syntax, bodies: [{body, when}], patterns: {names, byBody, flags, empty}}`; first body rule that matches wins; `key~` is a case-insensitive regular expression, `not` negates, dotted keys read from the record root (`drawings/render.js:14-47`, `drawings/check.py:28-59`) |

A kit inherits a specification only when all its members agree; patterns, tags, tube and multipattern are unions (`docs/kits.py:14-20`).

## Built files (`docs/data/`, not committed)

`config.json`, `index.json`, `brands/<brand>.json`, `tags.json`, `rf.json`, `x230.json`, `x230_report.json` (`docs/build_data.py:364-466`).

| File | Keys |
|---|---|
| `config.json` | `types, forms, kinds, rfBands, rfSpectrum, rfSorts, rfRangeColumns, micChain, rfChain, chainFeeds, chainSplits, chainFlows, traits, priceBands, availability, x230Bands, sorts, tagSorts, patterns, patternDisplay, typeSeries, typeSeriesKeys, typeColors, priceHistogram, statAttributes, brandChartTops, brandChartOrders, explorerColumns, csvColumns, page` (120) and `corpus {built, source_sha256, microphones, rf, brands}` (`docs/build_data.py:245-279`, `:457-463`); counts of 0 are hidden (`docs/js/config.js:25`) |
| `index.json` | `source, rf_source, total_models, total_microphones, total_rf, total_brands, brands[]` with `slug, file, name, url, count, mics, rf, types, models[]` (`:386-408`); model row `slug, model, subtitle, type, form, tube, multi, stereo, set, avail, msrp, year, patterns, thumb, x230` plus `kit {n, models, types}` and `types` (`:81-104`); RF rows add `kind: rf, bands, ranges, mhzLow, mhzHigh, presetMax` (`docs/build_rf.py:217-238`) |
| `brands/<file>.json` | object keyed by model slug; `<file>` is the brand slug with other than `A-Za-z0-9._-` as `_` (`docs/build_data.py:36-38`, `:370-373`) |
| `tags.json` | `{total_tags, tags: [{name, count, mics: ["<brand>/<model>"]}]}` (`:418-429`) |
| `rf.json` | `{source, total_systems, total_ranges, systems}` without `x230` (`:436-443`) |
| `x230.json` | the profile plus `wordbook[]` (`docs/build_x230.py:121-130`) |
| `x230_report.json` | `{schemas: [{key, title, filename, blurb, schema}], statistics}` (`:133-150`, `docs/x230_read.py:671-694`) |

`docs/check_data.py:22-72` requires the `config.json` vocabularies, `page`, the corpus stamp, consistent totals, every brand file and the four other files.

### Compact X230 reading (record key `x230`)

`p` mapped percent; `c` `[total, mapped, absent, unknown, not_applicable, undefined_in_profile, applicable, runtime]`; `b` `[status initial, why index]` per block; `r` `[key, status code, values, access index, why index, [[path index, value]]]`; `n` `[why index, [keys]]` for not-applicable rows. Indices point into `wordbook` (-1 = none). Status codes `m` mapped, `a` absent, `u` unknown, `o` undefined-in-profile, `r` runtime (`docs/x230_read.py:38-39`, `:520-552`; decoder `docs/js/x230.js:45-128`). Access values `aes70`, `local`, `read-only`.

## Command line

| Command | Result |
|---|---|
| `python3 docs/build_data.py` | writes `docs/data/`; warnings do not fail |
| `python3 docs/check_data.py` | exit 0 = shippable |
| `python3 docs/validate_research.py` | exit 0 = valid (needs `jsonschema>=4.10`) |
| `python3 docs/fetch_media.py` | mirrors images to `Media/`; options `--out --brand --model --limit --workers --delay --timeout --retries --overwrite --no-inline --icons --ignore-robots --dry-run --quiet` |

## Browser addresses and storage

Hash routes `#/`, `#/<brand>`, `#/<brand>/<model>`, `#/gallery`, `#/wireless`, `#/tags`, `#/tag/<name>`, `#/stats`, `#/x230` (`docs/js/hash.js`, `docs/index.html`). `localStorage`: `mic-theme` (`docs/js/theme.js:8`, `docs/js/main.js:144`) and `mic-install-dismissed` (`docs/js/install.js:17`). CSV export: UTF-8 with BOM, CRLF, columns from `config.json` `csvColumns` (`docs/js/csv.js:57-91`); file `microphones-<rows>.csv`; column kinds `bool`, `list` (with `field`), `perPattern`, `freqPerPattern`, `link` (`docs/vocabulary.py:340-409`).

The service worker (`docs/sw.js`, cache `mic-v3`) is network first and caches only same-origin GETs (`:17-74`). Photographs and graphs are loaded from the source site's CDN by the browser.

`fetch_media.py` writes `Media/<Brand>/<Model>/{thumb,full,graph-*,image-*,inline-*}.<ext>` and `manifest.json {brand, model, full_name, mic_id, source, files[{file, kind, url, alt, bytes}], missing}`, plus `Media/_failures.tsv` (`docs/fetch_media.py:281-382`); User-Agent `MicrophonesLikeAudio-media/1.0` (`:51-52`).

## Drawings

`drawings/body/*.svg` and `pattern/*.svg` follow the rules of `drawings/README.md`; `drawings/drawings.json` maps a record to them. `drawings/render.js` exports `matches` (`:31`), `bodyOf` (`:50`), `patternsOf` (`:56`), `renderPatterns` (`:132`), `renderMicrophone` (`:184`) and `drawRecord` (`:193`). The XTM module test reads `test/module-test.json` and `test/golden/`.

## Image build and delivery

`Docker/dist.Dockerfile` has a `dist` stage that holds `docs/data/` at `/`. `.apk.deploy.ini` runs validation, build and check, then uploads `docs/` without `.py` and `README.md` files. CI: `.github/workflows/links.yml` checks Markdown links.

## App description and problem codes

`docs/js/softapp.js:31-58` `describeApp()`; declared codes `unsupported_browser`, `fetch_failed`, `http_not_found`, `bad_json`. A failed fetch can also raise `http_forbidden`, `timeout` or `http_server_error` (`docs/js/softapp.js:9-15`).

`drawings/check.py [--examples N] [--files]` exits 1 when a record maps to no body or an unknown pattern icon (`--files` also on a missing SVG).

## External standards

AES-X230 (draft), AES42, AES70 (OCA), JSON Schema.

## Audit coverage

Read line by line: the previous CONTRACTS.md, `.apk.deploy.ini`, `.github/workflows/links.yml`, `.gitignore`, both `Docker/` files, `display.json`, `test/module-test.json`, `TEST.md`, `docs/index.html`, `docs/manifest.webmanifest`, `docs/sw.js`, every file in `docs/js/`, every `docs/*.py`, `drawings/{check.py, render.js, README.md, index.html, drawings.json}` and the four `Research/*.schema.json` (long description strings were cut at 500 characters).

Sampled: one record of `microphones.json` and of the RF file (keys), the top keys of `aes_x230_profile.json`, the head of `test/golden/fadersroute.json`, one body and one pattern SVG.

Not read: `docs/css/app.css`, `docs/icon.svg` and `docs/icons/`, the other SVG files in `drawings/body` and `drawings/pattern`, the rest of the data in `Research/`, `docs/vendor/`, `README.md` and other documentation pages.
