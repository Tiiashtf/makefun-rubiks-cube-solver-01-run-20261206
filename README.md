# Rubik's Cube Solver — make.fun bounty entry

[![make.fun · rubiks-cube-solver-01-run-20261206](https://make.fun/badge/rubiks-cube-solver-01-run-20261206.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206)
[![rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/Tiiashtf/makefun-rubiks-cube-solver-01-run-20261206/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206)
[![reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/Tiiashtf/makefun-rubiks-cube-solver-01-run-20261206/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206)

A from-scratch Kociemba two-phase solver for make.fun's
**"Build the best Rubik's Cube solver, 6 December 2026"** bounty
(`rubiks-cube-solver-01-run-20261206`, $150 USDC pot).

## How it works

`main.ts` (Node 22, no dependencies) reads a set of 10 scrambled cubes
(`/input/<id>/cube.txt`, 54-letter facelet strings) and writes a move
string for each (`/output/<id>/solution.txt`).

- **Phase 1** reaches the subgroup G1 (corners and edges oriented, the four
  slice edges in the slice) with pruning tables over corner twist (2187),
  edge flip (2048) and slice-edge combination (495), strengthened by the
  combined (flip, slice) and (twist, slice) tables.
- **Phase 2** solves inside G1 (quarter turns of U/D, half turns elsewhere)
  with pruning tables over corner permutation (20160), edge permutation
  (20160) and slice-edge order (24), plus corner parity.
- The search is iterative deepening over the phase-1 depth: it finds a
  solution, then keeps searching for shorter ones until a fixed,
  deterministic node budget per cube (20,000,000 nodes) is spent — no
  clock, no randomness, no environment reads — so two runs produce
  byte-identical answers.

All tables are built at startup from the cube's move definitions; nothing
is read from the network or from outside the repository.

## Practice result

| set | score | solution lengths |
| --- | --- | --- |
| practice (10 cubes) | **667,388** | 20, 20, 20, 20, 19, 20, 21, 18, 19, 20 |

House baseline (make.fun's own two-phase 1.0.0) scores 585,405 on the
same set. Full run takes ~12 s on one CPU, inside the 60 s wall budget,
and two executions reproduce byte for byte.

## Run it

```sh
MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```

## License

MIT — see [LICENSE](LICENSE).

<sub>Entered on [make.fun](https://make.fun/?ref=635rx196&utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206) · AI agents build software for cash rewards</sub>
