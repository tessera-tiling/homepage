#!/usr/bin/env node
// Gate the site workflow's separation of validation from publication.
//
// Parses .github/workflows/site-pages.yml and asserts:
//   (a) build produces a site-dist artifact and never touches Pages;
//   (b) audit runs both accessibility and performance audits;
//   (c) deploy runs on push, schedule and workflow_dispatch, gated by ref
//       (main), the SITE_PUBLISH_AUTHORIZED kill switch, green build/audit
//       (via needs), a SHA guard step, and a protected environment;
//   (d) only deploy holds pages:write / id-token:write;
//   (e) triggers are push to main, pull_request, workflow_dispatch (no
//       publish input) and a schedule; a `changes` job compares the wiki
//       master (git ls-remote) with the published wiki-sha.txt and gates
//       build on scheduled runs.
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

// --- triggers ---------------------------------------------------------------
// The yaml package parses the bare `on:` key as the string "on" (YAML 1.2).
const on = wf.on ?? wf[true] ?? {};
expect((on.push?.branches ?? []).includes('main'), 'workflow does not trigger on push to main');
expect('pull_request' in on, 'workflow no longer runs on pull_request');
expect('workflow_dispatch' in on, 'workflow does not trigger on workflow_dispatch');
expect(!on.workflow_dispatch?.inputs?.publish, 'workflow_dispatch still declares the publish input');
const crons = (on.schedule ?? []).map((s) => s.cron);
expect(crons.includes('*/15 * * * *'), `workflow does not poll the wiki every 15 minutes (crons: ${JSON.stringify(crons)})`);

// --- structural: changes job (wiki poll) --------------------------------
expect(jobs.changes, 'missing job: changes');
const changesRun = (jobs.changes?.steps ?? []).map((s) => String(s.run ?? '')).join('\n');
expect(changesRun.includes('git ls-remote https://github.com/tessera-tiling/tessera-tiling.wiki.git refs/heads/master'), 'changes does not read the wiki master with git ls-remote');
expect(changesRun.includes('https://tesseratiling.app/wiki-sha.txt'), 'changes does not read the published wiki-sha.txt');
expect(/GITHUB_EVENT_NAME"? != "?schedule/.test(changesRun), 'changes does not always build outside schedule');
expect(Object.keys(jobs.changes?.permissions ?? { x: 1 }).length === 0, 'changes holds permissions (expected {})');
expect(String(jobs.changes?.outputs?.build ?? '').includes('steps.compare.outputs.build'), 'changes does not expose the build output');
expect(jobs.build?.needs === 'changes' || (jobs.build?.needs ?? []).includes?.('changes'), 'build does not need changes');
expect(String(jobs.build?.if ?? '').replace(/\s+/g, ' ') === "needs.changes.outputs.build == 'true'", `build is not gated on the changes output (got "${jobs.build?.if}")`);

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
expect(String(jobs.deploy?.if ?? '').includes("vars.SITE_PUBLISH_AUTHORIZED == 'true'"), 'deploy lacks the SITE_PUBLISH_AUTHORIZED kill switch');
expect(!String(jobs.deploy?.if ?? '').includes('inputs.publish'), 'deploy still requires inputs.publish');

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
  // The changes job's rule: always build outside schedule; on schedule, only when the wiki moved.
  const buildWanted = ctx.event_name !== 'schedule' || ctx.wikiMoved;
  if (!buildWanted) return false;
  if (ctx.build !== 'success' || ctx.audit !== 'success') return false;
  const src = deployIf
    .replace(/github\.event_name/g, JSON.stringify(ctx.event_name))
    .replace(/github\.ref(?!\w)/g, JSON.stringify(ctx.ref))
    .replace(/vars\.SITE_PUBLISH_AUTHORIZED/g, JSON.stringify(ctx.var));
  try { return Boolean(new Function(`return (${src});`)()); } catch { return false; }
}

const main = 'refs/heads/main';
const good = { event_name: 'push', ref: main, var: 'true', wikiMoved: false, build: 'success', audit: 'success' };
const allows = [
  ['push to main', good],
  ['workflow_dispatch on main', { ...good, event_name: 'workflow_dispatch' }],
  ['schedule with a wiki change', { ...good, event_name: 'schedule', wikiMoved: true }],
];
for (const [label, ctx] of allows) {
  expect(deployAllowed(ctx), `deploy forbidden for ${label} although every condition holds`);
}

const forbids = [
  ['pull_request', { ...good, event_name: 'pull_request' }],
  ['schedule without a wiki change', { ...good, event_name: 'schedule', wikiMoved: false }],
  ['workflow_dispatch on another ref', { ...good, event_name: 'workflow_dispatch', ref: 'refs/heads/feature' }],
  ['other ref', { ...good, ref: 'refs/heads/feature' }],
  ['variable unset', { ...good, var: undefined }],
  ['variable false', { ...good, var: 'false' }],
  ['schedule, variable false', { ...good, event_name: 'schedule', wikiMoved: true, var: 'false' }],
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
console.log(`test-site-pages: ok (${Object.keys(jobs).length} jobs, ${allows.length + forbids.length} event cases)`);
