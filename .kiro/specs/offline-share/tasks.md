# Implementation Plan: offline-share

- [x] 1. Service worker generator, Vite plugin, registration, manifest and icon (Req 1)
- [x] 2. Share score and sample practice links (Req 2)
- [x] 3. Unit tests (Req 3.1)
- [ ] 4. Browser verification of offline behaviour on the real production build (Req 3.2) — needs the release gate
  - Interim evidence (2026-11-14, HeadlessChrome over https with the project's real `serviceWorkerSource` generating `sw.js` for the verification build): the worker installed and precached all 66 files including the lazy parser, sample-registry and audio-engine chunks; "Ready to work offline" shown; with the network disabled the app loaded entirely from the worker, a bundled sample loaded, a MusicXML file imported and playback scheduled notes; the offline notice appeared and cleared. Not yet verified: the real `vite build` output and plugin, the update-ready flow in a browser (the browser tool's request routing stopped after a server restart), installability, `navigator.share` on a phone.
