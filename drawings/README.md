# Microphone drawings

Line drawings of every kind of microphone body in the catalogue, every polar pattern it names, and a renderer
that lays a pattern over a body, so a page can show *what the mic is* and *how it hears* in one picture.

```
drawings/body/<body>.svg        one per body shape (side view)
drawings/pattern/<pattern>.svg  one per polar pattern
drawings/drawings.json          catalogue record → body and pattern(s)
drawings/render.js              composes body + pattern into one SVG (ES module, no dependencies)
drawings/index.html             every body, every pattern, every body with its patterns
```

## The rules every file keeps

All drawings are monochrome line art in `currentColor` so the page that shows them picks the colour (white silk
screen on a green board, black ink on paper). No hard-coded colours, no fonts, no `<text>`, no scripts, no
external references. Element ids are prefixed with the file's own name (`mesh-side-address`), because several
drawings can be inlined in one page.

### Body — `body/<body>.svg`

- `viewBox="0 0 100 200"`, the mic standing upright, cable or connector at the foot.
- Root attributes `fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"`.
  Grilles may be filled with a hatch `<pattern>` in `currentColor` (thin strokes, about 0.5).
- **Drawn from the side, as the mic hears in the drawing's plane**:
  - end-address mics (pencil, handheld, shotgun …) point **up**: their capsule at the top.
  - side-address mics (large-diaphragm condensers, side-address ribbons …) are drawn **in profile, front to the
    right**.
- Root data attributes, read by the renderer:
  - `data-body="<body>"` — the file name without `.svg`
  - `data-capsule="x y"` — the diaphragm's centre in viewBox units (where the pattern's centre goes)
  - `data-axis="deg"` — the on-axis direction: `0` up, `90` right (clockwise degrees)
- A `<title>` naming it in plain words.

### Pattern — `pattern/<pattern>.svg`

- `viewBox="-100 -100 200 200"`, centre `(0, 0)` = the diaphragm. **On-axis is up** (−y).
- 0 dB on axis = radius **80**. Linear magnitude: `r(θ) = 80·|a + (1−a)·cos θ|`.
- `class="lobe"` for the in-phase part, `class="lobe-neg"` for the inverted-polarity part (drawn dashed).
  Stereo patterns: `class="lobe lobe-l"` / `class="lobe lobe-r"`, left capsule's axis turned to the left.
- Fill `currentColor` at `fill-opacity="0.15"`, stroke `currentColor`, `vector-effect="non-scaling-stroke"`.
- A faint reference circle at radius 80 (`class="ref"`, `stroke-opacity="0.3"`) and the axis tick at the top.
- Root `data-pattern="<pattern>"` and a `<title>`.

| a | pattern |
|---|---|
| 1 | omni |
| 0.7 | wide-cardioid |
| 0.5 | cardioid |
| 0.37 | supercardioid |
| 0.25 | hypercardioid |
| 0 | figure-8 |

### Composite — `render.js`

`renderMic(bodySvg, patternSvg, opts)` returns one SVG: the pattern centred on `data-capsule`, turned to
`data-axis`, scaled to the body, behind the body's lines. `bodyOf(record)` and `patternsOf(record)` read a
`Research/microphones.json` record through `drawings.json`.
