# Implementation Plan: offline-share

- [x] 1. Service worker generator, Vite plugin, registration, manifest and icon (Req 1)
- [x] 2. Share score and sample practice links (Req 2)
- [x] 3. Unit tests (Req 3.1)
- [ ] 4. Browser verification of offline behaviour on the real production build (Req 3.2) — needs the release gate
  - Interim evidence (2026-11-14, HeadlessChrome over https with the project's real `serviceWorkerSource` generating `sw.js` for the verification build): the worker installed and precached all 66 files including the lazy parser, sample-registry and audio-engine chunks; "Ready to work offline" shown; with the network disabled the app loaded entirely from the worker, a bundled sample loaded, a MusicXML file imported and playback scheduled notes; the offline notice appeared and cleared. Final-review fixes re-verified the same way with real offline (no request routing, network disabled): the `addAll` worker cached all 67 files; a practice link `#sample=alleluia&shift=2&part=Alto` opened offline showed A major (from G major) with My part = Alto, playback sounded the transposed chord with the other parts at 0.25 gain, and a later sample click did not re-apply the link. Not yet verified: the real `vite build` output and plugin, the update-ready flow in a browser (unit-tested only), installability, `navigator.share` on a phone.
