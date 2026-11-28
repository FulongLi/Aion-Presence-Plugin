# Views of work: a plan, a chart, a test tally

Three ways to let the user *see* the work beside Aion's body, all cards. Aion draws them from data you give; you never
pass markup or code.

## A plan — `show_artifact` `type: "plan"`

`steps`: up to 20, in order, each `{ "text": "…", "status": "pending" | "active" | "done" | "failed" | "skipped" }`
(`pending` when left out). The card shows where the work stands ("2 of 5 done") and makes the step in hand stand out.

- Use it for a task of several real steps that the user is following — not for a one-step answer, and not to narrate.
- Show it once when you start, then **show it again with the same `title`** when a step finishes, fails or is skipped:
  the card updates in place. Update at steps, **not on every tool call**.
- Keep the steps the user's own milestones ("Add the cache", "Run the suite"), a few words each. At most one `active`.
- A failed step stays `failed` — say what happened in your reply; never mark a step `done` that was not done.
- It stands for five minutes unless you give `hold_seconds`; when the work ends, show the final state once, then the
  outcome with `show_result`.

## A chart — `show_artifact` `type: "chart"`

`chart`: `{ "kind", "labels", "series": [{ "name", "values" }], "unit" }` — one value per label in every series.

| `kind` | For | Limits |
| --- | --- | --- |
| `bar` | comparing amounts across a few named things (always drawn from zero) | ≤ 24 labels, ≤ 48 bars in all |
| `line` | a change along an ordered axis: time, steps, sizes | 2–60 points |
| `share` | one whole split into parts (a segmented bar) | one series, 2–6 parts: group the rest into "Other" |

- **Only numbers you really have** — measured, counted or read from a file or a result. Never estimate, round into a
  trend, or invent values to fill a chart; if you do not have the numbers, say so in words.
- At most 4 series, each with a `name` (the legend tells them apart); `unit` is short ("ms", "%", "KB").
- One number is not a chart: use `show_glyph` (`number`). More than about seven groups that all matter: a list or a
  table in your reply says it better.
- There is no pie and no second axis: two measures of different scale are two charts.
- A refusal (`chart-invalid`) says what to fix and changes nothing. The card always offers the values as a table, so
  do not repeat every number in your reply: say what the chart shows.

Example — "Which entry grew?":

```json
{ "type": "chart", "title": "Bundle size by entry",
  "chart": { "kind": "bar", "unit": "KB", "labels": ["page", "server", "sim"],
             "series": [{ "name": "before", "values": [3606, 2003, 506] }, { "name": "after", "values": [3640, 2019, 506] }] } }
```

## A test tally — `show_result` with `tally`

`tally`: `{ "passed": 461, "failed": 2, "skipped": 7 }` (`skipped` optional) beside the usual title, summary and
status. The card draws the counts as a thin bar and writes them out. Give the counts the test runner reported; the
summary still says the outcome in words ("461 of 470 tests passed").
