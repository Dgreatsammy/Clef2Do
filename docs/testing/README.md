# Browser smoke test

`browser-smoke.mjs` runs the main user flows in real browser engines against a production build. It is not part of vitest, and it adds no dependencies. Playwright must already be installed (globally, or set `PLAYWRIGHT_DIR`).

```
pnpm run build
node docs/testing/browser-smoke.mjs --acapella                # serves ./dist itself, runs every engine that can launch
node docs/testing/browser-smoke.mjs --base https://example.workers.dev/ --engines chromium,firefox,webkit
```

Options: `--engines chromium,android,firefox,webkit` (default all), `--serve DIR`, `--base URL`, `--acapella` (also loads the 8 MB ACAPELLA bank), `--detail` (print passing details), `--only CHECK-ID` (run one check; the others show as not testable; for repeating a flaky-looking check), `--out FILE.json`. Exit code is 1 if any check fails or the page logs an error.

Engines: `chromium` (1280×800), `android` (Chromium with a 412×915 Pixel-style viewport, devicePixelRatio 2.6, touch, Android Chrome user agent), `firefox`, `webkit`. An engine that cannot launch (browser not installed, or missing system libraries) is reported as NOT RUN, never as passed. Install them with `npx playwright install firefox webkit` (and `install-deps` on Linux). `CHROMIUM_PATH` selects a specific Chromium binary.

Checks: pages, hymn in sol-fa/staff/both views, `.musicxml`/`.xml`/`.mxl` import, Synth and Pipe Organ playback (AudioContext starts after a gesture, sources start), Play/Pause/Resume/Stop, tempo, loop, Solo, My Part, part selection, note highlight and follow-scroll (staff view), horizontal-and-vertical follow (a generated four-part score with long lyrics, in the sol-fa, staff and combined views: scrollLeft of the sideways container moves, the highlighted notes stay in its visible box and clear of the fixed bars in 95% of samples sideways and 90% vertically, no jitter, a scroll by hand pauses following and it resumes), ACAPELLA (with `--acapella`), practice links and Copy link, saved scores and reload, service worker and offline reload, layout at 360×740, 412×915 and 1280×800 (horizontal overflow, text under 12 px; controls under 44 px are listed, not failed).

Limits of a headless run: no audio device (Web Audio runs, nothing is heard), no real touch scroll physics, no real mobile keyboard, file picker, or share sheet, and Linux WebKit is not iOS Safari.

## Owner-side checks on real devices

Do these on a real Android phone (Chrome) and a real iPhone (Safari), on the live site, once on mobile data and once on Wi-Fi.

1. Open the site and each page (Home, Practise, Find a Score, Hymns, Help). Nothing scrolls sideways; text is readable without zooming.
2. Open a library hymn. Switch Sol-fa, Staff and sol-fa, Staff.
3. Press Play with Synth. Sound starts on the first tap (iPhone: with the silent switch off, and again with it on).
4. Pause, Play to resume, Stop. Change tempo with the slider. Turn Loop on.
5. Choose Pipe Organ and play. Then choose ACAPELLA; note how long "ready" takes and whether it plays.
6. Solo each of Soprano, Alto, Tenor, Bass, and use My Part. Check the right voice sounds.
7. During playback in Staff view, check all four parts' highlighted notes stay on screen as it scrolls. Lock the screen and unlock mid-play: does playback recover?
8. Import a `.musicxml` and a `.mxl` from Files or Downloads. Check the picker lets you select them. Reload; open the saved score.
9. Open a share link (`#library=...&part=Alto&shift=2`) from a message app; use Copy link and Share score.
10. Add to Home Screen / install. Open it from the icon. Turn on airplane mode, close and reopen the app: the hymn and a saved score still work.
11. Rotate to landscape and back; switch to another app and return during playback.
12. Check the Recorder/"Sing or hum a melody" microphone permission prompt and result.

Report back for each device: model, OS version, browser version, which item numbers failed, what you saw or heard, whether it happened every time, and a screenshot or screen recording. For item 5, add the time to "ACAPELLA is ready".
