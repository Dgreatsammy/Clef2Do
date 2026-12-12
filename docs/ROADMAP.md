# Roadmap

Phase 1 (foundation) is complete on this branch: opt-in analytics hook, local import statistics, branding clean-up, footer build marker, documentation. Phases 2 to 7 below are ordered by priority. The order and tasks were drafted from the open items in `README.md`, `.kiro/steering/decisions.md` and `docs/`; the owner should confirm or reorder them.

## Phase 2: Move deployment to Clef2Do

- Follow the cutover steps in `docs/DEPLOYMENT.md` and confirm the live footer shows a Clef2Do commit.
- Confirm preview builds appear for Clef2Do branches.
- Archive the private repository's Cloudflare connection after verification.

## Phase 3: Validate with real choirs

- Share the live link with two or three choirs and use the checklist below.
- Collect answers through the feedback form: https://tally.so/r/4a7O8r
- Record findings as new decisions or open items in `decisions.md`.
- Optional: create a Web Analytics site token and set `VITE_CF_BEACON_TOKEN` to see visits.

### Choir validation checklist

- [ ] A singer opens one of their own scores and finds their part within a minute.
- [ ] The sol-fa matches what the singer expects in their tradition (syllables, octave marks, chromatic names).
- [ ] The singer's part plays back clearly with "Solo" or "My part".
- [ ] The tempo can be set to a speed the singer can follow.
- [ ] Transposing to a comfortable key works and the syllables stay the same.
- [ ] The print-out is usable at rehearsal.
- [ ] It works on the singer's phone, including offline.
- [ ] Anything that failed to import is reported with its on-screen error message (never the score itself unless the owner agrees).
- [ ] The singer says what they would change first.

## Phase 4: Import coverage

- Read the "Import statistics on this device" counts from volunteers' devices and rank failure codes.
- Improve the error messages and guidance for the most common codes.
- Reduce rejected structures where a safe, accepted musical reading exists; each change needs a decision.
- Add regression fixtures that are free of private data.

## Phase 5: Practice experience

- Keep the last imported scores on the device (opt-in, local only) so they survive a reload.
- Loop a chosen bar range; count-in before playback.
- Hold fermatas in playback (open item U-022).
- Make the staff follow playback in "both" mode.

## Phase 6: Staff notation gaps

- Tuplet brackets, grace notes, C and cut-time symbols, slanted beams.
- Clearer layout for more than two voices on one staff.
- Avoid sideways scrolling for wide scores on phones.

## Phase 7: Library, domain and polish

- Add library entries with clear redistribution rights (open item U-023).
- Choose and register a domain, then follow the domain steps in `docs/DEPLOYMENT.md`.
- Replace the placeholder app icon with a Clef2Do mark, and remove unused scaffold images from `public/` and `src/assets/`.
- Test the mobile file picker and the organ sound on real devices.
