# Decisions

Owner decisions, with the reason and where each is implemented. Git holds the timestamp.

| ID | Date | Decision | Reason | Affects |
|---|---|---|---|---|
| D-001 | 2026-12-14 | The game client is **TypeScript + Three.js (WebGL2 `WebGLRenderer`), built by Vite**. The data pipeline stays Python 3.14. Rapier is added only if needed. | Smallest engine download, the best glTF, Meshopt and KTX2 tooling, fast on phones, testable with Vitest and Playwright, GPL-compatible licences. Comparison in [tech.md B19](tech.md#b19-runtime-technology-decision-d-001-w-12). | W-12, REQ-001 |
| D-002 | 2026-12-14 | New repository **trudering-open-world** with the full history. | The first name contained the "GTA" trademark ([review](reviews/2026-12-14.md)). | W-11 |
| D-003 | 2026-12-14 | **Motorbike left out for now.** Walking and a simple car come first. | Simplest first setup (V-08). | V-04, REQ-007 |
| D-004 | 2026-12-14 | **Hybrid look:** the real orthophoto on the ground, colour-graded; clean, slightly stylised buildings with roof colours from the orthophoto and procedural facades. | Recognisable, cheap on phones, and hides orthophoto artefacts. Recipe in [tech.md B18](tech.md#b18-performance-devices-and-look-research-2026-12-14). | REQ-001 |
| D-008 | 2026-12-14 | **Touch controls are our own small Pointer Events module** (floating left stick, right-side look drag, mode-specific buttons). nipplejs 1.0.4 (MIT) is the fallback. | Small, dependency-free, pure core that can be unit-tested to 99 %; covers the look area and buttons, which nipplejs does not. Best-practice research 2026-12-14 (layout, safe areas, Pointer Events, iOS quirks). | REQ-015 |

## D-003: Motorbike left out for now

REQ-007 stays in the list with priority C (deferred). It comes back only when the owner asks for it.
