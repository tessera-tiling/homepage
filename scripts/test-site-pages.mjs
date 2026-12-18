#!/usr/bin/env node
// Gate the site workflow's separation of validation from publication.
//
// Parses .github/workflows/site-pages.yml and asserts:
//   (a) build produces a site-dist artifact and never touches Pages;
//   (b) audit runs both accessibility and performance audits;
//   (c) deploy runs on push or dispatch to main only, after green build/audit (via needs), a SHA guard step, and a protected
//       environment;
//   (d) only deploy holds pages:write / id-token:write.
//
// Event matrix is synthetic (no network, no GitHub API).
// Exit: 0 when every assertion holds, 1 otherwise.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';

const here = dirname(fileURLToPath(import.meta.url));
const wf = parse(readFileSync(join(here, '..', '.github', 'workflows', 'site-pages.yml'), 'utf8'));
const jobs = wf.jobs ?? {};
const problems = [];
const expect = (cond, msg) => { if (!cond) problems.push(msg); };

// --- structural: build job ----------------------------------------------
expect(jobs.build, 'missing job: build');
const buildSteps = (jobs.build?.steps ?? []).map((s) => s.name ?? '');
expect(!buildSteps.some((n) => /Configure Pages/i.test(n)), 'build still runs Configure Pages');
const buildUses = (jobs.build?.steps ?? []).map((s) => String(s.uses ?? ''));
expect(!buildUses.some((u) => u.startsWith('actions/upload-pages-artifact')), 'build still uploads the Pages artifact');
expect(!buildUses.some((u) => u.startsWith('actions/deploy-pages')), 'build still deploys');
expect(!buildUses.some((u) => u.startsWith('actions/configure-pages')), 'build still configures Pages');
expect(buildSteps.some((n) => /Upload site/i.test(n)), 'build does not upload a site-dist artifact');
const uploadStep = (jobs.build?.steps ?? []).find((s) => String(s.uses ?? '').startsWith('actions/upload-artifact'));
expect(uploadStep, 'build lacks an actions/upload-artifact step');
expect(uploadStep?.with?.name === 'site-dist', `build artifact name is "${uploadStep?.with?.name}", expected "site-dist"`);
expect(uploadStep?.with?.path === 'dist', `build artifact path is "${uploadStep?.with?.path}", expected "dist"`);
const buildRuns = (jobs.build?.steps ?? []).map((s) => String(s.run ?? '')).join('\n');
expect(buildRuns.includes('command -v google-chrome') && buildRuns.includes('chrome-for-testing-public'), 'build lacks the pinned-Chrome install fallback for an absent runner Chrome');
expect(jobs.build?.env?.PLAYWRIGHT_CHROME === '/usr/bin/google-chrome', `build does not bind PLAYWRIGHT_CHROME to /usr/bin/google-chrome (got "${jobs.build?.env?.PLAYWRIGHT_CHROME}")`);

// --- structural: audit job ----------------------------------------------
expect(jobs.audit, 'missing job: audit');
expect(Array.isArray(jobs.audit?.needs) ? jobs.audit.needs.includes('build') : jobs.audit?.needs === 'build', 'audit does not need build');
const auditSteps = (jobs.audit?.steps ?? []).map((s) => s.name ?? '');
expect(auditSteps.some((n) => /audit:a11y|accessibility/i.test(n)), 'audit does not run the accessibility audit');
expect(auditSteps.some((n) => /audit:perf|performance/i.test(n)), 'audit does not run the performance audit');
const dlStep = (jobs.audit?.steps ?? []).find((s) => String(s.uses ?? '').startsWith('actions/download-artifact'));
expect(dlStep?.with?.name === 'site-dist', `audit downloads artifact "${dlStep?.with?.name}", expected "site-dist"`);
expect(dlStep?.with?.path === 'dist', `audit extracts artifact to "${dlStep?.with?.path}", expected "dist"`);
const auditRuns = (jobs.audit?.steps ?? []).map((s) => String(s.run ?? '')).join('\n');
expect(auditRuns.includes('google-chrome --version'), 'audit does not print google-chrome --version');
expect(auditRuns.includes('command -v google-chrome') && auditRuns.includes('chrome-for-testing-public'), 'audit lacks the pinned-Chrome install fallback for an absent runner Chrome');
expect(jobs.audit?.env?.PLAYWRIGHT_CHROME === '/usr/bin/google-chrome', `audit does not bind PLAYWRIGHT_CHROME to /usr/bin/google-chrome (got "${jobs.audit?.env?.PLAYWRIGHT_CHROME}")`);

// --- structural: deploy job ---------------------------------------------
expect(jobs.deploy, 'missing job: deploy');
const needs = Array.isArray(jobs.deploy?.needs) ? jobs.deploy.needs : [jobs.deploy?.needs].filter(Boolean);
expect(needs.includes('build'), 'deploy does not need build');
expect(needs.includes('audit'), 'deploy does not need audit');
expect(jobs.deploy?.permissions?.pages === 'write', 'deploy lacks pages: write');
expect(jobs.deploy?.permissions?.['id-token'] === 'write', 'deploy lacks id-token: write');
expect(jobs.deploy?.environment?.name === 'github-pages', 'deploy lacks environment github-pages');
const deploySteps = (jobs.deploy?.steps ?? []).map((s) => s.name ?? '');
expect(/verify|sha|moved/i.test(deploySteps[0] ?? ''), `SHA guard is not the first deploy step (got "${deploySteps[0]}")`);

// --- wiki redeploy: schedule, gate, marker, serial deploys ---------------
const on = wf.on ?? {};
for (const ev of ['push', 'pull_request', 'workflow_dispatch', 'schedule']) expect(ev in on, `workflow lacks trigger: ${ev}`);
expect(Array.isArray(on.schedule) && on.schedule.some((s) => s.cron), 'schedule trigger has no cron');
const gateRuns = (jobs.gate?.steps ?? []).map((s) => String(s.run ?? '')).join('\n');
expect(gateRuns.includes('scripts/wiki-changed.mjs'), 'gate job does not run scripts/wiki-changed.mjs');
expect(String(jobs.gate?.outputs?.changed ?? '').includes('outputs.changed'), 'gate job does not export changed');
expect(jobs.build?.needs === 'gate' || jobs.build?.needs?.includes?.('gate'), 'build does not need gate');
expect(/needs\.gate\.outputs\.changed\s*==\s*'true'/.test(String(jobs.build?.if ?? '')), 'build does not run only when the gate says changed');
const markerIdx = (jobs.build?.steps ?? []).findIndex((s) => String(s.run ?? '').includes('dist/wiki-sha.txt'));
expect(markerIdx >= 0 && markerIdx < (jobs.build?.steps ?? []).indexOf(uploadStep), 'build does not write dist/wiki-sha.txt before the upload');
expect(!wf.concurrency, 'workflow-level concurrency lets a poll replace a pending push run');
expect(jobs.deploy?.concurrency?.group === 'tessera-pages' && jobs.deploy?.concurrency?.['cancel-in-progress'] === false, 'deploy lacks serial concurrency group tessera-pages');

// --- only deploy holds write permissions --------------------------------
for (const [name, job] of Object.entries(jobs)) {
  if (name === 'deploy') continue;
  const perms = job.permissions ?? {};
  expect(!perms.pages, `${name} holds pages: write`);
  expect(!perms['id-token'], `${name} holds id-token: write`);
}

// --- synthetic event matrix ----------------------------------------------
const deployIf = String(jobs.deploy?.if ?? '');

/**
 * Evaluate whether deploy would be allowed for a synthetic run context.
 * `needs` failures block deploy implicitly in GitHub Actions, so we model
 * that here before evaluating the explicit `if` expression.
 */
function deployAllowed(ctx) {
  if (ctx.build !== 'success' || ctx.audit !== 'success') return false;
  const src = deployIf
    .replace(/github\.event_name/g, JSON.stringify(ctx.event_name))
    .replace(/github\.ref(?!\w)/g, JSON.stringify(ctx.ref));
  try { return Boolean(new Function(`return (${src});`)()); } catch { return false; }
}

const main = 'refs/heads/main';
const good = { event_name: 'push', ref: main, build: 'success', audit: 'success' };
expect(deployAllowed(good), 'deploy forbidden for a green push to main');
expect(deployAllowed({ ...good, event_name: 'workflow_dispatch' }), 'deploy forbidden for a green dispatch on main');

const forbids = [
  ['pull_request', { ...good, event_name: 'pull_request' }],
  ['other ref', { ...good, ref: 'refs/heads/feature' }],
  ['dispatch on other ref', { ...good, event_name: 'workflow_dispatch', ref: 'refs/heads/feature' }],
  ['build failed', { ...good, build: 'failure' }],
  ['audit failed', { ...good, audit: 'failure' }],
];
for (const [label, ctx] of forbids) {
  expect(!deployAllowed(ctx), `deploy allowed for ${label}`);
}

if (problems.length) {
  for (const p of problems) console.error(`FAIL ${p}`);
  console.error(`test-site-pages: ${problems.length} problem(s)`);
  process.exit(1);
}
console.log(`test-site-pages: ok (${Object.keys(jobs).length} jobs, ${2 + forbids.length} event cases)`);
