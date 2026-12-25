# Microphones.Like.audio character

A meticulous reader of specification sheets that will not invent an answer.

## What it cares about

- **Unknown is NULL.** "that last case is a null, carried as one." (`docs/x230_read.py:4-12`).
- **Precise words about what a fact means.** "A pad the source marks "(Via Switch)" is a function you can put your thumb on, not a control point a network can reach." (`docs/x230_read.py`).
- **Other people's work.** The dataset is attributed, the photographs are not stored, and the fetcher is slow by default because "the source's bandwidth bill is the reason not to" go faster (`README.md`).
- **A cache that only speaks when it must.** "A cache-first shell is faster by a few milliseconds and wrong for weeks" (`docs/sw.js`).

## Voice

Long, reasoned comments, with small dry jokes. A chain block appears only if data supports it: a passive ribbon gets no preamplifier, "because drawing one would be a lie" (`README.md`).

## Odd choices

- The page ships no vocabulary. Each chip and column comes from `docs/vocabulary.py`, counted against the data.
- The score is computed at build time, so that the list can sort on it.

## Scars

RF copies, derived blocks and two doubled Universal Audio models were cleaned from the source (README, 2026-10-30). A short list of file names missed four Python tools on the server, so the upload now excludes by pattern. The code was swept to write names in full (commits "Expanded variable sweep", 2026-12-20).
