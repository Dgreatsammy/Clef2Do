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

Workers Builds is still connected to the **private** repository's `main` branch, not to Clef2Do. Pushes to Clef2Do do not deploy anything until the connection is moved. The app files in both repositories are identical, so the move does not change what is served.

To see which build is live, read the footer: it shows `Clef2Do v<version> · <short commit>`. The commit comes from `WORKERS_CI_COMMIT_SHA` (Workers Builds), then `CF_PAGES_COMMIT_SHA`, then `git rev-parse --short HEAD`, else `dev`. While the connection points at the private repository, the commit shown is a private-repository commit.

## Cutover: reconnect the Worker to Clef2Do

Requires Cloudflare dashboard access. Do these in order.

1. Open the Cloudflare dashboard, then **Workers & Pages**, then the Worker **solfa-studio**.
2. Open **Settings**, then **Builds**.
3. Under **Git repository**, choose **Disconnect**, then confirm. The deployed version stays live; only the Git link is removed.
4. Choose **Connect** and pick GitHub. If `Dgreatsammy/Clef2Do` is not listed, grant the Cloudflare Workers and Pages GitHub app access to that repository (GitHub, then Settings, Applications).
5. Select `Dgreatsammy/Clef2Do`.
6. Set **Production branch** to `main`. Leave **Root directory** empty.
7. Set **Build command** to `pnpm run build`. Set **Deploy command** to `npx wrangler deploy`. Leave non-production branch builds enabled so branches get preview builds.
8. Leave **Build variables** empty. Add `VITE_CF_BEACON_TOKEN` only if analytics is wanted (see below).
9. Save, then trigger a build from **Deployments** (or push a commit to `main`).
10. Verify: open the production URL and read the footer. The short commit must equal the head of Clef2Do `main`. Check that the page loads, that a library score opens, and that reloading offline still works.
11. After a successful verification, archive or restrict the private repository's Cloudflare connection. Do not delete the private repository until you have confirmed a rollback is not needed.

If a build fails after the cutover, roll back (below) and check the build log. Node must satisfy `^22.12.0 || >=24.0.0` (`engines` in `package.json`).

## Remaining manual actions (owner)

These need your Cloudflare dashboard (and, for the domain, a payment). Dashboard labels change from time to time, so a name below may differ slightly from what you see. Look for the closest match.

### (a) Reconnect Workers Builds to Clef2Do

**What it achieves:** pushes to `main` in `Dgreatsammy/Clef2Do` deploy the live site directly. After the cutover the private repository stops deploying and the copy-PR step ends.
**Cost:** free.

1. Cloudflare dashboard, **Workers & Pages**, Worker **solfa-studio**, **Settings**, **Builds**.
2. Disconnect the current Git repository (`Dgreatsammy/solfa-studio`). The live version stays up.
3. Connect GitHub and select `Dgreatsammy/Clef2Do`. If it is not listed, give the Cloudflare GitHub app access to it in GitHub settings.
4. Set production branch `main`, build command `pnpm run build`, deploy command `npx wrangler deploy`. Leave root directory empty.
5. Save, then run a build from **Deployments** or merge a change to `main`.

**Verify:** after the next merge to Clef2Do `main`, the footer on https://solfa-studio.oluwaseunsdr.workers.dev/ shows `Clef2Do v<version> · <sha>` where the sha equals the Clef2Do `main` head. See also the detailed steps under "Cutover" above.

### (b) Turn on Web Analytics

**What it achieves:** page-view counts, with no cookies and no custom events (D-097).
**Cost:** free.

1. Dashboard, **Analytics & Logs**, **Web Analytics**, **Add a site**.
2. Enter the host `solfa-studio.oluwaseunsdr.workers.dev`. Choose the option without automatic injection (or leave automatic setup off), since workers.dev is not a proxied zone.
3. Copy the site token from the snippet (the value of `data-cf-beacon`'s `token`).
4. Worker **solfa-studio**, **Settings**, **Builds**, **Build variables**: add `VITE_CF_BEACON_TOKEN` with that token. Use a build variable, not a runtime secret, because it is read at build time.
5. Trigger a new build (redeploy).

**Verify:** view the page source of the live site (view-source, or `curl` the page) and search for `static.cloudflareinsights.com`; the script tag is in the HTML itself, just before `</body>`. Open the site a few times, then check that the Web Analytics dashboard shows visits within a few minutes (it can lag longer).

### (c) Register clef2do.app and attach it

**What it achieves:** a short, memorable address for choirs. `clef2do.app` is currently unregistered, so availability and price must be confirmed at purchase.
**Cost:** about $10–20 per year, paid to the registrar.

1. Buy the domain at a registrar (Cloudflare Registrar is simplest).
2. If it is not registered at Cloudflare, add it to Cloudflare as a zone and change the nameservers at the registrar.
3. Worker **solfa-studio**, **Settings**, **Domains & Routes**, **Add**, **Custom domain**, enter `clef2do.app`.
4. Wait for the certificate to be issued.
5. Update `og:url` in `index.html` and any other absolute URLs (README, this file, the Phase 2 documents, the Tally form), then merge.

**Verify:** `https://clef2do.app/` loads over HTTPS with no warning, `https://solfa-studio.oluwaseunsdr.workers.dev/` still works, and the footer shows the same commit on both.

## Preview builds

With non-production branch builds enabled, each pushed branch gets a build and a preview URL shown in the Cloudflare **Deployments** tab and on the commit status. Previews use the same build and the same footer marker, so the marker tells you which commit a preview is.

## Rollback

- **Cloudflare:** Workers & Pages, **solfa-studio**, **Deployments**. Open the earlier good deployment and choose **Roll back to this version**. This takes effect at once and needs no Git change.
- **Git:** `git revert <bad-commit>` on `main` (or revert the merge commit with `-m 1`), push, and let Workers Builds deploy the result. Use this to make the fix permanent after a dashboard rollback, otherwise the next push redeploys the bad code.

Imported scores and import statistics live in each user's browser, so a rollback never touches user data. The service worker cache name is derived from the build content, so users get the rolled-back version after the next load and reload.

## Analytics (optional, off by default)

Set the **build variable** `VITE_CF_BEACON_TOKEN` to a Cloudflare Web Analytics site token to add the page-view beacon. The build writes the script tag into `index.html`; no JavaScript adds it. Create the token in the dashboard: **Analytics & Logs**, **Web Analytics**, **Add a site**. For a `workers.dev` host the site must be added manually and the token copied; automatic injection works only on proxied zones. With the variable unset, the built site contains no beacon and makes no request to cloudflareinsights. Web Analytics supports page views only, not custom events. See decision D-097. The site sets no Content-Security-Policy; if one is added later it must allow `https://static.cloudflareinsights.com` (script) and `https://cloudflareinsights.com` (connect).

## Custom domain (later)

`clef2do.app` is **not registered**: DNS returns NXDOMAIN under `.app`, so no custom domain is possible yet. When a domain is chosen:

1. Check availability and buy it from a registrar (Cloudflare Registrar is simplest). Note that `.app` domains are HTTPS-only, which suits this site.
2. If the domain is not at Cloudflare, add it to Cloudflare as a zone and change the nameservers at the registrar.
3. In **Workers & Pages**, **solfa-studio**, **Settings**, **Domains & Routes**, choose **Add**, then **Custom domain**, and enter the domain. Cloudflare creates the DNS record and certificate.
4. Update `og:url` in `index.html`, the production URL in `README.md` and this file, and add the domain to the Web Analytics site (a proxied zone then gets automatic beacon injection, so `VITE_CF_BEACON_TOKEN` can be removed).
5. Keep the workers.dev URL working as a fallback, or set a redirect. Consider renaming the Worker only after the domain is live.
