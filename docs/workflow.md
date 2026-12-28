# General workflow

This is the project owner's general workflow, recorded on 2026-12-14. It applies together with [AGENTS.md](../AGENTS.md). [How the work runs](#how-the-work-runs) shows it in diagrams, from the first research to the release.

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

## How the work runs

This part shows the way of a wish from the owner to the live game. The exact rules are in [AGENTS.md](../AGENTS.md#subagent-workflow-this-project); when the two differ, AGENTS.md wins.

Three roles work together:

| Role | What it does |
|---|---|
| **Owner** | Gives the wishes, decides what the game does, and says stop or go. |
| **Coordinator** | Plans, writes the briefs, checks the results, commits, merges and releases. |
| **Subagents** | Research, build or review one task each, in a folder of their own. Up to eight run at the same time. They never commit. |

### Overview

The diagram shows the phases of one wish and the ways back.

```mermaid
flowchart TD
    wish["Wish of the owner"] -->|"is written down"| research["1. Research"]
    research -->|"facts and a design"| plan["2. Plan"]
    plan -->|"briefs"| build["3. Implement"]
    build -->|"result and report"| review["4. Review"]
    review -->|"findings"| build
    review -->|"nothing serious left"| merge["5. Check and merge"]
    merge -->|"a check is red"| build
    merge -->|"a group is ready"| release["6. Release"]
    release -->|"the owner plays it"| wish
```

### 1. Research

Understand first, then plan. Measure; do not assume.

1. Write the wish with its date into the feedback log of the [plan](plan.md#owner-feedback-log).
2. Read the requirements, the code and the last CI runs. Look for work that exists already.
3. Find the cause or the best way: measure, count, look at pictures, read the source of a library.
4. Write the design: what changes, which files, which numbers, how to test it, and what can go wrong.
5. Have the design attacked in a fresh context. Correct it until no finding of high or medium severity is left.

It is done when each claim of the design has a source or a measurement.

```mermaid
flowchart TD
    wish["Wish"] -->|"date and words"| log["Feedback log in plan.md"]
    log --> read["Read requirements, code and CI runs"]
    read --> measure["Measure and compare"]
    measure --> design["Write the design"]
    design --> attack{"Attack in a fresh context"}
    attack -->|"high or medium finding"| design
    attack -->|"a decision for the owner"| ask["Ask, and name the choice that applies without an answer"]
    ask --> design
    attack -->|"nothing serious"| ready["Design is ready"]
```

### 2. Plan

1. Give each wish a [requirement](requirements.md) with an ID and a check that can fail.
2. Cut the design into small tasks. Two tasks that run at the same time never share a file.
3. Write the order, the decisions and the risks into the [plan](plan.md).
4. Write one brief for each task: outcome, files, checks and form of the report.

### 3. Implement

Each task has its own git worktree on a branch `wip/<task>`.

```mermaid
sequenceDiagram
    participant C as Coordinator
    participant S as Subagent
    participant W as Worktree of the task
    C->>W: makes it from main
    C->>S: gives the brief
    loop for each behavior
        S->>W: writes a test and sees it fail
        S->>W: makes the smallest change that passes
        S->>W: cleans up and runs the tests again
    end
    S->>C: report with result, files, evidence and open points
    C->>W: reads the change and runs the checks
    Note over C,S: A report is input, not proof
```

If a subagent cannot finish a task, the coordinator finishes it.

### 4. Review

Another subagent, who did not write the change, reads it in a fresh context. It looks for wrong behavior in rare states, work that grows without a limit, tests that cannot fail, and rules that are broken.

```mermaid
flowchart TD
    change["Finished change"] --> review["Review in a fresh context"]
    review --> finding{"Findings?"}
    finding -->|"high or medium"| fix["Test that shows the fault, then the repair"]
    fix --> review
    finding -->|"low and cheap"| fix
    finding -->|"low, for later"| note["Write it into plan.md with the reason"]
    finding -->|"none"| ok["Ready to merge"]
    note --> ok
```

There is a review for each task before its merge, one for the whole branch before each release, and one for the architecture once per release. The results are in [reviews](reviews).

### 5. Check and merge

1. Run the lint, the document checks and the tests that reach the change ([tests by risk](../AGENTS.md#working-style-owner-2026-12-24)).
2. Commit one coherent change at a time, with the ID of its requirement and a higher patch version.
3. Push the branch. Twelve CI jobs run the same [localPipeline.sh](../localPipeline.sh).
4. When all twelve are green on this commit, move `main` to it. There is no merge commit.
5. Remove the worktree and the temporary files.

```mermaid
flowchart LR
    local["Lint and the tests that reach the change"] -->|"green"| commit["Commit on wip/task"]
    commit -->|"push"| ci{"Twelve CI jobs"}
    ci -->|"red"| cause["Find the cause and fix it"]
    cause --> local
    ci -->|"all green"| main["main moves to this commit"]
    main --> clean["Remove the worktree"]
```

A red pipeline comes first. Do not repeat a failed run without knowing why it failed.

### 6. Release

When a group of features is on `main` and CI is green, the next minor version follows. The commands are in [Release and deploy](#release-and-deploy).

```mermaid
flowchart TD
    group["Features on main, CI green"] --> compare["Measure the speed and compare the pictures"]
    compare -->|"slower or worse"| repair["Repair, or ask the owner"]
    repair --> compare
    compare -->|"as good or better"| docs["Compare the documents with the game, review the branch"]
    docs --> version["Raise VERSION, write What's new"]
    version -->|"push the tag"| check["Check the tag"]
    check --> tests["Twelve test jobs"]
    check --> bundle["Build the release files once"]
    tests -->|"green"| publish["Publish the GitHub release"]
    bundle --> publish
    publish -->|"same build"| pages["Deploy to GitHub Pages"]
    pages --> live["Play the live game, add the timeline entry and the release time"]
```

## Release and deploy

1. Check that the [`github-pages` environment](https://github.com/marcelpetrick/trudering-open-world/settings/environments) allows the tag pattern `v*`.
2. On `main`, bump [VERSION](../VERSION) to the next minor version with patch zero. Do not release a patch version: What's new has no entry for it. In the same commit, add the entry of this version at the top of [src/ui/releases.ts](../src/ui/releases.ts): 1 to 5 bullets of at most 90 characters on what a player can see or do, without `released`. Write the same bullets in all four languages: English in `changes`, and Croatian (`hr`), simplified Chinese (`zh`) and German (`de`) in `texts`. Use the words of the game for its things ([src/text](../src/text)). The unit tests fail without the entry. The unit tests and the build fail when a language or a bullet is missing, or when there are too many bullets or one is too long. Run `./localPipeline.sh` and wait for `localPipeline: PASS`. Commit the version change and push `main`.
3. From the release commit, create and push the tag `vX.Y.Z` using the exact value in `VERSION`.

   ```sh
   tag="v$(cat VERSION)"
   git tag -a "$tag" -m "Release $tag" && git push origin "refs/tags/$tag"
   ```

4. Open the [Release workflow run](https://github.com/marcelpetrick/trudering-open-world/actions/workflows/release.yml) for the tag. Expect 15 to 25 minutes: the check of the tag, then the twelve test jobs of CI and the build at the same time, then `Publish the GitHub release` and `Deploy to GitHub Pages`. Wait until all jobs are green. If one is red, see [When a release job fails](#when-a-release-job-fails). The [release page](https://github.com/marcelpetrick/trudering-open-world/releases) lists the build zip, `SHA256SUMS`, an SBOM in SPDX and in CycloneDX format and a changelog. The SBOM lists all that is in the zip: the game, the packages and each source of data, textures and sounds. The build job makes and checks both files with [tools/sbom.py](../tools/sbom.py), and the publish job stops when one is missing. To make and check them yourself, run `npm run build`, then `.venv/bin/python -m zipfile -c coverage/game.zip dist/.` and `.venv/bin/python tools/sbom.py coverage/game.zip`. It is done when it prints one line with "valid" for each file.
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
