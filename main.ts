// Entry point: reads every case from /input/cases.json (a JSON array of
// { id, input }), answers each one alone with solve.js's run, and writes
// /output/answers.json: a JSON array of the answers, one per case and in the
// cases' order.
//
// V8's incremental marking is turned off before solve.js loads, as the house
// baseline does: it keeps the garbage collector from interrupting the timed
// work, and this program allocates nothing it needs to collect mid-case.
//
// Paths come from MAKEFUN_INPUT_DIR / MAKEFUN_OUTPUT_DIR when set, else the
// standard /input and /output. Every path is built from those roots, never
// from the process's working directory.

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { setFlagsFromString } from 'node:v8';
import { dirname, join, resolve } from 'node:path';

setFlagsFromString('--no-incremental-marking');

const { run } = await import('./solve.js');

const inputDir = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const outputDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
const inputFile = resolve(join(inputDir, 'cases.json'));
const outputFile = resolve(join(outputDir, 'answers.json'));

const cases = JSON.parse(readFileSync(inputFile, 'utf8'));
const answers = [];
for (const c of cases) answers.push(run(c.input));
mkdirSync(dirname(outputFile), { recursive: true });
writeFileSync(outputFile, JSON.stringify(answers), 'utf8');
