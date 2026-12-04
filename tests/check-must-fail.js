#!/usr/bin/env node
'use strict';

// Runs the scenarios of tests/must-fail/ and checks that every one of them
// FAILS, at its last step, with the message its description announces
// ("Fails with: ..."), and that the message carries a hint.
//
// A step that cannot fail proves nothing. Each scenario here asserts something
// that is not true of the test site; the steps before the last one must pass.
// The scenarios leave the site as they found them (they read, and what one
// makes it removes again). They carry the tag @must-fail, which the default run
// of cucumber.js leaves out, and run in the lane of the run (LINE, as
// cucumber.js): the scenarios of one line only carry its tag (@line-12-4,
// @line-10-11). MUST_FAIL_TAGS narrows the run: MUST_FAIL_TAGS="@must-fail and not
// @wip".
//
// Usage: node tests/check-must-fail.js   (the test site of cucumber.js must be up)

const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const line = process.env.LINE === '10.11.11' ? '10.11.11' : '12.4';
// The line in the report's name, so the report of one line's run is never read as another's.
const reportName = `must-fail-${line}`;
const report = path.join(root, 'tests', 'reports', `${reportName}.json`);
const lane = ['@must-fail', 'not @wip', line === '10.11.11' ? 'not @line-12-4' : 'not @line-10-11'].join(' and ');
const features = fs.readdirSync(path.join(root, 'tests', 'must-fail')).filter((file) => file.endsWith('.feature')).map((file) => `tests/must-fail/${file}`);

// Two runs: the scenarios against the media server, and those tagged @unreachable against an address nothing answers
// (a closed port), where every request fails before any answer: the failure a password or a token would leak through,
// in Playwright's call log of the request (its "MediaBrowser … Token=" header), if the pack let it.
const unreachable = path.join(root, 'tests', 'reports', `${reportName}-unreachable.json`);
const output = [];
const started = Date.now();
fs.rmSync(report, { force: true });
fs.rmSync(unreachable, { force: true });
for (const [tags, name, env] of [
  [`${process.env.MUST_FAIL_TAGS || lane} and not @unreachable`, reportName, {}],
  [`${lane} and @unreachable`, `${reportName}-unreachable`, { LAUNCH_URL: 'http://127.0.0.1:9' }],
]) {
  const run = spawnSync('npx', ['cucumber-js', '--config', 'cucumber.js'], {
    cwd: root,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, ...env, FEATURES: features.join(','), CUCUMBER_TAGS: tags, REPORT_NAME: name, WEBSHIP_SCREENSHOT_ON_FAILED: 'false' },
  });
  output.push(run.stdout || '', run.stderr || '');
}

if (!fs.existsSync(report) || !fs.existsSync(unreachable)) {
  console.error('The must-fail run wrote no report: cucumber-js did not start.');
  process.exit(1);
}

const strip = (text) => String(text || '').replace(/\u001b\[[0-9;]*m/g, '');
const problems = [];
let count = 0;
for (const feature of [...JSON.parse(fs.readFileSync(report, 'utf8')), ...JSON.parse(fs.readFileSync(unreachable, 'utf8'))]) {
  for (const scenario of feature.elements || []) {
    count += 1;
    const where = `${feature.uri}:${scenario.line} "${scenario.name}"`;
    const wanted = (strip(scenario.description).match(/Fails with:\s*(.+)/) || [])[1];
    const steps = (scenario.steps || []).filter((step) => !step.hidden);
    const last = steps[steps.length - 1];
    const earlier = steps.slice(0, -1).filter((step) => step.result.status !== 'passed');
    if (!wanted) { problems.push(`${where}: no "Fails with:" line in its description.`); continue; }
    if (earlier.length) { problems.push(`${where}: an earlier step did not pass (${earlier[0].keyword}${earlier[0].name}: ${earlier[0].result.status}) ${strip(earlier[0].result.error_message).split('\n')[0]}`); continue; }
    if (!last || last.result.status !== 'failed') { problems.push(`${where}: its last step ${last ? last.result.status : 'is missing'}; it must fail.`); continue; }
    const message = strip(last.result.error_message);
    if (!message.includes(wanted.trim())) { problems.push(`${where}: failed, but not with "${wanted.trim()}":\n      ${message.split('\n').slice(0, 3).join('\n      ')}`); continue; }
    if (!/Hint:/.test(message)) { problems.push(`${where}: the failure carries no hint:\n      ${message.split('\n')[0]}`); continue; }
    console.log(`  fails as it must: ${scenario.name}\n      ${message.split('\n')[0].trim()}`);
  }
}

if (!count) problems.push('No must-fail scenario ran.');

// No secret anywhere: not in a failure, not in the runs' output, not in a report (JSON or HTML) of these runs, not in
// what a run leaves beside them (screenshots' names, attachments, traces, HAR files). The admin's password is known
// here; a session's token, an API key and the client's header are found by their shapes.
const password = process.env.JELLYFIN_ADMIN_PASSWORD || '';
const SHAPES = [
  [/MediaBrowser\s+Client=/, 'the client\'s header ("MediaBrowser Client=…")'],
  [/Token="(?!…)[^"]+"/, 'a token ("Token=…")'],
  [/(?:api_key|ApiKey)=(?!…)[0-9a-f]{8}/i, 'a stream\'s key ("api_key=…")'],
  [/"AccessToken"\s*:\s*"(?!…)[0-9a-f]{8}/, 'a session\'s token ("AccessToken")'],
];
// (webship-js writes its HTML report of a run as tests/reports/cucumber_report.html: the one these runs wrote.)
const reports = fs.readdirSync(path.join(root, 'tests', 'reports')).filter((f) => /\.(json|html)$/.test(f)
  && (f.startsWith(reportName) || fs.statSync(path.join(root, 'tests', 'reports', f)).mtimeMs >= started));
// Everything else a run leaves: these folders, read whole (text files; a picture's name only).
const left = [];
const walk = (dir) => {
  if (!fs.existsSync(dir)) return;
  for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, f.name);
    if (f.isDirectory()) walk(p);
    else if (fs.statSync(p).mtimeMs >= started) left.push(p);
  }
};
for (const dir of ['screenshots', 'videos', 'traces', 'test-results', path.join('tests', 'reports', 'attachments')]) walk(path.join(root, dir));
const traces = left.filter((p) => /\.(har|zip)$|trace/i.test(p));
for (const p of traces) problems.push(`${path.relative(root, p)}: a trace or a HAR file; the pack keeps them off (a stream's address carries a key).`);
const texts = [
  ...output.map((t, i) => [`the output of run ${Math.floor(i / 2) + 1}`, t]),
  ...reports.map((f) => [`tests/reports/${f}`, fs.readFileSync(path.join(root, 'tests', 'reports', f), 'utf8')]),
  ...left.map((p) => [path.relative(root, p), /\.(png|jpe?g|webm|mp4)$/i.test(p) ? path.basename(p) : fs.readFileSync(p, 'utf8')]),
];
for (const [where, text] of texts) {
  if (password && text.includes(password)) problems.push(`${where} holds the admin's password.`);
  for (const [re, what] of SHAPES) if (re.test(text)) problems.push(`${where} holds ${what}.`);
}
if (!reports.some((f) => f.endsWith('.html'))) problems.push('The must-fail runs wrote no HTML report to scan.');
if (problems.length) {
  console.error(`\n${problems.length} problem(s) in ${count} must-fail scenario(s):\n  ${problems.join('\n  ')}`);
  process.exit(1);
}
console.log(`\n${count} must-fail scenarios on Jellyfin ${line}: each failed at its last step with the announced message and a hint.`);
console.log(`No password, token, key or client header in the runs' output, in ${reports.length} report(s) (${reports.join(', ')}) or in ${left.length} other file(s) the runs left; no trace and no HAR.`);
