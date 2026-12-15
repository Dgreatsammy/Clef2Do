---
title: "Clef2Do: bringing tonic sol-fa back for today's digital scores"
tags: kiro, kiroween, webdev, music
---

*Built for the Kiroween Hackathon, Resurrection category. #KiroweenHackathon26*

**Try it:** https://solfa-studio.oluwaseunsdr.workers.dev/
**Demo video:** [VIDEO URL]

## An old notation, a new gap

Tonic sol-fa is a 19th-century notation, associated with John Curwen and the 1840s. Singers read syllables (do, re, mi) and rhythm marks instead of a staff. Choirs in Africa, the UK and elsewhere still use it. But printed sol-fa hymnals are scarce, while staff scores in MusicXML are common and easy to export from tools like MuseScore.

If you sing from sol-fa and your score is on a staff, you transcribe by hand. Clef2Do does that for you. It is aimed at choir members and leaders.

## What it does

Open a MusicXML or compressed MXL file (Browse files, drag and drop, or choose a folder where the browser allows it). Clef2Do shows compact movable-do sol-fa: `:` beats, `.` half beats, `,` quarter beats, `-` holds. Octave marks follow the real pitch, with Do nearest each part's median. The key is shown, with the mode only when the file states it. SATB scores get S/A/T/B labels where the source supports it.

You can also switch to staff notation (drawn by a custom SVG renderer) or a combined view. Playback uses Synth or Pipe Organ, made in the browser with Web Audio, with a part mixer, solo, tempo and transpose. You can print or save as PDF, and share a score.

It runs entirely in your browser. No account, no upload, and it works offline after the first load. The Music Practice Library has nine scores with clear rights, each listing source, licence and attribution.

## The hard part: real files

MusicXML from different exporters disagrees about voices, repeats and pickups. Clef2Do reads bars as written, the way MuseScore plays them, shows notices for irregular bars, and names the rejected file when something cannot be read.

We test against real scores: Bach chorales, OpenScore Lieder, maialib, the W3C MusicXML test suite and my private test hymns (not in the repository). The corpus run shows 2414 passed, 0 failed, and 2279 automated tests pass in the default run (137 skipped). Of my 17 private hymn files, 16 import and play to the end. The 17th fails with a clear error because of a fault in the file: two lyrics numbered verse 0 on one note.

## How Kiro helped

I developed Clef2Do on a Windows 10 laptop with a Celeron N3060, 8 GB of RAM and a hard disk, with frequent power cuts and limited mobile data. In the README I wrote that Kiro Web Autonomous "became a turning point": I could reopen the cloud workspace after an interruption and continue.

The repository holds the evidence:

- `.kiro/steering/` has product, tech, structure and sol-fa rules, plus an implementation manifesto and `decisions.md`, a log of 117 headed entries (100 D-entries and 17 U-entries) with owner approvals.
- `.kiro/specs/` has requirements, design and task files, such as the score-model import spec, which follows a requirements-first workflow.
- Agents did the implementation through planner, coder and reviewer subagents, with one pull request per change and corpus regression tests.

Writing sol-fa rules and decisions down first kept the agents consistent over many changes.

## Honest limitations

This is a beta.

- The staff view ignores the mixer, and in the combined view only the sol-fa follows playback.
- Tuplets, grace notes and slanted beams are not drawn. More than 2 voices on a staff can overlap.
- Wide bars scroll sideways on phones, and I have not tried the mobile picker on a real phone. The folder picker has only been tested in Chromium.
- Fermatas are not held.
- The microphone melody recorder was tested with synthetic audio only.
- Playback was verified by analysis and offline render; a listening check by me is still pending.
- The library has only one SATB score.

## What's next

Tuplets and grace notes, a staff that follows the mixer and playback, tests on real phones and with real singers, and more SATB scores.

Source and licence: MIT. Library scores keep their own licences, listed in the app.
