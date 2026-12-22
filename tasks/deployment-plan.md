# Stock Vision deployment plan

> Historical. The public demos have been off since December 21, 2026
> ([record](deployment-history.md)).

This document records the original Render rollout. Vercel now forwards API
requests to Hostless. See the [current hosted preview runbook](../README.md#review-a-hosted-preview)
and the [Hostless collector plan](intraday-pilot-plan.md) for subsequent work.

Use Render Free for the public sample demo and FastAPI. Use Vercel Hobby for
GitHub PR previews of the Vite frontend. The existing root Docker image serves
both the API and the built frontend, so the Render URL also works as a complete
demo and a fallback if a Vercel preview fails.

## Deployment order

1. Verify the container locally and deploy it as a Render Free web service.
2. Route the Vercel frontend's same-origin `/api/*` requests to the Render API.
3. Verify the hosted browser flow and publish the setup and recovery instructions.

The [deployment checklist](deployment-todo.md) records settings, evidence,
and PR boundaries. Start each implementation PR from freshly fetched `main`.
Use the repository's
`pr` and `create-pr` skills, and use `commit-message-storyteller` for focused
Conventional Commits. The user reviews and merges each PR.

## Data and cost

- Both public URLs serve the bundled `synthetic-sample` data. Keep the yfinance
  pilot private while access and display rights are being verified.
- Render Free sleeps when idle. Measure the first request after sleep as well as
  a warm request through Vercel. Confirm Free and Hobby in the dashboards and
  keep within included usage. Render can suspend service or builds at limits
  without a payment method. [Render Free](https://render.com/docs/free) ·
  [Vercel Hobby](https://vercel.com/docs/plans/hobby)
- When market data is ready, plan a separate collector that refreshes a shared
  snapshot. Review credentials, display rights, durable storage, and hosting
  cost before connecting it to a public deployment. This rollout needs only the
  read-only sample bundled into the image.

## Checks and recovery

Use existing GitHub Checks and Docker smoke for source changes. Record the
Render deploy commit, Vercel preview commit, and hosted smoke evidence on the
PR. Use the on-demand Hosted Render smoke workflow for the public demo and
exercise the rewrite in the protected Vercel preview. If a failure exposes a
coverage gap, add a focused regression check and record the failure and passing
rerun. Keep live provider calls out of shared CI.

If Render fails, inspect its deploy and runtime logs and verify the health
route directly. Redeploy the last known-good commit if the deployment regresses.
If only Vercel fails, compare the preview API response with the direct Render
response, then inspect the preview build or rewrite. Share the Render demo URL
while the preview is being repaired.
