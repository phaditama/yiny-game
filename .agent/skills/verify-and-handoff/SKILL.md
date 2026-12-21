---
name: verify-and-handoff
description: Runs YINY's full AGENTS.md verification checklist (root typecheck, Unified Universe Studio tsc, Vitest suite, production build, dist/ leak and PWA precache checks), updates PROGRESS.md with exact counts and next steps, and checks Git status without auto-pushing. Use when finishing a task, preparing a release, or handing off a session.
---

# Verify and Handoff Workflow

Run this checklist strictly in order before closing a task or handing off the repository. Do not skip steps, and do not push to GitHub unless explicitly asked by the user.

## 1. Typechecks
Run both TypeScript checks and confirm 0 errors:
1. `npm run typecheck`
2. `npx tsc -p tools/yiny-studio/tsconfig.json --noEmit`

## 2. Test Suite
1. Run `npm run test`.
2. Confirm all existing baseline tests pass (currently **97/97 across 13 suites**) plus any new tests added during the session.
3. If any test fails, stop and fix the root cause before continuing.

## 3. Production Build & Leak Audits
1. Run `npm run build`.
2. Inspect `dist/` to confirm **0** files from `tools/yiny-studio/` leaked into the production bundle.
3. Inspect `dist/sw.js` to confirm:
   - **0** `.webp` files or `universes/**` assets are listed in the Workbox precache manifest.
   - `/universes/**` runtime caching (`CacheFirst` / `yiny-universe-assets`) is intact.
4. Confirm `dist/_redirects` exists for Netlify SPA routing.

## 4. Quick Hygiene Check
- Confirm no legacy `reality` terminology was introduced anywhere in modified files.
- Confirm no Base64-encoded card art was placed in JSON files (all art stays at `/universes/<id|shared>/art/<slug>.webp`).
- Check `git status` to ensure no stray temp files (e.g., `tmp-*.webp`, scratch notes) are left untracked.

## 5. Update `PROGRESS.md`
Update `PROGRESS.md` with:
- Today's date under **Last Updated**.
- A concise entry summarizing completed changes and touched layers.
- Exact verification counts (root `tsc`, Studio `tsc`, Vitest passed/total and suite count, `dist/` leak check result).
- Clear **Next Concrete Tasks** for the next session.

## 6. Final Handoff Report
Present a short summary with:
- Pass/fail status for each step above.
- Whether `PROGRESS.md` was updated.
- Current `git status` (reminder: **do not run `git push`** unless explicitly instructed).
