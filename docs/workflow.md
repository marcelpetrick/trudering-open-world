# General workflow

This is the project owner's general workflow, recorded on 2026-12-14. It applies together with [AGENTS.md](../AGENTS.md).

**Project exceptions:**

- **No Docker image or GHCR publishing unless it is really needed.** The game is a static site on GitHub Pages, so a container is not needed right now (see [visions.md](visions.md) W-06).
- The vision file of this project is [docs/visions.md](visions.md).
- Phase 1 is research only (W-01). The implementation steps below start in phase 2.

## Rules

1. Read [docs/visions.md](visions.md) and understand the goal. Make a plan and implement everything described there. Make routine decisions yourself, and keep working until the whole vision is done and the product works.
2. Work directly on `main`. Use git properly:
   - atomic commits with Conventional Commit messages;
   - semantic versioning: every commit bumps the patch version, and major features bump the minor version;
   - every commit must pass the pipeline before it is committed and pushed;
   - push continuously.
3. Set up `localPipeline.sh` as early as possible. It runs all tests, linting, formatting, type and static checks, coverage and builds, and later the e2e checks. Keep test coverage at **95% or more**; [AGENTS.md](../AGENTS.md) raises this floor to 99%. GitHub Actions mirror the local pipeline and stay green.
4. Write small reusable scripts for repeated tasks, and document every script.
5. Make the local version work first. *(Docker and GHCR publishing only if needed; see the exceptions above.)*
6. Use GPLv3 (GPL-3.0-or-later). Keep the `LICENSE` file and add copyright and license headers where appropriate.
7. Keep `README.md` up to date:
   - badges in the style of `myLastFmPlayer`: pipeline, release, license, language and coverage;
   - setup, testing, pipeline and usage;
   - at least one real screenshot of the UI.
8. Use unit, integration and end-to-end tests where appropriate. Do not skip requirements.
9. Before finishing a phase:
   - review the branch and fix all issues;
   - update the GitHub "About" text and topics;
   - check every item in [docs/visions.md](visions.md);
   - run the full local pipeline;
   - make sure GitHub Actions are green, everything is pushed, and the working tree is clean.
