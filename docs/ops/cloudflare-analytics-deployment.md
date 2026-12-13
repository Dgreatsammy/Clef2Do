# Cloudflare Analytics Beacon Deployment

## Build-time Variable

Cloudflare Workers Builds reads `VITE_CF_BEACON_TOKEN` at build time. The token is inlined into the production bundle during the Vite build step.

## Saving or Changing the Build Variable Does Not Trigger a Rebuild

Saving or updating `VITE_CF_BEACON_TOKEN` in the Cloudflare dashboard (Workers Builds → Settings → Build variable) does **not** automatically rebuild or update the currently deployed bundle. The change is stored but has no effect on the live site until a new build is produced.

## Activating a Changed Value

To activate a changed beacon token, trigger a new Git-connected build:

1. **Retry build** — Use the "Retry build" option in the Cloudflare dashboard if available. This re-runs the latest deployment with the current build variables.
2. **Push a new commit to `main`** — If "Retry build" is not available, push any new commit to the `main` branch. This triggers a new Workers Builds deployment that picks up the updated variable.

## Verification

A **successful deployment** is required before the production site uses the new beacon setting. Confirm the build completes successfully and the deployment status shows as live in the Cloudflare dashboard.
