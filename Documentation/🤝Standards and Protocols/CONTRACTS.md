# Microphones.Like.audio contracts

## Data files and schemas (`Research/`)

| File | Schema | Checked by |
|---|---|---|
| `microphones.json` | `microphone.schema.json` (required: `source, identity, classification, pricing, specifications`) | `docs/validate_research.py` |
| `Wireless Microphone_RF_Components.json` | `rf_component.schema.json` (after `build_rf.py` normalizes it) | same |
| `aes_x230_profile.json` | `aes_x230_profile.schema.json` | same |
| each X230 reading | `aes_x230_device.schema.json` | same |

All schemas are JSON Schema 2020-12.

## Built files (`docs/data/`, not committed)

`config.json`, `index.json`, `brands/<brand>.json`, `tags.json`, `rf.json`, `x230.json`, `x230_report.json` (`docs/build_data.py:1-10`). `docs/check_data.py` requires every vocabulary in `config.json` and the corpus stamp.

## Command line

| Command | Result |
|---|---|
| `python3 docs/build_data.py` | writes `docs/data/`; warnings do not fail |
| `python3 docs/check_data.py` | exit 0 = shippable |
| `python3 docs/validate_research.py` | exit 0 = valid (needs `jsonschema>=4.10`) |
| `python3 docs/fetch_media.py` | mirrors images to `Media/`; options `--out --brand --model --limit --workers --delay --timeout --retries --overwrite --no-inline --icons --ignore-robots --dry-run --quiet` |

## Browser addresses and storage

Hash routes `#/`, `#/<brand>/<model>`, `#/gallery`, `#/wireless`, `#/tags`, `#/tag/<name>`, `#/stats`, `#/x230` (`docs/js/hash.js`, `docs/index.html`). `localStorage`: `mic-theme` and the install-dismissed flag (`docs/js/theme.js`, `docs/js/install.js`). CSV export: UTF-8 with BOM, CRLF, columns from `config.json` `csvColumns` (`docs/js/csv.js`).

## Drawings

`drawings/body/*.svg` and `pattern/*.svg` follow the rules of `drawings/README.md`; `drawings/drawings.json` maps a record to them. `drawings/render.js` exports `matches` (`:31`), `bodyOf` (`:50`), `patternsOf` (`:56`), `renderPatterns` (`:132`), `renderMicrophone` (`:184`) and `drawRecord` (`:193`). The XTM module test reads `test/module-test.json` and `test/golden/`.

## Image build and delivery

`Docker/dist.Dockerfile` has a `dist` stage that holds `docs/data/` at `/`. `.apk.deploy.ini` runs validation, build and check, then uploads `docs/` without `.py` and `README.md` files. CI: `.github/workflows/links.yml` checks Markdown links.

## App description and problem codes

`docs/js/softapp.js` `describeApp()`; codes `unsupported_browser`, `fetch_failed`, `http_not_found`, `bad_json`.

## External standards

AES-X230 (draft), AES42, AES70 (OCA), JSON Schema.
