# Views of work: a plan, a chart, a test tally

What the host is doing is the thing a user of a coding agent looks at every session. v0.12 adds three views of it to
the cards Aion already shows beside its body — no new tool, the same two (`show_artifact`, `show_result`), in every
profile.

![A test tally, a plan in progress, a share, a bar chart and a line chart, as Aion's real renderer draws them](media/v0.12/work-views.png)

| View | Tool | The host gives | Aion draws |
| --- | --- | --- | --- |
| **Plan** | `show_artifact` `type: "plan"` | `steps`: up to 20, each a few words and a status (pending, active, done, failed, skipped) | where the work stands ("2 of 5 done · 1 failed"), each step with a mark **and** its word, the step in hand standing out |
| **Chart** | `show_artifact` `type: "chart"` | `chart`: a kind, labels, up to 4 series of numbers, a unit | the scale, the marks, a legend, a hover read-out and a table of every value |
| **Tally** | `show_result` with `tally` | a test run's counts: passed, failed, skipped | a thin bar in parts, and the same counts in words |

## Data, never markup

A chart is numbers and labels. `checkChart` (`src/core/chart.ts`) refuses anything else — an unknown field, a value that
is not finite, a series whose length differs from the labels — with a sentence that says what to fix, and the hub checks
the same chart again before any surface sees it (only a chart exactly as the checker returns it passes). The card builds
its SVG node by node from the layout; no text is ever parsed. The Skill tells the host to chart **only numbers it really
has**: Aion cannot know whether a number is real, so that honesty is the host's, and the tool's refusal message repeats
it.

## Three forms, each for one job

- **`bar`** — comparing amounts across a few named things. Always drawn from zero (a bar's length is its value).
  At most 24 labels and 48 bars.
- **`line`** — a change along an ordered axis. 2 to 60 points. The scale keeps the data's detail when it is far from zero.
- **`share`** — one whole in 2 to 6 parts, as a segmented bar. There is no pie: close slices cannot be compared, and a
  bar's parts can.

One value is not a chart (the checker says so and points at `show_glyph`), and there is no second axis: two measures of
different scale are two charts.

## How it is drawn

The layout is pure (`layoutPlot`, `layoutShare`: numbers in, numbers out, tested without a browser); `src/surface/chart.ts`
turns it into SVG.

- Bars at most 24 px wide with air around them, the data end rounded and the foot square on the baseline, 2 px of the
  card's surface between neighbours instead of a border; 2 px lines with a ringed dot at the end; a hairline grid.
- Scales in clean steps (1, 2 or 5 times a power of ten); numbers in full under ten thousand and compact beyond
  (12.9K), one style along an axis.
- Only as many x labels as fit side by side. A figure is printed on a mark only where it helps and fits: the largest
  bar of a single series, a line's end when the ends are apart, a share's percentage when its part is wide enough — the
  rest is the legend's, the hover's and the table's.
- Text keeps the card's inks; a coloured key beside it carries identity. Two or more series always have a legend.
- **Hover and keyboard**: the whole slot of a label answers (not only its thin mark); arrow keys step through the
  labels when the chart has focus. **Show the values** opens the table, so nothing is readable only by hovering.

### Colours

Six series colours, used in a fixed order and never cycled: `#338ced` `#e76624` `#00a888` `#d28e05` `#e24d8b`
`#0aac23`. As a set they were checked against the card's own surface (`#0b121b`) for the lightness band, a chroma floor,
separation between neighbours under colour-vision deficiency (worst pair ΔE 10.1, target ≥ 8), separation in normal
vision (worst 21.1, floor 15) and 3:1 contrast with the surface: all pass. Charts take at most four (the first four
passed on their own too); a share may use all six.

The tally's and the plan's states are not series: passed and done `#00a888`, failed `#eb6263`, skipped `#7c8a99`. Green
and red are a weak pair for many readers (ΔE 7.8 under deuteranopia), which is why every state also has its word, its
own shape (a failed mark is square) and a gap from its neighbour — never colour alone.

## A plan updates in place

Showing a plan again with the same title is an update: the card stays where it is, is never faded out, and the body
does not turn to it again (`planOnShow` in `src/surface/view.ts`). A plan stands for five minutes unless told otherwise,
since the work it describes is usually still going on. The Skill asks the host to update at steps, not at every tool
call, and never to mark a step done that was not.

## Evidence and limits

- `tests/v012-work.test.ts` (9): the checker, number formats and scales, the layout's geometry, the tools, the hub's
  second check, the Skill.
- `npm run smoke -- --only=work`: the five cards in the real renderer (headless Chromium) — the tally's parts and
  words, the plan and its in-place update, bar widths and gaps, the hover read-out, the table, label thinning, the
  share's 28 px bar with 2 px gaps and unclipped figures. The image above is from that run.
- Not verified in a real Codex or Claude Code session: that the host reaches for a plan or a chart at the right
  moments, and keeps to real numbers.
- Cards only: the particle body does not form a chart. No stacked bars, no logarithmic scale, no dates as a time axis
  (labels are text, evenly spaced) — a line over unevenly spaced times will look evenly spaced.
- The work views are core tools, so they are in every profile; Focus grew from 18.7 KB to 20.1 KB of tool metadata.
