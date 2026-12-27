# General workflow

This is the project owner's general workflow, recorded on 2026-12-14. It applies together with [AGENTS.md](../AGENTS.md).

**Project exceptions:**

- **No Docker image or GHCR publishing unless it is really needed.** The game is a static site on GitHub Pages, so a container is not needed right now (see [visions.md](visions.md) W-06).
- The vision file of this project is [docs/visions.md](visions.md).
- Phase 1 was research only (W-01). It is done; the steps below apply now.
- Rule 2 changed: work happens on a `wip/<task>` branch, and `main` moves to its commit when CI is green ([AGENTS.md](../AGENTS.md#subagent-workflow-this-project)).

## Rules

1. Read [docs/visions.md](visions.md) and understand the goal. Make a plan and implement everything described there. Make routine decisions yourself, and keep working until the whole vision is done and the product works.
2. Work directly on `main`. Use git properly:
   - atomic commits with Conventional Commit messages;
   - semantic versioning: every commit bumps the patch version, and major features bump the minor version;
   - every commit must pass the pipeline before it is committed and pushed;
   - push continuously.
3. Set up `localPipeline.sh` as early as possible. It runs all tests, linting, formatting, type and static checks, coverage and builds, and later the e2e checks. Keep test coverage at **95% or more**; [AGENTS.md](../AGENTS.md) raises this floor to 99%, and REQ-045 sets the gates to 100% of lines ([gates](testing.md#coverage-gates)). GitHub Actions mirror the local pipeline and stay green.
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

## Release and deploy

1. Check that the [`github-pages` environment](https://github.com/marcelpetrick/trudering-open-world/settings/environments) allows the tag pattern `v*`.
2. On `main`, bump [VERSION](../VERSION) to the next minor version with patch zero. Do not release a patch version: What's new has no entry for it. In the same commit, add the entry of this version at the top of [src/ui/releases.ts](../src/ui/releases.ts): 1 to 5 bullets of at most 90 characters on what a player can see or do, without `released`. The unit tests fail without the entry. Run `./localPipeline.sh` and wait for `localPipeline: PASS`. Commit the version change and push `main`.
3. From the release commit, create and push the tag `vX.Y.Z` using the exact value in `VERSION`.

   ```sh
   tag="v$(cat VERSION)"
   git tag -a "$tag" -m "Release $tag" && git push origin "refs/tags/$tag"
   ```

4. Open the [Release workflow run](https://github.com/marcelpetrick/trudering-open-world/actions/workflows/release.yml) for the tag. Expect 15 to 25 minutes: the check of the tag, then the ten test jobs of CI and the build at the same time, then `Publish the GitHub release` and `Deploy to GitHub Pages`. Wait until all jobs are green. If one is red, see [When a release job fails](#when-a-release-job-fails). The [release page](https://github.com/marcelpetrick/trudering-open-world/releases) lists the build zip, `SHA256SUMS`, an SBOM in SPDX and in CycloneDX format and a changelog. The SBOM lists all that is in the zip: the game, the packages and each source of data, textures and sounds. The build job makes and checks both files with [tools/sbom.py](../tools/sbom.py), and the publish job stops when one is missing. To make and check them yourself, run `npm run build`, then `.venv/bin/python -m zipfile -c coverage/game.zip dist/.` and `.venv/bin/python tools/sbom.py coverage/game.zip`. It is done when it prints one line with "valid" for each file.
5. Open the [game on GitHub Pages](https://marcelpetrick.github.io/trudering-open-world/) using the deploy job's environment URL. Check that the scene loads and its version matches the tag: it stands small at the foot of a desktop window, beside the credit. Record the screenshot in the [deployment timeline](timeline.md).
6. Write the time of the release into its entry in [src/ui/releases.ts](../src/ui/releases.ts), for example `released: "2026-12-22T14:49:32Z"`. This command prints it:

   ```sh
   gh release view "v0.17.0" --json publishedAt --jq .publishedAt
   ```

   Use the tag of your release. Copy the time as it is: it is UTC, not Munich time, and a time in the future fails a test. Raise the patch version in `VERSION`, commit the change and push `main`. It is done when `npx vitest run tests/unit/ui/releases.test.ts` passes. Until the next deploy, What's new on the site shows the start time of the release build. If GitHub never published the release, delete its entry and move the bullets to the next one.

The [release workflow](../.github/workflows/release.yml) builds `dist/` once, without a cache. The release zip and the site come from this one build. The tests build the game themselves, with the same release time. Pushes to branches and pull requests run CI; a tag runs only the release.

### When a release job fails

Open the run and choose **Re-run jobs**, then **Re-run failed jobs**. It repeats the failed jobs and the jobs behind them with the same commit and the same release time. You need no new tag. GitHub offers this for 30 days.

| Red job | What is public | What to do |
|---|---|---|
| `Check the tag` | nothing | The tag is not `v` + `VERSION`. Delete the tag, then tag the right commit. A repeat does not help. |
| `Release test (...)` | nothing | Read the log. Browser jobs also attach `playwright-report-...`. For a slow machine or a network error, re-run the failed jobs. For a defect, fix it on `main` and release the next minor version. |
| `Build the release files` | nothing | Read the log. When it says "has no entry", a shipped file, package or credit is missing in [sbom_sources.toml](../tools/sbom_sources.toml): fix it on `main` and release the next minor version. Otherwise re-run the failed jobs. |
| `Publish the GitHub release` | nothing, or the complete release | Re-run the failed jobs. An interrupted upload leaves a draft that only the project sees; [publish_release.sh](../tools/publish_release.sh) finishes it. |
| `Deploy to GitHub Pages` | the release; the site still shows the old version | Re-run the failed jobs. |

Do not choose **Re-run all jobs** after the release is public. It makes another build, and `Publish the GitHub release` then stops with "already published with other files". The release and the site stay as they are.

Do not re-run the deploy job of an old release: it puts the old version back on the site.
