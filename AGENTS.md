# Project instructions

Assign independent work and review to sub-agents in parallel when their scopes do not overlap. Give each agent a clear outcome and file scope. Integrate the results and run the combined checks in the main session.

Use a lower-cost model for clearly scoped, low-risk work such as listing references or applying a mechanical change with a clear check. Use a stronger model for unclear requirements, architecture, risky changes, and final review.

Ask an advisor for a recommendation when a project rule is unclear, conflicting, or clearly obsolete. The agent may replace obsolete guidance such as Python 2 with the latest compatible, supported stable release allowed by the project’s long-term support policy. Record the recommendation and reasoning. Ask a human to resolve incompatible stakeholder requirements or approve changes to required behavior.

Ask for user approval before choosing an implementation approach, changing agreed behavior, publishing material, expanding scope, or taking an irreversible action. Make routine decisions within an approved approach, such as naming a local variable.

Follow the documented project technologies. Record any new technology and why it fits before introducing it.

Use these languages and frameworks: Shell, Python. When a task clearly needs a more domain-specific language, such as a query, shader, build, or hardware description language, use it and record why.

Prefer open-source tools where feasible. Honor explicit exceptions from the project or user, and record why an exception is needed.

Write Unicode-compliant code. Read and write text as UTF-8. Do not assume one byte or one code point per visible character: count, cut, and compare text by grapheme where users see it, and normalize text before comparing it. Test with accents, non-Latin scripts, and emoji.

Use Semantic Versioning for releases. Bump MAJOR for an incompatible public API change, MINOR for backward-compatible functionality, and PATCH for backward-compatible fixes. Update the version and release notes when preparing a release.

Use established tools for the project’s language. For Python, use Ruff for linting and Black for formatting. Choose one formatter per language to avoid conflicting rewrites, and run lint and format checks in the pipeline.

Pin exact resolved dependency versions in version-controlled files. Use the most recent stable release of each library, framework, and toolchain, looked up in its registry, never a pre-release. Update regularly and keep each update only when the full pipeline passes. For each deferred update, record the requirement or failing check that blocks it.

Use Conventional Commits, for example `fix(parser): handle an empty field`. Keep each commit to one coherent change, include its tests, and put unrelated cleanup in a separate commit. Name the change and reference its requirement when one exists.

Keep the full commit message under 300 characters. Count the subject, body, footers, and all internal line breaks, including blank lines. The maximum is 299 characters.

Keep credentials out of committed files, commit messages, examples, logs, and generated artifacts. Use placeholders in examples and configure real secrets through the project’s approved secret store.

Write instructions like a flight manual. Use familiar words, short sentences, and concrete actions. Explain unfamiliar terms when they are needed, and state how the reader can see that each action is complete.

Record new user inputs and decisions in version-controlled Markdown under the project’s documentation directory. Link the intended outcome and decision rationale to a stable requirement, its implementation, an acceptance check, and the evidence. Use Git for the timestamp and make the checks reproducible from a clean checkout. Name the affected requirement ID in each commit message that implements or changes it.

Challenge requirements before implementation and review every atomic commit. Look for ambiguous goals, counterexamples, missing failure cases, and unsupported claims. Record the reviewed commit SHA, findings, evidence, and how each finding was resolved outside that commit. Reproduce the checks independently from a clean checkout when possible and mark any unverified claim. After each planning change and each implementation iteration, check that the result still fits the requirements and the plan, and repeat the review until it does or a person decides.

Keep a README.md in the repository root. Describe its purpose, installation, usage, how to build and test it, and its license. Show the user interface or output in screenshots, and replace them when it changes so they match the current release. Put at least three badges at the top: pipeline status, license, and latest release. Add coverage or other badges only when a check keeps them current.

License the project under GNU GPL v3 or later (GPL-3.0-or-later). Keep the full license text in LICENSE, start each source file with SPDX-License-Identifier: GPL-3.0-or-later, and check that every dependency license is compatible before adding it.

Release from a version tag through the pipeline, not from a developer machine. Build from the tagged commit and attach: the build artifacts for every supported target; a SHA-256 checksum file for those artifacts; a software bill of materials (SBOM) in SPDX or CycloneDX format; a changelog generated from the Conventional Commits since the previous release.

Keep the requirements in version-controlled Markdown. Give each one a unique ID, its source, a priority, and a testable acceptance criterion. Resolve ambiguous or conflicting requirements before implementing them and record each assumption. Map every requirement to the unit, integration, end-to-end, or acceptance tests that verify it, and review the list whenever the scope changes.

Write unit tests for isolated behavior. Check important results, edge cases, and errors with small, repeatable inputs.

Write integration tests for interactions across real module, process, or storage boundaries. Use controlled fixtures and verify the inputs, outputs, and failures on each side of the boundary.

Run end-to-end tests through the normal entry point of a built application. Follow a complete user journey and check its final result and important failure paths.

Agree on an observable acceptance check for each user outcome. Run it under the stated conditions and link the result to its requirement. Automate each check and run it in the pipeline; for any check that stays manual, record why.

Prefer repeatable automated checks. Start with the project’s declared list of supported build targets, then compare it with CI jobs and their results. Build and test each supported target, flag missing or skipped results, and document any manual checks and why they remain.

Run a GitHub Actions pipeline (.github/workflows/) on every push and pull request. Build the project and run lint and format checks for every language in the repository, including Markdown, shell scripts, YAML, and the workflow files themselves. Fail the pipeline on any finding.

Do not run mutation tests, and do not add them to the pipeline or CI. The game comes first ([D-030](docs/decisions.md#decisions), owner, 2026-12-24). This rule also wins over a maintenance checklist that asks for a mutation score: report that step as "deferred by the owner" and go on with the release. Only the owner can lift it.

Never write code or tests that can signal a process they did not start. Before a kill, check that the pid is above 1: the pids 0, 1 and -1 can reach every process of the user. In a test with a fake process, replace the kill call itself. On 2026-12-24 a test in another project broke this rule and ended the whole desktop session.

Require at least 99% executable-line coverage of project-owned production source. Exclude tests, dependencies, and generated outputs. Document and justify any further exclusions before enabling the gate. Join coverage from the required suites and compare executed lines divided by eligible lines without rounding. Fail below the minimum and pass at or above it. Treat the minimum as a floor: cover new code as completely as practical and justify each line left untested.

Start from a clean clone. Obtain pinned dependencies, configure the environment, build from repository sources, run every applicable pipeline job, and inspect the results for all declared targets. Document external prerequisites and required secret names, and run without relying on a developer machine or untracked files.

Provide localPipeline.sh in the repository root. From a fresh clone it installs the pinned dependencies, configures and builds the project, and runs every test, lint, and analysis step. It stops with a nonzero exit code at the first failure. CI calls the same script, so a local pass predicts the CI result.

For each new behavior or defect, write one test first and confirm that it fails for the expected reason. Make the smallest change that passes it, then refactor and rerun the relevant suite. Keep the test runnable against both the prior and changed behavior.

Document the architecture with C4. Start with a system context view showing users, the system boundary, and external systems. Use a container view for applications, data stores, and their responsibilities. Add component or code views when a design question needs them, and verify every relationship against the documented design or revision.

Keep editable Mermaid blocks in version-controlled Markdown. State each diagram’s purpose and label its relationships. For C4 views, state the view level and scope. Verify the diagram renders in the intended viewer and update it when the architecture changes.

## Subagent workflow (this project)

Run implementation and review tasks as subagents, up to eight at a time. Think before you use brute force: find the cause or the best way first, then run only what gives an answer:

0. **Plan.** For a group of owner wishes, first write the plan in [docs/plan.md](docs/plan.md): what each task delivers, the order, the decisions the owner must make, and the risks. Check the plan against the code before the work starts, and correct it when a check proves it wrong.
1. **Prepare.** Create a git worktree on a `wip/<task>` branch from `main`.
2. **Brief.** Write a brief with the outcome, the files the subagent may touch, the checks that must pass, and a report format (result, files, evidence, open points).
3. **Run.** The subagent works only in its worktree. It never commits, pushes or tags.
4. **Check.** The coordinator reads the report and the diff, runs the lint, the document checks and the tests that reach the change (rule 13 of the working style), and has the change reviewed in a fresh context.
5. **Commit and merge.** The coordinator commits on the `wip/<task>` branch (Conventional Commit, requirement ID, patch bump) and pushes it. When all CI jobs are green on that commit, the coordinator moves `main` to it without a merge commit, pushes `main`, and removes the worktree.
6. **Fall back.** If a subagent cannot finish a task, the coordinator does it directly.
7. **Parallel work.** Use only the subagent accounts the owner currently allows. At most eight subagents run at the same time (owner, 2026-12-26; four before), and only when their file scopes do not overlap and the memory of the machine allows it. Each brief lists the files it may touch.
8. **Clean up.** After each merge, remove the worktree, its installed packages and any downloads and scratch files of the task.
9. **Owner feedback.** Every new owner wish goes into the feedback log in [docs/plan.md](docs/plan.md) with the step that handles it. The coordinator updates the status table after each merge.
10. **Git safety.** A subagent works and runs its checks only in its own worktree. It never sets `GIT_DIR` or `GIT_WORK_TREE`, never uses `git stash`, and never copies the repository elsewhere. After each run the coordinator checks that `git config --get core.worktree` prints nothing ([incident](docs/reviews/2026-12-16.md#incident-tests-wrote-into-the-real-repository)).
11. **Usage limits.** When every allowed subagent account has reached its usage limit, the coordinator finishes and documents the work in progress, starts nothing new, and waits until an account is free again or the owner says to continue.

Project files, commits and release notes describe this only as "subagents" or "reviewed in a fresh context". They never name a specific tool or model. Silence all sound output during runs.
The current plan is in [docs/plan.md](docs/plan.md).

### Working style (owner, 2026-12-24)

1. **Delegate.** Subagents do the work: features, fixes, tests, documents and reviews. The coordinator plans, writes the briefs, checks, commits, merges and releases. Choose the model by the task: a strong one for design, features and reviews, a cheaper one for clear mechanical work.
2. **Understand first.** Read the wish, the requirements, the code and the last CI runs before planning. Measure; do not assume. Continue work that exists instead of starting it a second time.
3. **Plan with a verdict, decisions and risks.** Write each decision of the owner into [docs/plan.md](docs/plan.md) with its date. Ask only what is really the owner's to decide, and name the choice that applies without an answer.
4. **Attack the plan.** A subagent in a fresh context looks for wrong assumptions, missing failure cases and effects on other tasks. Correct the plan until a pass finds nothing of high or medium severity.
5. **Review the branch before each release.** Review everything that the branch adds to `main` in a fresh context. Fix every finding of high or medium severity, and the low ones when that is cheap; write down the others with the reason.
6. **Reports are input, not proof.** Check each claim that a merge or a release relies on.
7. **Release in small steps.** When a group of features is merged and CI is green, release the next minor version. Do not wait for the rest of the plan.
8. **A red pipeline comes first.** Find the cause, fix it, and only then go on. Do not repeat a failed run without knowing why it failed.
9. **Say what is left.** Each status report names what is done, what runs, and what waits for the owner.
10. **Review in between.** Do not wait for the release. Review the code of each finished task in a fresh context before its merge. Once per release, review the architecture of the whole game: borders between the modules, rules that must hold in many places, who frees what. Write the findings into [docs/reviews](docs/reviews), and each one that stays open into [docs/plan.md](docs/plan.md) with the step that fixes it.
11. **Faster and prettier with each release.** Before each release, measure the scenes of [docs/perf.md](docs/perf.md) and compare the pictures with the release before. Do not release a version that is slower or looks worse, unless the owner says yes.
12. **Documents are part of the release.** Before each release, compare every document with the merged game: [README.md](README.md) with its screenshots, this file, the plan, the requirements, the decisions, the architecture and the test table. Look at each picture and GIF of the README, and take it again when the game looks different now. Correct what is old before the tag (owner, 2026-12-25 and 2026-12-30).
13. **Test by risk, and test everything once per release** (owner, 2026-12-28, [D-049](docs/decisions.md#decisions)). For each task run the type check, the lint and the unit tests that reach the changed files (`npx vitest related --run <files>`). When the game loop, the memory, the driving or the police changes, run the browser tests of that part too. CI runs the full suite before `main` moves and before each release.
14. **Do not push to a branch while CI runs on it,** unless the run is no longer needed: a new push cancels the older run.
15. **Review and profile each larger release** (owner, 2026-12-30). Review all changes since the release before, with at most twenty findings, and mend all of them. Profile the busiest scenes and mend the worst bottleneck. Change the architecture when that is the cause. The numbers go into [docs/perf.md](docs/perf.md).
16. **Record posts and clips in the repository.** Clips with their credits go to [docs/media](docs/media/README.md). Name what was staged, and claim only what the game does.

The work is complete when the plan shows every step as done, CI and the release are green, and no worktree of a finished task is left.

## Pipeline on GitHub (this project)

CI runs the same `./localPipeline.sh` in twelve parallel jobs, each with a limit of 45 minutes, 40 of them for the browser tests ([D-026](docs/decisions.md#decisions)): `PIPELINE_PART=checks` (every step except the browser tests), `PIPELINE_PART=e2e` with `PW_SHARD=1/3`, `2/3` and `3/3` (the full-game tests), `PIPELINE_PART=drive` with `PW_SHARD=1/4` to `4/4` (the full-game tests about vehicles, errands and the police), and with `PW_SHARD=1/2` and `2/2` each `PIPELINE_PART=touch` (the browser tests on touch devices, and the driving and movement scenes) and `PIPELINE_PART=scenes` (the scenes with a reference picture and the production check). Each job takes 6 to 16 minutes; renew the shares when one takes longer ([how](docs/testing.md#share-the-tests-between-the-ci-jobs)). Locally, run `./localPipeline.sh` without these settings; it runs every step. The CI run is complete when all twelve jobs are green. A tag does not start CI: the release runs the same twelve jobs. Change the jobs in [ci.yml](.github/workflows/ci.yml) and [release.yml](.github/workflows/release.yml) together.

## Releases and deploys (this project)

GitHub Pages deploys only from a release. To release and deploy:

1. Set `VERSION` to the next minor version (for example `0.3.0`) and commit it as `chore(release): ...`.
2. In the same commit, add the entry of the version to [src/ui/releases.ts](src/ui/releases.ts): 1 to 5 bullets for players in all four languages, no time. After the release, write its time there ([how](docs/workflow.md#release-and-deploy)).
3. Run `./localPipeline.sh` and push `main`.
4. Tag the commit `v<version>` and push the tag.
5. The release workflow runs the same jobs as CI and builds once. When all are green, it publishes the GitHub release with its assets and deploys the same build to Pages. Expect 15 to 25 minutes. If a job is red, use "Re-run failed jobs"; you need no new tag ([how](docs/workflow.md#when-a-release-job-fails)).

The release is complete when the release page lists the zip, `SHA256SUMS`, the SBOM and the changelog, and the Pages URL shows the new version in the small line at the foot of a desktop window, beside the credit.

## Progress timeline (this project)

After every GitHub Pages deploy or visible step, add an entry to [docs/timeline.md](docs/timeline.md):

1. Take a screenshot of the deployed game and save it as `docs/img/timeline/v<version>.png`.
2. Add a section with the version, the UTC timestamp and the screenshot.
3. Commit it with `docs(timeline): ...`.

The entry is complete when the screenshot shows in the rendered Markdown on GitHub.

Made with AgentsTemplateMaker v0.7.3 from https://github.com/marcelpetrick/AgentsTemplateMaker
