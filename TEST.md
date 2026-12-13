# Test: Microphones

The microphone catalogue that the M470R mic panel of the XTM draws from.

## Automated test

Run this command in the XTM ([XTM.WBSps.ca](https://github.com/WardBeckSystems/XTM.WBSps.ca), where this repo is a
submodule):

```sh
node tools/module-test.mjs Microphones.Like.audio
```

The command uses [test/module-test.json](test/module-test.json). It checks these items:

| Check | What it checks |
|---|---|
| Links | Each link in the Markdown and HTML of this repo goes to a file that git tracks, and each `#anchor` goes to a heading. |
| The XTM, headless, on CONSOLE → FADER ROUTE | Min. 9 modules (a bank: 8 channels + M470B). M470R and M470B show. No part is outside its module. No script error. |

Exit 0: each check passed or was skipped. On a failure, the reason is below the summary table. The screenshot is in
the scratch folder.

## Test by hand

Open the XTM.

1. Open the catalogue site (`docs/index.html`). Search for a maker and open a microphone. Make sure that its pattern
   and drawing show.
2. In the XTM, open CONSOLE → FADER ROUTE and hold the model number of an M470R. Make sure that the MIC panel opens
   with the mic drawn and its pattern on it.
3. Step MAKER and MODEL with BACK / NEXT (or click the screen for the list). Make sure that TYPE and PATTERN follow
   the catalogue.
4. After a change to the catalogue, build the copy of the XTM again: `node tools/build-mics.mjs` in the XTM.

Last test by hand: not recorded.

## Links

[.github/workflows/links.yml](.github/workflows/links.yml) checks each Markdown link on each push, each pull request
and each week (two at a time; a 429 counts as a pass). To check outside links too, add `--external` to the command
above.
