# Feedback analysis template

**A church choir pilot has started (User-reported), but no feedback has been recorded here yet, so there is nothing to analyse.** Every table below is empty on purpose. Add rows only from real responses.

## Where feedback comes from

The existing Tally form: https://tally.so/r/4a7O8r

The person who maintains the project cannot see the form's fields from this repository. The **owner should open the form and map each of its questions to the coding sheet columns below**, and write that mapping here:

| Coding sheet column | Tally question it comes from |
|---|---|
| Response id | |
| Date | |
| Choir | |
| Role / part | |
| Device | |
| Quote | |

### Suggested questions to add in Tally (if missing)

- [ ] Which choir are you from? (a short name or code, not a person's name)
- [ ] Which voice part do you sing?
- [ ] What device and browser did you use?
- [ ] Which hymn were you using?
- [ ] What went wrong, or what did you like? (free text)
- [ ] Where did it happen? (a measure number, if it is about the music)
- [ ] How serious was it? (it stopped me / it was wrong / it was awkward)
- [ ] What would you change first?
- [ ] May we contact you? (optional; only if you want to give an address)

Collect no personal details beyond what the form already asks.

## Steps

1. [ ] In Tally, open the form, then **Submissions**, and export to **CSV**.
2. [ ] Open the CSV in a spreadsheet. Remove any column with personal details before sharing it.
3. [ ] For each row, fill in one line of the coding sheet.
4. [ ] Update the aggregation tables.
5. [ ] Apply the decision rule and write what was done in the log.

## Coding sheet

Issue category: sol-fa accuracy / playback / import / layout / phone / other.
Severity: critical / major / minor (same scale as the [accuracy review](solfa-accuracy-review.md)).

| Response id | Date | Choir | Role / part | Device | Issue category | Severity | Quote | Reproducible (yes/no) | Linked checklist item |
|---|---|---|---|---|---|---|---|---|---|
| | | | | | | | | | |

No data yet.

## Aggregation

### Count by category and severity

| Category | Critical | Major | Minor | Total |
|---|---|---|---|---|
| Sol-fa accuracy | | | | |
| Playback | | | | |
| Import | | | | |
| Layout | | | | |
| Phone | | | | |
| Other | | | | |

No data yet.

### Top 5 issues

| Rank | Issue | Category | Severity | Reports | Choirs reporting it |
|---|---|---|---|---|---|
| 1 | | | | | |
| 2 | | | | | |
| 3 | | | | | |
| 4 | | | | | |
| 5 | | | | | |

No data yet.

### Per-choir summary

| Choir | Responses | Critical | Major | Minor | Main themes |
|---|---|---|---|---|---|
| | | | | | |

No data yet.

## Decision rule

1. Critical sol-fa accuracy issues (wrong pitch, octave or syllable) are fixed first, whatever the count.
2. An issue reported by 2 or more choirs gets priority over one reported by a single choir.
3. Then failed imports, then playback problems, then layout and phone usability (the order in the [roadmap](../ROADMAP.md)).
4. An issue that cannot be reproduced stays on the list as "needs more information" until someone can show it.

## What we changed

| Date | Issue (from the coding sheet) | Change made | Pull request / commit | Checked by whom |
|---|---|---|---|---|
| | | | | |

Nothing changed yet. No data yet.
