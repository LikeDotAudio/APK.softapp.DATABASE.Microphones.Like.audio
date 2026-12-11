# Test: Microphones

The microphone catalogue the XTM's M470R mic panel draws from.

## Automated

From the XTM ([XTM.WBSps.ca](https://github.com/WardBeckSystems/XTM.WBSps.ca), where this repo is a submodule):

```sh
node tools/module-test.mjs Microphones.Like.audio
```

It runs what [test/module-test.json](test/module-test.json) lists:

- links: every link in this repo's Markdown and HTML resolves, files tracked by git, `#anchors` on their headings
- browser: the XTM built and opened headless, CONSOLE → FADER ROUTE pressed: at least 9 modules (a bank: 8 channels + M470B); M470R and M470B shown; no part spilling out of a module, no script error

Exit 0: every part passed or was skipped. A failure says why under the summary table; the screenshot is in the scratch folder.

## By hand

Open the XTM.

1. Open the catalogue site (`docs/index.html`): search a maker, open a microphone, check its pattern and drawing.
2. In the XTM open CONSOLE → FADER ROUTE and hold an M470R's model number: the MIC panel opens with the mic drawn and its pattern over it.
3. Step MAKER and MODEL with BACK / NEXT (or click the screen for the list): TYPE and PATTERN follow the catalogue.
4. After a catalogue change rebuild the XTM's copy: `node tools/build-mics.mjs` in the XTM.

## Links

[.github/workflows/links.yml](.github/workflows/links.yml) checks every Markdown link on each push, pull request and weekly
(two at a time; a 429 counts as fine). Outside links from here: add `--external` to the command above.
