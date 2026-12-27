# AGENTS.md

## Branching Policy

This repository maintains **only two branches** both locally and on `origin`:

- `main`: the primary / production branch.
- `dev`: the sole development branch.

Rules:

1. Do **not** create extra feature, fix, or topic branches (e.g., `feat/*`, `fix/*`, `chore/*`). Do all development directly on `dev`.
2. When changes are ready to release, merge `dev` into `main` (for example, via a PR from `dev` to `main`) and **keep `dev` intact** — never pass `--delete-branch` when merging `dev`.
3. Never leave additional local or remote branches behind.

## Project Layout

- `src/`: Cloudflare Worker backend (`npm run typecheck`, `npm run build`).
- `admin/`: React + TypeScript + Vite frontend (`cd admin && npm run build && npm run lint`).
- `schema/`: Cloudflare D1 SQL schema and migrations.
