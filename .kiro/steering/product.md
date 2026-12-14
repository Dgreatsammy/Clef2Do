# Solfa Studio — Product Steering Document

> **Name:** the product is now Clef2Do, formerly Solfa Studio. Identifiers (routes, `solfa-studio.*` storage keys, worker name, URL) are unchanged; the package name is now `clef2do` (D-099).

**Hackathon:** Kiroween 2026  
**Date created:** 2026-11-11  
**Status:** Active development

---

## Purpose

Solfa Studio helps choir members read and practise tonic sol-fa from MusicXML scores, with a focus on SATB (Soprano, Alto, Tenor, Bass) arrangements. It is a client-side web application that runs entirely in the browser with no backend, no accounts and no server-side score processing.

---

## Core Features

### Score Import
- Accept `.mxl` (compressed MusicXML), `.musicxml`, and `.xml` files via file picker or drag-and-drop.
- Parse and validate the file client-side.
- Support pickup (implicit) measures.
- Reject unsupported structures (more than four voices in one part, unpitched notes, and notes without a `<duration>`) with clear, user-readable errors that name the part and first offending measure.

### Sol-Fa Conversion
- Detect SATB parts from MusicXML part data, with one independent voice per part in the first implementation.
- Convert standard staff notation (pitch + duration) into movable-do tonic sol-fa syllables: Do, Re, Mi, Fa, Sol, La, Ti (and chromatic variants).
- Preserve bar lines, beat positions, rests, note holds (ties/slurs shown as dashes), and any embedded lyrics.

### Display
- Show sol-fa syllables laid out bar by bar, beat by beat.
- Visually distinguish rests, held notes, and lyrics.
- Highlight the current playback position in real time.
- Provide a clean, readable layout suitable for phone screens (portrait and landscape).

### Playback
- Synthesise and play individual voice parts (S, A, T, B) and the full SATB arrangement.
- Controls: solo a part, mute a part, adjust tempo (BPM), loop a selection, and highlight the active beat during playback.

### Key Transposition
- Allow the user to change the key of the score.
- Sol-fa relationships (movable do) are preserved regardless of the concert key.

### Practice Mode — "My Part"
- Isolate a single voice part for focused practice.
- Mute or reduce all other parts.

### Offline Support
- The application must work fully offline after the initial page load (PWA or equivalent caching strategy).

### Printing / PDF
- Provide a print-friendly view of the sol-fa score for any or all voice parts.
- Support browser print-to-PDF without layout breakage.

### Sharing
- Allow users to share a score or a specific voice view via URL or exported file, without uploading data to any server.

---

## Technical Constraints

| Constraint | Detail |
|---|---|
| Framework | React with TypeScript |
| Build tool | Vite |
| Rendering | Client-side only — no backend, no server uploads, no accounts |
| Performance | Optimise for low RAM and CPU; the primary development machine has 8 GB RAM |
| Bundle size | Keep the application lightweight; avoid large or redundant dependencies |
| Mobile-first | UI must be usable on small phone screens; touch-friendly controls |
| Offline | Full offline capability after first load |

---

## Hackathon Context

- Solfa Studio was started at Kiroween 2026.
- `.kiro/steering/decisions.md` is the authoritative log for all significant architectural, musical, and product decisions. Record decisions there, not in this document.
- Requirements changes and implementation evidence must also be documented in `decisions.md` or in companion steering files as the project evolves.

---

## Out of Scope (v1)

- Backend services, databases, or user accounts.
- Non-SATB score formats (e.g. orchestral, guitar tab).
- MIDI import/export.
- Real-time collaboration.
- Score editing or notation authoring.
- Grace notes and notes without a `<duration>` (rejected on import with a clear error; D-030).
- More than four voices within a single MusicXML part (rejected on import). Chords are read (D-048): the tones are shown slash-joined and all play. Two to four voices on one staff, such as S/A or T/B with an occasional divisi voice, are separated into one part per voice (D-042, D-044); beats a voice does not write are a rest only where the whole staff rests; elsewhere they are marked "?", nothing is played and the part is flagged "incomplete" (D-044), and assigning SATB roles is open (U-020). Hidden notes on such a staff are rejected.
