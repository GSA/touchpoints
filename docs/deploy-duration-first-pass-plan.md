---
title: "Deploy duration first-pass improvement plan"
description: "Low-friction plan for measuring and reducing CircleCI deploy duration."
status: "draft"
tier: 2
last_updated: "2026-10-22"
---

# Deploy Duration First-Pass Improvement Plan

## Context

Production deploys already require deliberate release tag creation and publishing,
so this plan does not add a production approval gate. The goal is to improve
deploy duration with low-friction, repo-local changes before considering heavier
options such as a custom CircleCI deploy image.

The first pass should favor measurement and small maintainability improvements
over workflow redesign. The selected approach is slightly richer timing: add
phase-level timing in `.circleci/config.yml` and targeted elapsed-time reporting
inside the deploy scripts.

## Goals

- Identify where deploy time is spent before optimizing.
- Keep changes small and easy to revert.
- Avoid changing deploy order or release controls.
- Avoid introducing a custom CircleCI image in the first pass.

## Non-Goals

- Add a production approval gate.
- Skip migrations conditionally.
- Change Sidekiq/web deploy order.
- Replace the deployment lock mechanism.
- Introduce new external dependencies.

## Proposed Work

### 1. Add Job-Level Timing Markers

File: `.circleci/config.yml`

Add start/end timing around the main deploy job phases:

- `Install-cf-cli`
- `migrate.sh`
- `deploy-sidekiq.sh`
- `deploy.sh`

Also print a short deploy header with useful identifiers:

- deploy environment
- `CIRCLE_SHA1`
- `CIRCLE_TAG`
- `CIRCLE_WORKFLOW_ID`

Expected outcome:

- CircleCI logs show elapsed time for each top-level deploy phase.
- Staging and production deploy timings can be compared without external tools.
- Deploy behavior remains unchanged apart from logging.

Verification:

- Trigger one staging deploy.
- Confirm each deploy phase logs elapsed seconds.
- Confirm the deploy still completes successfully.

### 2. Add Targeted Script-Level Timing

Files:

- `.circleci/migrate.sh`
- `.circleci/deploy-sidekiq.sh`
- `.circleci/deploy.sh`

Add minimal elapsed-time reporting around the most useful internals:

- Cloud Foundry login/setup
- migration app staging and task launch
- Sidekiq `cf push`
- web `cf push`

Avoid broad instrumentation inside `.circleci/cf-deploy-helpers.sh` during the
first pass. The existing helper polling output already provides useful progress
signals for lock acquisition, active deployments, deployment completion, and task
completion.

Expected outcome:

- Logs distinguish local setup time from Cloud Foundry push and wait time.
- The team can tell whether deploy duration is dominated by CircleCI setup,
  migration execution, worker rollout, or web rollout.

Verification:

- Confirm each script still exits non-zero on failure.
- Confirm timing logs appear for successful and failed phases without masking the
  original failure.

### 3. Extract CF CLI Installation Into a Reusable CircleCI Command

File: `.circleci/config.yml`

Create a reusable CircleCI command, for example `install_cf_cli`, and replace the
duplicated `Install-cf-cli` blocks in:

- `deploy`
- `cron_tasks`

This change is primarily maintainability-oriented. It is not expected to reduce
runtime by itself, but it makes a later switch to a custom image or different
installation method easier.

Expected outcome:

- Duplicate CF CLI install logic is removed.
- `cf -v` is still printed in both jobs.

Verification:

- Validate the CircleCI config parses.
- Run a deploy job and a cron job, or otherwise confirm both jobs still install
  and invoke `cf` successfully.

### 4. Audit Workspace Usage Before Slimming It

File: `.circleci/config.yml`

Current state:

- The `build` job persists the entire repository workspace with `paths: - .`.
- The `test` and `deploy` jobs attach that workspace.

First-pass action:

- Audit which files and directories `test` and `deploy` actually require from the
  build workspace.
- Defer aggressive slimming until timing data shows workspace transfer is a real
  contributor.

Likely candidates that may need to remain available:

- application code
- `.circleci/` scripts
- Cloud Foundry manifests
- `vendor/bundle`
- precompiled assets
- Rust native build output
- lockfiles and runtime configuration needed during deploy

Expected outcome:

- Workspace slimming is informed by evidence instead of guesswork.
- The first pass avoids accidentally omitting files needed by deploy or tests.

Verification for any later workspace reduction:

- `test` still runs without unexpected reinstalls.
- `deploy` still has all manifests, scripts, assets, native artifacts, and app
  code required by `cf push`.
- Workspace persist/attach timing improves measurably.

## Evaluation Criteria

After one or two staging deploys with timing logs, use the data to decide the
next step:

- If `Install-cf-cli` is a small fraction of deploy time, do not introduce a
  custom image yet.
- If workspace transfer is negligible, leave workspace persistence alone.
- If migrations dominate, evaluate migration-path optimizations separately.
- If web rollout dominates, inspect Cloud Foundry manifest/runtime behavior.
- If Sidekiq rollout dominates, inspect worker app settings and deploy strategy.

## Suggested Implementation Order

1. Add job-level timing markers in `.circleci/config.yml`.
2. Add targeted script-level timing in the deploy scripts.
3. Extract the repeated CF CLI install block into a reusable CircleCI command.
4. Review timing data from at least one staging deploy.
5. Only then consider workspace slimming or deeper deploy changes.

## Risk Assessment

- Timing instrumentation is low risk if it only adds logging and preserves exit
  behavior.
- Extracting the CF install block is low risk if the command remains behaviorally
  equivalent.
- Workspace slimming is the highest-risk item and should wait for timing data and
  a dependency audit.

Deploy pipeline timing — touchpoints-staging-migrations

|	Phase	| Duration	| Source	| Status |
| -- | -- | -- | -- |
| cf login + acquire_deploy_lock |	Unknown	| Not yet pulled from CircleCI log	| Open — has a hardcoded sleep 5 floor (cf-deploy-helpers.sh:61) plus 2 CF API round-trips, but never measured |
| Manifest apply	| 4s	| Push log, 14:06:36→14:06:40	| Confirmed |
| Local packaging (zip)	| 7s |	Push log, 14:06:40→14:06:47	| Confirmed |
| Upload to CAPI |	5s |	Push log, 14:06:47→14:06:52	| Confirmed |
| CAPI "processing files" wait	| 15s	| Push log, 14:06:52→14:07:07	| Confirmed |
| Staging (buildpack run) — subtotal |	47s	| Push log, 14:07:07→14:07:54	| Confirmed |
| ↳ Ruby/bundler/rubygems install |	~7s	| 14:07:16→14:07:23	| Confirmed, buildpack-cached, not improvable further |
| ↳ bundle install (gems) |	~1s |	14:07:23→14:07:24	| Confirmed fast; BUNDLE_WITHOUT fix verified working (159 vs 162 gems) but not the time driver |
| ↳ Finalize → unexplained gap |	22s	| 14:07:26→14:07:48	| Unresolved — largest single chunk in staging; suspected cell-side droplet packaging, not confirmed |
| ↳ Droplet/cache upload |	6s	| 14:07:48→14:07:54	| Confirmed |
| Task container creation	| 0.24s	| Task log, 14:18:18.28→14:18:18.52	| Confirmed |
| Container created → pre-start scripts invoked	| 5.7s	| Task log, 14:18:18.52→14:18:24.24	| Confirmed — likely droplet fetch to the task's (possibly different) cell |
| .profile.d setup (build_widget_renderer.sh) |	0.44s |	Task log |	Confirmed; degrades gracefully now that the gem is excluded |
| Rails boot → first app output	| 1.63s | Task log, 14:18:24.68→14:18:26.31	| Confirmed |
| Migration check (advisory lock → schema query → unlock → exit) |	~2s	| Task log, 14:18:26.31→14:18:28.23	| Confirmed — no pending migrations, fast as expected |
| wait_for_task polling overhead	| ≥20s dead wait	| CircleCI log: 2× "RUNNING; waiting 10s" before "SUCCEEDED"	| Confirmed structurally (2 full sleep 10 cycles); exact seconds not yet timestamped |

What's resolved vs. still open
- Resolved: gems/widget_renderer were never the real cost (row 6b) — the BUNDLE_WITHOUT change is still worth keeping (removes cold-cache compile risk) but doesn't move the needle here.
- Resolved, fix identified: row 13, the polling interval — you're making that change now.
- Open, no fix proposed yet: row 6c (22s unexplained staging gap) and rows 1/7 (lock acquisition, task scheduling) — none of these have been investigated to the point of a concrete fix. Worth treating as separate follow-up items if you want to keep shaving time after the polling fix lands, rather than something to act on today.