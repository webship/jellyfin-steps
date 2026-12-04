'use strict';

// Shared helpers for the step files of this pack.
//
// Not a step file: it registers no step definitions (only hooks: one that notes every request a page sends, and one
// that undoes what a scenario did). It holds what the steps share, and what a project can require for steps of its own:
// the settings (worldParameters.jellyfin), requests to the media server's REST API as its admin, the accounts, API keys,
// favorites and plays a scenario made (undone at its end), and the browser errors its web client logs at known moments.
//
// A secret is never shown: not a password, not a session's token, not an API key, not the "MediaBrowser … Token="
// header that carries them, not the api_key= / ApiKey= of a stream's address. The admin's password comes from
// worldParameters.jellyfin.adminPassword (the environment, JELLYFIN_ADMIN_PASSWORD); a password a scenario makes for an
// account lives in memory for that scenario, and the account is deleted at its end.

const crypto = require('crypto');
const { Before, After, BeforeStep, AfterStep } = require('@cucumber/cucumber');
// Playwright as webship-js has it (the pack adds no copy of its own).
const { request: playwrightRequest } = require(require.resolve('playwright', { paths: [require.resolve('webship-js/package.json')] }));
const webship = require('webship-js/tests/step-definitions/webship');

const { friendly, failure } = webship;

// The budgets of the waits (milliseconds): each is a ceiling, not a pause.
const WAIT = { element: 15000, play: 15000 };

// How this pack names itself to the server, in the header of each API request.
const CLIENT = 'MediaBrowser Client="webship-js", Device="jellyfin-steps", DeviceId="jellyfin-steps", Version="2.0.0"';

/** The settings of the pack, `worldParameters.jellyfin` in cucumber.js: `adminUser`, `adminPassword`. */
function settings(world) {
  const own = (world.parameters && world.parameters.jellyfin) || {};
  return { adminUser: own.adminUser || 'webship-admin', adminPassword: own.adminPassword || '' };
}

function adminPassword(world) {
  const pw = settings(world).adminPassword;
  if (!pw) {
    throw friendly({ message: "No password is set for the media server's admin.", hint: 'Set worldParameters.jellyfin.adminPassword in cucumber.js, from the environment (JELLYFIN_ADMIN_PASSWORD).' });
  }
  return pw;
}

/** The media server's address, the launch URL of cucumber.js, without a trailing slash. */
function base(world) {
  const url = (world.parameters && world.parameters.launchUrl) || world.launchUrl || '';
  if (!url) throw friendly({ message: 'No launch URL is set, so the media server has no address.', hint: 'Set worldParameters.launchUrl in cucumber.js, or LAUNCH_URL in the environment.' });
  return String(url).replace(/\/+$/, '');
}

/** Every secret taken out of a text: passwords, tokens, keys, the header that carries them, a stream's key. */
function hide(world, text) {
  let out = String(text === undefined || text === null ? '' : text);
  const secrets = [
    settings(world).adminPassword, world.jfToken,
    ...Object.values(world.jfUsers || {}).map((u) => u.password),
    ...Object.values(world.jfKeys || {}),
  ].filter((s) => s && s.length >= 4);
  for (const s of secrets) out = out.split(s).join('…');
  return out
    .replace(/MediaBrowser [^\n]*/g, 'MediaBrowser …')
    .replace(/((?:Token|api_key|ApiKey|X-Emby-Token|AccessToken)["']?\s*[=:]\s*["']?)[^"'&\s,}]+/gi, '$1…');
}

/** A request to the media server (outside the page), with a token or none. The answer: { status, body }. */
async function send(world, method, path, { body, token } = {}) {
  const headers = { 'Content-Type': 'application/json', Authorization: token ? `${CLIENT}, Token="${token}"` : CLIENT };
  let res;
  try {
    // The pack's own request context, not the page's: webship-js closes the page's context at the scenario's end, and
    // this pack's cleanup runs then too.
    if (!world.jfRequest) world.jfRequest = await playwrightRequest.newContext({ ignoreHTTPSErrors: true });
    res = await world.jfRequest.fetch(`${base(world)}${path}`, { method, headers, data: body === undefined ? undefined : JSON.stringify(body), failOnStatusCode: false });
  } catch (e) {
    // Playwright's error carries the request's call log, headers and all: only its first line, secrets taken out.
    throw friendly({ message: `The media server did not answer ${method} ${path.split('?')[0]}: ${hide(world, e.message).split('\n')[0]}`, hint: 'Check that it is up at the launch URL.' });
  }
  const text = await res.text();
  let parsed = null;
  try { parsed = JSON.parse(text); } catch (e) { parsed = text; }
  return { status: res.status(), body: parsed };
}

/** The admin's session token (signed in once per scenario, through the API). */
async function adminToken(world) {
  if (world.jfToken) return world.jfToken;
  const a = await send(world, 'POST', '/Users/AuthenticateByName', { body: { Username: settings(world).adminUser, Pw: adminPassword(world) } });
  if (a.status !== 200 || !a.body || !a.body.AccessToken) {
    throw failure(world.page, `The media server did not sign its admin "${settings(world).adminUser}" in: it answered ${a.status}.`, {
      hint: 'Check worldParameters.jellyfin.adminUser and adminPassword (JELLYFIN_ADMIN_USER, JELLYFIN_ADMIN_PASSWORD): the admin the setup wizard made.',
    });
  }
  world.jfToken = a.body.AccessToken;
  world.jfAdminId = a.body.User && a.body.User.Id;
  return world.jfToken;
}

/** A request as the admin. */
async function api(world, method, path, body) {
  return send(world, method, path, { body, token: await adminToken(world) });
}

/** The item of a title (a movie, an album, a track, an artist): its id, type and name; fails when there is none. */
async function findItem(world, title, types = 'Movie,MusicAlbum,Audio,MusicArtist,Series,Episode') {
  const a = await api(world, 'GET', `/Items?Recursive=true&IncludeItemTypes=${types}&SearchTerm=${encodeURIComponent(title)}&Limit=50`);
  const items = (a.body && a.body.Items) || [];
  const item = items.find((i) => i.Name === title);
  if (!item) {
    throw failure(world.page, `The media server has no item "${title}"${items.length ? `; it found ${items.slice(0, 5).map((i) => `"${i.Name}"`).join(', ')}` : ''}.`, {
      hint: 'Check the title as the server shows it (a movie keeps its year: "Webship Colour Bars (2026)"), and that the library was scanned.',
    });
  }
  return item;
}

/** A user by name, or null. */
async function findUser(world, name) {
  const a = await api(world, 'GET', '/Users');
  return ((a.body || []).find && a.body.find((u) => u.Name === name)) || null;
}

/** A password made for an account of a scenario: random, in memory only. */
function newPassword() {
  return `Ws-${crypto.randomBytes(12).toString('base64url')}`;
}

/** Escape a text for a regular expression. */
function escape(text) {
  return String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Take the errors a step allows out of webship-js's list of the browser's errors, from a point (the list's length when
 * the moment began) to now: only those matching the patterns, and only in that window. Counts them for the report.
 */
function allowErrors(world, since, patterns, moment) {
  const errs = world._jsErrors || [];
  const kept = errs.slice(0, since);
  let allowed = 0;
  for (const e of errs.slice(since)) {
    const text = `${e.message}${e.url ? ` @ ${e.url}` : ''}`;
    if (patterns.some((re) => re.test(e.message) || re.test(text))) allowed += 1;
    else kept.push(e);
  }
  if (world._jsErrors) world._jsErrors.splice(0, world._jsErrors.length, ...kept);
  if (allowed) {
    world.jfAllowed = world.jfAllowed || [];
    world.jfAllowed.push(`${moment}: ${allowed}`);
  }
  return allowed;
}

/**
 * Take every secret out of webship-js's list of the browser's errors, in place: the web client's own addresses carry
 * the session's token (its WebSocket's ?ApiKey=, a stream's api_key=), and webship-js prints these errors as they are.
 * Kept until a webship-js release redacts them itself: https://github.com/webship/webship-js/issues/707
 */
function redactErrors(world) {
  for (const e of world._jsErrors || []) {
    if (e.message) e.message = hide(world, e.message);
    if (e.url) e.url = hide(world, e.url);
  }
}

/**
 * The web client's own errors that come late, after the step that caused them (10.11), allowed from that step to the
 * scenario's end only: the artwork of an item that has none ("<address>/web/null", 404) once an item's page opened (an
 * album of the demo has no artwork), and, once signed in, the home page's "this.getItemsHtml is not a function".
 */
function allowLateErrors(world) {
  const origin = escape(new URL(base(world)).origin);
  if (world.jfItemSince !== null && world.jfItemSince !== undefined) {
    allowErrors(world, world.jfItemSince, [new RegExp(`^Failed to load resource: the server responded with a status of 404 \\([^)]*\\) @ ${origin}/web/null$`)], 'after an item page');
  }
  if (world.jfHomeSince !== null && world.jfHomeSince !== undefined) {
    allowErrors(world, world.jfHomeSince, [/^TypeError: this\.getItemsHtml is not a function/], 'after signing in');
  }
}

// After each step (before any hook at the scenario's end, where webship-js reports them), the browser's errors hold no
// secret, and the late errors are allowed.
// The server's notices to a signed-in admin (an API key made, say), which the web client (10.11) shows through its
// service worker: the browser of a run grants no notifications, so each is a page error of its own. Allowed only for a
// step that began or ended with the admin signed in, from that step's start, and counted in the report.
const ADMIN_NOTICE = /^Failed to execute 'showNotification' on 'ServiceWorkerRegistration': No notification permission has been granted for this origin\.$/;

function allowAdminNotices(world) {
  if (world.jfAdminAtStepStart || world.jfSignedIn === settings(world).adminUser) {
    allowErrors(world, world.jfStepSince || 0, [ADMIN_NOTICE], 'the admin\'s notices');
  }
}

BeforeStep(function () {
  this.jfStepSince = (this._jsErrors || []).length;
  this.jfAdminAtStepStart = this.jfSignedIn === settings(this).adminUser;
});

AfterStep(function () {
  redactErrors(this);
  allowLateErrors(this);
  allowAdminNotices(this);
});

// The requests the page sends (for the check that it sends none outside the site), and what the scenario does.
Before(function () {
  this.jfToken = null;
  this.jfRequest = null;
  this.jfUsers = {};
  this.jfKeys = {};
  this.jfFavorites = [];
  this.jfPlayed = [];
  this.jfRequests = [];
  this.jfAllowed = [];
  this.jfSignedIn = null;
  this.jfItemSince = null;
  this.jfHomeSince = null;
  this.jfStepSince = 0;
  this.jfAdminAtStepStart = false;
  const page = this.page;
  if (page) page.on('request', (r) => { this.jfRequests.push(r.url()); });
});

// What a scenario did, undone: its favorites and plays (as the user who made them), its API keys, its accounts. The
// browser errors its steps allowed are counted in the report.
After(async function () {
  redactErrors(this);
  if (!settings(this).adminPassword) return;
  try {
    for (const f of this.jfFavorites || []) await api(this, 'DELETE', `/UserFavoriteItems/${f.item}?userId=${f.user}`).catch(() => {});
    for (const p of this.jfPlayed || []) await api(this, 'DELETE', `/UserPlayedItems/${p.item}?userId=${p.user}`).catch(() => {});
    if (Object.keys(this.jfKeys || {}).length) {
      for (const key of Object.values(this.jfKeys)) await api(this, 'DELETE', `/Auth/Keys/${key}`).catch(() => {});
    }
    for (const u of Object.values(this.jfUsers || {})) await api(this, 'DELETE', `/Users/${u.id}`).catch(() => {});
    if (this.jfToken) await send(this, 'POST', '/Sessions/Logout', { token: this.jfToken }).catch(() => {});
  } catch (e) { /* the server is gone (the @unreachable runs): nothing to undo */ }
  if (this.jfRequest) await this.jfRequest.dispose().catch(() => {});
  this.jfRequest = null;
  // Last, once the cleanup's requests are done (the page went on meanwhile): its late errors allowed (the admin's notices
  // while the admin is still signed in), its secrets out.
  if (this.page) await this.page.waitForTimeout(300).catch(() => {});
  allowLateErrors(this);
  if (this.jfSignedIn === settings(this).adminUser) allowErrors(this, this.jfStepSince || 0, [ADMIN_NOTICE], 'the admin\'s notices');
  redactErrors(this);
  // Counted in the report: every error a step or this hook allowed, at its moment.
  if (this.jfAllowed && this.jfAllowed.length && typeof this.attach === 'function') {
    await this.attach(`Browser errors the steps allowed, at their moments: ${this.jfAllowed.join('; ')}`, 'text/plain');
  }
});

module.exports = { WAIT, CLIENT, redactErrors, allowLateErrors, settings, adminPassword, base, hide, send, adminToken, api, findItem, findUser, newPassword, escape, allowErrors, failure, friendly };
