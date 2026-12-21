# Agent instructions

## Git workflow

- Work directly on `dev`; use a short-lived feature branch only for large or risky changes and merge it back into `dev`.
- After completing a task and confirming the checks below pass, commit and push to `dev` (`git push origin dev`) without waiting to be asked.
- Never push to `main` or `prod` unless the user explicitly asks for promotion.
- Promotion is fast-forward only and requires an explicit user request:
  - `dev` → `main`: `git push origin dev:main`
  - `main` → `prod`: `git push origin main:prod`
- Never force-push any branch. If a push is rejected, stop and report instead of rewriting history.
- Merge any hotfix made on `main` or `prod` back into `dev`.

## Checks

Before pushing, run the checks relevant to the change:

- Backend: `npm run typecheck` and `npm test`
- Web: `npm run typecheck:web` and `npm run test:web`
- Docker (when the Dockerfile or lockfiles change): `docker build -t openremote:ci .`

Run the backend and web checks for every change; CI also builds the Docker image on every push.
