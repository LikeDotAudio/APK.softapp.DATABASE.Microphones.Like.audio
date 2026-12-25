# Microphones.Like.audio manual

## Purpose

This app is a catalogue of microphones and wireless systems. It reads each record against the draft AES-X230 microphone profile.

## Before you start

- You need Python 3 and a web browser.
- You need the files in `Research/`.
- The folder `docs/data/` is not in git. You must build it.

The dataset comes from recordinghacks.com. The README tells the terms of that use.

## Install and start

1. Open a terminal in the repository folder.
2. Run `python3 docs/build_data.py`.
3. Run `python3 -m http.server -d docs 8000`.
4. Open `http://localhost:8000/`.

CAUTION: Do not open `docs/index.html` from a file. The browser blocks the data.

## Operate

1. Press `/` to go to the search box. Type a brand or a model.
2. Click a brand, then click a model.
3. Use the Up and Down arrow keys to step through the models.
4. Use the pattern buttons and the chips to filter. Click **Reset** to remove the filters.
5. Open **Gallery**, **Wireless**, **Tags**, **Statistics** or **X230** in the top bar.
6. On **Statistics**, export the filtered table as a CSV (Comma-Separated Values) file.
7. Click the theme button to change dark, light or system colours.
8. Copy the address of the page to link to a view.

## Screen

The X230 tab explains the draft profile and shows the coverage of the catalogue.

![X230 tab with the profile description and the parameter binding](../📸Shots/x230-tab.png)

The repository also has its own line drawings of microphone bodies and patterns. Open `drawings/index.html` from a server.

![Drawings page with microphone bodies and polar patterns](../📸Shots/drawings.png)

On each device page, the score is the number of mapped parameters divided by the applicable parameters. It measures the catalogue, not the microphone.

## Troubleshooting

| Problem | Cause | Action |
|---|---|---|
| A notice instead of data | `docs/data/` is absent. | Run `python3 docs/build_data.py`. |
| The page is empty from a file | The browser blocks `fetch`. | Serve the folder over HTTP. |
| The build prints label warnings | A form factor has no label. | Add it in `docs/vocabulary.py`. |
| The build stops on a schema | A record is not valid. | Run `python3 docs/validate_research.py` and correct the record. |
| Old content stays | The service worker answers from the cache. | Connect to the network and reload. |

## Limits

- No record has an AES70 device model. A mapped parameter is not a control point.
- Photographs load from another site. The app does not store them.
- The app has no connection to a bus or to a device.
