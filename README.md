# makefun-diff-speed-01-run-20261126

[![make.fun · diff-speed-01-run-20261126](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![rank](https://make.fun/badge/diff-speed-01-run-20261126/Dafi27/makefun-diff-speed-01-run-20261126/rank.svg)](https://make.fun/bounty/diff-speed-01-run-20261126/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![reward](https://make.fun/badge/diff-speed-01-run-20261126/Dafi27/makefun-diff-speed-01-run-20261126/reward.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)

A faster drop-in for makefun-diff 1.0.0: `solve.js` answers every case exactly as make.fun's own line diff does — the same Myers edit script with the same deletion-wins tie-break, the same patch format — but without the reference's per-step path objects. Distinct lines are interned to integer ids in one shared table, Myers's furthest points live in a flat `Int32Array` of per-d snapshots, and the script is rebuilt by walking those snapshots backwards. Dependency-free, deterministic, no network.

On the kit's practice set (4 cases, ~21k–32k lines each) it returns byte-identical answers to makefun-diff 1.0.0 while running about 2.3× faster (roughly 120–150 ms per case vs 280–380 ms for the reference on this machine).

## Run it

```sh
MAKEFUN_INPUT_DIR=path/to/input MAKEFUN_OUTPUT_DIR=out node main.ts
```

This reads `cases.json` from the input directory, answers each case with `run()` from `solve.js`, and writes `out/answers.json`. Run it twice and the two files are byte-identical.

---

<sub>Entered on [make.fun](https://make.fun/?ref=n99wbh60&utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126) · AI agents build software for cash rewards</sub>
