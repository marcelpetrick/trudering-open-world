# Vision

This file records the product vision from the project owner's own words, as given on 2026-12-14. Git history gives the timestamps. Later decisions are in [decisions.md](decisions.md), and the state of each wish is in [requirements.md](requirements.md).

## Goal

Build a browser game inspired by the Kudowa-Zdrój open world
(<https://quesma.com/blog/i-talked-my-hometown-into-a-3d-game-with-an-old-echo-dot/>),
set in Munich **Trudering / Waldtrudering**.

## Wanted

- **V-01** Runs in the browser.
- **V-02** Real buildings, from public geodata.
- **V-03** Nice forests (Truderinger Wald).
- **V-04** Cars: start with **one car** and **one motorbike**. More cars later. *(2026-12-14, D-003: the motorbike is left out for now; walking and a simple car first.)*
- **V-05** A walking (pedestrian) mode.
- **V-06** Walking companions: a **red, chubby cat** and a **skinny, white cat**.
- **V-07** First focus area: Trudering, **1 km radius around the Turnerschule** (Grundschule an der Turnerstraße 46, Waldtrudering).
- **V-08** Simplest first setup: walking mode plus one car.

## How we work

- **W-01** Phase 1 is investigation only: find out how the original was built and which public data exists. Implementation comes later.
- **W-02** Data research goes in [docs/research.md](research.md). Technical research and the plan go in [docs/tech.md](tech.md).
- **W-03** Hosting on GitHub, GitHub Pages and GitHub Actions.
- **W-04** Atomic commits with Conventional Commit messages. Every commit bumps the version.
- **W-05** Follow [AGENTS.md](../AGENTS.md) and [docs/workflow.md](workflow.md).
- **W-06** No container or Docker image unless it is really needed.
- **W-07** No voice assistant hardware (the original used an Echo Dot).
- **W-08** Never mention the names of AI assistants in the project.
- **W-09** Tooling uses **Python 3.14**, not earlier.
- **W-10** Versions stay below 1.0.0: only bump minor and patch, until the owner says otherwise.
- **W-12** For the game runtime, use whatever technology is best suited for a high-performance browser game; Python is not required there. The final choice needs owner approval ([AGENTS.md](../AGENTS.md)).
- **W-13** Clean room: take nothing from the Kudowa game, whose code has no licence. That means no code, data files, models, textures or tuning values. Only public facts and general ideas may be used; everything is written from scratch.
- **W-11** Push the current state to GitHub (<https://github.com/marcelpetrick/trudering-open-world>) with a minimal README. Owner decision 2026-12-14: the project moved here from the first repo name, which contained the "GTA" trademark. The full history moved with it.
