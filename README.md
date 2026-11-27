# diff-speed-01

[![make.fun · diff-speed-01-run-20261126](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![rank](https://make.fun/badge/diff-speed-01-run-20261126/junyisolri-eng/diff-speed-01/rank.svg)](https://make.fun/bounty/diff-speed-01-run-20261126/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![reward](https://make.fun/badge/diff-speed-01-run-20261126/junyisolri-eng/diff-speed-01/reward.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)

A fast drop-in for makefun-diff 1.0.0, for the
[diff-speed-01-run-20261126](https://make.fun/bounty/diff-speed-01-run-20261126)
bounty: `solve.js`'s `run({ old, new })` returns exactly the patch makefun-diff
returns for those two texts, as one JSON string, and `main.ts` answers every
case in `/input/cases.json` and writes the answers to `/output/answers.json`.

## How it works

The program is Myers's greedy search, re-implemented to match makefun-diff's
rule exactly — not just to produce a shortest script:

- Lines are cut after every `\n` (`\r` is part of its line); a last line with
  no `\n` is a line too; two lines are equal only when they are the same code
  units, newline or its absence included.
- The common prefix is kept, then the common suffix of what is left.
- Between them, the greedy search keeps, on each diagonal, the path that
  reaches furthest into the old text, and when a deletion and an insertion
  reach the same point it takes the deletion's; it never moves past either
  text's end, prunes no edge diagonal, and follows every run of equal lines as
  far as it goes; the first path to reach both ends is the script.
- The patch is then built exactly as makefun-diff builds it: one header line,
  hunks of up to 3 kept lines around each change run, runs at most 6 kept lines
  apart sharing a hunk, deletions before insertions in a run, and a `%` line
  after a line that ends its text with no newline.

## Why it is faster

Speed comes from what the reference spends its time on, not from a different
answer:

- Lines are interned to small integer ids once (so every comparison in the
  search is one integer compare), with separate maps for lines that end in
  `\n` and the one line that does not.
- The search keeps its furthest-x table in a single `Int32Array` with one
  snapshot per edit depth for the backtrack — no object per step, no linked
  list of path components — and each step reads the table once, carrying the
  deletion predecessor from the previous diagonal.
- The patch is built with plain array pushes and one join, and
  `--no-incremental-marking` keeps the garbage collector out of the timed work.

On the kit's practice set (4 cases, 21k–32k lines each, ~3.5k–4k changed
lines), the diff itself runs in about 95–115 ms per case against the
reference's ~290–350 ms in the same run — roughly 3× faster — with
byte-identical output on every case, and 3,073 random fuzz cases (empty texts,
missing trailing newlines, CRLF, swaps, moved blocks, all-duplicate lines)
match the reference with 0 failures.

## Files

| File | What it is |
| --- | --- |
| `main.ts` | Entry point: reads `/input/cases.json`, answers each case, writes `/output/answers.json` |
| `solve.js` | The diff: `run({ old, new })` returns makefun-diff's patch as one string |
| `package.json` | Marks the package as an ES module |
| `README.md` | This file |
| `LICENSE` | MIT |

## Run it

```sh
MAKEFUN_INPUT_DIR=./practice/input MAKEFUN_OUTPUT_DIR=./out node main.ts
```

Node 22, standard library only. No dependencies, no network.
