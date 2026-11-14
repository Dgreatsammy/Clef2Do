# Requirements Document — offline-share

Decisions: D-001, D-013, D-027, D-038 (offline), D-039 (sharing).

## Requirement 1: Offline (D-038)

1. `build/serviceWorkerPlugin.ts` SHALL be a Vite plugin with no new dependency that, after a production build, writes `sw.js` into the output directory listing every output file (HTML, JS chunks including the lazily loaded parser, sample registry and audio engine, CSS, the manifest and icons) and a cache version derived from their contents.
2. The generated worker SHALL precache those files on install, serve precached files cache-first, answer navigation requests with the cached `index.html` when offline, delete caches of older versions on activation, and leave all other requests to the network without caching them. It SHALL never cache or fetch user score content.
3. The worker source SHALL be produced by a pure function (`build/serviceWorkerSource.ts`) that is unit tested.
4. `src/pwa/registerSW.ts` SHALL register the worker only in production builds where service workers are supported, and SHALL report when an updated version is waiting so the app can show "A new version is ready. Reload to update." with a reload button.
5. `public/manifest.webmanifest` and an app icon SHALL be linked from `index.html` so the app is installable. The Vite starter favicon SHALL be replaced by a Solfa Studio icon.
6. The app SHALL show whether it is ready for offline use, and when the device is offline it SHALL say that importing files from the device and the bundled samples still work.

## Requirement 2: Sharing (D-039)

1. WHEN a score is loaded, a "Share score" action SHALL share the loaded score unchanged (the original file, or the sample's MusicXML as `<name>.musicxml`) with `navigator.share({ files })` where `navigator.canShare({ files })` is true, and otherwise SHALL download it.
2. FOR bundled samples, a "Copy link" action SHALL copy a URL whose fragment holds the sample name, the transposition shift and the "my part" choice. Opening such a URL SHALL load that sample and apply the settings; invalid values SHALL be ignored with no error.
3. No URL, query string, fragment or network request SHALL contain the content or file name of a user's own score.
4. Cancelling the share sheet SHALL not show an error.

## Requirement 3: Verification

1. The worker source generator, fragment parsing and building, and the share fallback logic SHALL be unit tested.
2. Offline behaviour SHALL be verified in a real browser against the real production build once dependencies install (release gate).
