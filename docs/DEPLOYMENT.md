# Deployment

## Summary

| Item | Value |
|---|---|
| Authoritative repository | `Dgreatsammy/Clef2Do` (public) |
| Production branch | `main` |
| Hosting | Cloudflare Workers Static Assets |
| Worker name | `solfa-studio` (kept on purpose, see `wrangler.jsonc`) |
| Build command | `pnpm run build` (`tsc -b && vite build`) |
| Output directory | `./dist` |
| Deploy mechanism | Cloudflare Workers Builds (Git integration) |
| Production URL | https://solfa-studio.oluwaseunsdr.workers.dev/ |
| Secrets required | None |
| Optional build variable | `VITE_CF_BEACON_TOKEN` (Cloudflare Web Analytics site token) |

The site is static. There is no Worker script, no server code and no runtime secret. `wrangler.jsonc` sets `assets.directory` to `./dist`. Renaming the Worker would change the workers.dev URL, so the name stays `solfa-studio` until a custom domain exists.

## Current state

Production deploys from `Dgreatsammy/Clef2Do` `main` through Cloudflare Workers Builds (Worker `solfa-studio`). The cutover from the private repository is done. Evidence at the time of writing (verified from the GitHub check-run and the live site): the check-run on `main` commit `2f49e5b` is named "Workers Builds: solfa-studio" and succeeded (Build `32f70653-4b6e-4f67-b32b-67802ea37aec`, Version `a3bb4b41-624a-4910-a622-aee9ffa67094`), the live footer shows `· 2f49e5b`, and 40 of 40 fresh requests were served by that build. The traffic percentage in the dashboard has not been seen by us; the owner confirms it (see "Verifying a deploy").

The footer shows `Clef2Do v<version> · <short commit>`. The commit comes from `WORKERS_CI_COMMIT_SHA` (Workers Builds), then `CF_PAGES_COMMIT_SHA`, then `git rev-parse --short HEAD`, else `dev`.

If a build fails, roll back (below) and check the build log. Node must satisfy `^22.12.0 || >=24.0.0` (`engines` in `package.json`).

## Verifying a deploy

After merging to `main`:

1. **Check-run.** On the merge commit in GitHub, open the checks and find "Workers Builds: solfa-studio". It must be successful. Note the Build and Version IDs it shows.
2. **Footer.** Open https://solfa-studio.oluwaseunsdr.workers.dev/ and read the footer. The short sha must equal the merge commit's short sha. Use a private window or hard reload, since the service worker can serve the previous shell for one load.
3. **Beacon.** View the page source (view-source, or `curl` the page) and search for `static.cloudflareinsights.com`. The script tag must be in the HTML itself, before `</body>`, with `data-cf-beacon` set (see `docs/ops/cloudflare-analytics-deployment.md`). If the variable `VITE_CF_BEACON_TOKEN` is not set for the build, there is no beacon, by design.
4. **Dashboard (owner).** In the Cloudflare dashboard, Workers & Pages, **solfa-studio**, **Deployments**: confirm that the new Version has **100%** of traffic and no gradual rollout is pending. We cannot see this from outside.
5. **Smoke test.** The page loads, a library score opens, and after one visit the page still reloads with the network off.

## Legacy repository

`Dgreatsammy/solfa-studio` (private) is the **historical archive and a private mirror of Clef2Do `main`**. It keeps its private investigation branches. It must **not** be the Cloudflare deploy source.

Rules:

- Changes flow from Clef2Do to the legacy repository by pull request. Nothing flows from the legacy repository to Clef2Do except through review in a Clef2Do pull request.
- Private investigation branches and private real-hymn file names must never be copied into Clef2Do.
- The public history replaced private hymn names in a few files (tests and some documents), so a mirror will differ from Clef2Do in those files. Keep the public version when syncing; do not carry private names into the public repository.

Sync procedure (run in a clone of the legacy repository):

1. **Confirm that the legacy repository has no Workers Builds connection.** In the Cloudflare dashboard, Worker **solfa-studio**, **Settings**, **Builds**, the connected repository must be `Dgreatsammy/Clef2Do`. Also check the legacy repository's GitHub checks and installed apps for a Cloudflare connection. Do this **before** merging anything there. A merge into a connected repository could deploy it.
2. Add Clef2Do as a remote and fetch `main`.
3. Create a branch from the legacy `main`, for example `sync/clef2do-<short-sha>`.
4. Merge or cherry-pick the Clef2Do commits. Where the legacy copy of a file holds private names, keep the legacy copy and apply only the new content.
5. Open a pull request in the legacy repository, review the diff for conflicts, and merge it.
6. After merging, confirm that the Cloudflare Worker's Deployments list shows no new deployment caused by the legacy merge.

## Remaining manual actions (owner)

These need your Cloudflare dashboard (and, for the domain, a payment). Dashboard labels change from time to time, so a name below may differ slightly from what you see. Look for the closest match.

### (a) Confirm 100% traffic

See step 4 of "Verifying a deploy". Cost: free.

### (b) Turn on Web Analytics

The site and the build variable are set up (see `docs/ops/cloudflare-analytics-deployment.md`). If you need to redo it:

**What it achieves:** page-view counts, with no cookies and no custom events (D-097).
**Cost:** free.

1. Dashboard, **Analytics & Logs**, **Web Analytics**, **Add a site**.
2. Enter the host `solfa-studio.oluwaseunsdr.workers.dev`. Choose the option without automatic injection (or leave automatic setup off), since workers.dev is not a proxied zone.
3. Copy the site token from the snippet (the value of `data-cf-beacon`'s `token`).
4. Worker **solfa-studio**, **Settings**, **Builds**, **Build variables**: add `VITE_CF_BEACON_TOKEN` with that token. Use a build variable, not a runtime secret, because it is read at build time.
5. Trigger a new build (redeploy).

**Verify:** view-source the live site and search for `static.cloudflareinsights.com`. Open the site a few times, then check that the Web Analytics dashboard shows visits within a few minutes (it can lag longer).

### (c) Register clef2do.app and attach it

**What it achieves:** a short, memorable address for choirs. `clef2do.app` is currently unregistered, so availability and price must be confirmed at purchase.
**Cost:** about $10–20 per year, paid to the registrar.

1. Buy the domain at a registrar (Cloudflare Registrar is simplest).
2. If it is not registered at Cloudflare, add it to Cloudflare as a zone and change the nameservers at the registrar.
3. Worker **solfa-studio**, **Settings**, **Domains & Routes**, **Add**, **Custom domain**, enter `clef2do.app`.
4. Wait for the certificate to be issued.
5. Update `og:url` in `index.html` and any other absolute URLs (README, this file, the Phase 2 documents, the Tally form), then merge.

**Verify:** `https://clef2do.app/` loads over HTTPS with no warning, `https://solfa-studio.oluwaseunsdr.workers.dev/` still works, and the footer shows the same commit on both.

## History

Until the cutover, Workers Builds was connected to the private repository `Dgreatsammy/solfa-studio`, and the same files were copied to Clef2Do by pull request. The cutover moved the Git connection to `Dgreatsammy/Clef2Do`. The legacy repository's last deploy was Build `ccbbc412`, Version `d17e9915`, before the cutover. If the connection ever needs to be redone, use production branch `main`, build command `pnpm run build`, deploy command `npx wrangler deploy` and an empty root directory, grant the Cloudflare GitHub app access to the repository, leave non-production branch builds enabled for previews, leave build variables empty except `VITE_CF_BEACON_TOKEN`, and verify with the section above.

## Preview builds

With non-production branch builds enabled, each pushed branch gets a build and a preview URL shown in the Cloudflare **Deployments** tab and on the commit status. Previews use the same build and the same footer marker, so the marker tells you which commit a preview is.

## Rollback

- **Cloudflare:** Workers & Pages, **solfa-studio**, **Deployments**. Open the earlier good deployment and choose **Roll back to this version**. This takes effect at once and needs no Git change.
- **Git:** `git revert <bad-commit>` on `main` (or revert the merge commit with `-m 1`), push, and let Workers Builds deploy the result. Use this to make the fix permanent after a dashboard rollback, otherwise the next push redeploys the bad code.

Import statistics live in each user's browser, and imported score files are kept only in each user's browser IndexedDB (`clef2do-scores`, D-100, never on the server), so a rollback never touches user data. A later version that changes the database version must keep reading version 1. The service worker cache name is derived from the build content, so users get the rolled-back version after the next load and reload.

## Analytics (optional, off by default)

Set the **build variable** `VITE_CF_BEACON_TOKEN` to a Cloudflare Web Analytics site token to add the page-view beacon. The build writes the script tag into `index.html`; no JavaScript adds it. Create the token in the dashboard: **Analytics & Logs**, **Web Analytics**, **Add a site**. For a `workers.dev` host the site must be added manually and the token copied; automatic injection works only on proxied zones. With the variable unset, the built site contains no beacon and makes no request to cloudflareinsights. Web Analytics supports page views only, not custom events. See decision D-097. The site sets no Content-Security-Policy; if one is added later it must allow `https://static.cloudflareinsights.com` (script) and `https://cloudflareinsights.com` (connect).

## Routes and analytics (D-106)

The pages use hash routes (`#/`, `#/practise`, `#/find`, `#/hymns`, `#/help`), so the deployment and `wrangler.jsonc` need no change and every URL is served by the one `index.html`. Cloudflare Web Analytics lists a **Path** dimension, and its single-page-app support sends a measurement on route changes by the Soft Navigations API, the Navigation API `navigate` event, or by patching `history.pushState` and listening to `popstate` (https://developers.cloudflare.com/web-analytics/get-started/web-analytics-spa/, the page is marked last updated Aug 20, 2026). The documentation does not say whether a change of only the `#` fragment is reported, or whether a fragment is kept in the Path. That is **unverified**, so this project does not rely on it and adds no code, script option or dependency for it. Plan on what is measurable today: total visits, referrers and devices, **not per-page views of Home, Practise, Find a Score, Hymns or Help**. A path (`pushState`) router would make pages distinct paths, but each path then needs a single-page-app fallback in the static assets configuration (`not_found_handling: "single-page-application"` in `wrangler.jsonc`), so that a reload or a shared link to `/find` serves `index.html`. That change is deliberately not made here, and it would also change how the service worker and practice-link hashes meet the routes.

## Custom domain (later)

`clef2do.app` is **not registered**: DNS returns NXDOMAIN under `.app`, so no custom domain is possible yet. When a domain is chosen:

1. Check availability and buy it from a registrar (Cloudflare Registrar is simplest). Note that `.app` domains are HTTPS-only, which suits this site.
2. If the domain is not at Cloudflare, add it to Cloudflare as a zone and change the nameservers at the registrar.
3. In **Workers & Pages**, **solfa-studio**, **Settings**, **Domains & Routes**, choose **Add**, then **Custom domain**, and enter the domain. Cloudflare creates the DNS record and certificate.
4. Update `og:url` in `index.html`, the production URL in `README.md` and this file, and add the domain to the Web Analytics site (a proxied zone then gets automatic beacon injection, so `VITE_CF_BEACON_TOKEN` can be removed).
5. Keep the workers.dev URL working as a fallback, or set a redirect. Consider renaming the Worker only after the domain is live.
