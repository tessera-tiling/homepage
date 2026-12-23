#!/usr/bin/env node
// The licence page (src/data/EULA.txt) shows the agreement that the official packages ship.
// That agreement is crates/tessera-pro/EULA.txt of the public tessera-tiling repository, which the CI of this site does not check out, so
//  - CI compares the page with the digest of the agreement it was copied from;
//  - where the agreement is on disk, the two texts are compared, so a change on that side fails too.
// Usage: check-agreement.mjs [agreement] [--self-test]; default ../tessera-tiling/crates/tessera-pro/EULA.txt, or $TESSERA_AGREEMENT.
// Exit: 0 ok, 1 failure. A file that is named and missing is a failure.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

const root = resolve(dirname(import.meta.filename), '..');
// Copy the agreement to src/data/EULA.txt and its sha256 here, together.
const AGREEMENT = '264ed512a2aae736e443f80ec7916cefd00f209bacc20941d175c5a6c54d1897';

// Returns problem strings; `agreement` is null where the text is not on disk.
export function check(page, digest, agreement) {
  const problems = [];
  if (createHash('sha256').update(page).digest('hex') !== digest) problems.push('src/data/EULA.txt is not the agreement whose digest this script holds');
  if (agreement && !agreement.equals(page)) problems.push('src/data/EULA.txt differs from the agreement of the official packages');
  return problems;
}

function selfTest() {
  const text = Buffer.from('terms');
  const digest = createHash('sha256').update(text).digest('hex');
  const cases = [
    ['same text', check(text, digest, Buffer.from('terms')), 0],
    ['no agreement on disk', check(text, digest, null), 0],
    ['page edited alone', check(Buffer.from('terms!'), digest, null), 1],
    ['agreement changed alone', check(text, digest, Buffer.from('new terms')), 1],
  ];
  const wrong = cases.filter(([, problems, count]) => problems.length !== count).map(([name]) => name);
  return wrong.map((name) => `self-test: ${name}`);
}

const args = process.argv.slice(2);
let problems;
if (args.includes('--self-test')) problems = selfTest();
else {
  const named = args[0] ?? process.env.TESSERA_AGREEMENT;
  const path = named ?? resolve(root, '../tessera-tiling/crates/tessera-pro/EULA.txt');
  const found = existsSync(path);
  if (!found) console.log(`check-agreement: the text was not compared, only its digest: ${path} is not here`);
  problems = check(readFileSync(join(root, 'src/data/EULA.txt')), AGREEMENT, found ? readFileSync(path) : null);
  if (named && !found) problems.push(`${named} does not exist`);
}
for (const problem of problems) console.error(`check-agreement: ${problem}`);
if (!problems.length) console.log('check-agreement: ok');
process.exit(problems.length ? 1 : 0);
