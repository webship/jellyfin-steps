'use strict';

// The media server's administration: API keys made through the dashboard's dialog (kept in memory, deleted at the
// scenario's end, never shown), the server's answers to its API with a key and its refusal without one, and the checks
// that it keeps to itself: no request from the page outside its address, no metadata fetched from the internet for a
// library, no plugin repository. And its activity log.

const { When, Then } = require('@cucumber/cucumber');
const { gotoUrl } = require('webship-js/tests/step-definitions/webship');
const h = require('./jellyfin-support');

// The image fetchers that read the media itself, on the server (every other one asks a site on the internet).
const LOCAL_IMAGE_FETCHERS = ['Embedded Image Extractor', 'Screen Grabber', 'Image Extractor'];

/**
 * Make an API key through the dashboard's "New API Key" dialog, by its app name; the key itself is read back through the
 * API into memory (never shown) and deleted at the scenario's end.
 *
 * Example #1: When I create the API key "webship-player" on the media server
 * Example #2: When we create the API key "living-room-tv" on the media server
 * Example #3: And I create the API key "webship-player" on the media server
 * Example #4: Given I create the API key "home-automation" on the media server
 * Example #5: * I create the API key "webship-player" on the media server
 *
 */
When(/^(?:I|we) create the API key "([^"]+)" on the media server$/, async function (app) {
  const page = this.page;
  const before = await h.api(this, 'GET', '/Auth/Keys');
  if (((before.body && before.body.Items) || []).some((k) => k.AppName === app)) {
    throw h.failure(page, `The media server already has an API key "${app}" this scenario did not make.`, { hint: 'A scenario makes its own keys and deletes them at its end: pick another app name, or revoke the key.' });
  }
  await gotoUrl(page, `${h.base(this)}/web/#/dashboard/keys`);
  const add = page.getByRole('button', { name: 'New API Key' });
  if (!(await add.waitFor({ state: 'visible', timeout: h.WAIT.element }).then(() => true, () => false))) {
    throw h.failure(page, 'The media server\'s dashboard shows no "New API Key".', { hint: 'Only an admin sees the API Keys page: sign in as the admin first.' });
  }
  await add.click();
  const field = page.getByLabel('App name', { exact: false }).first();
  await field.waitFor({ state: 'visible', timeout: h.WAIT.element });
  await field.fill(app);
  await Promise.all([
    page.waitForResponse((r) => /\/Auth\/Keys/.test(r.url()) && r.request().method() === 'POST', { timeout: h.WAIT.element }).catch(() => {}),
    page.getByRole('button', { name: /^Create$/ }).click(),
  ]);
  const after = await h.api(this, 'GET', '/Auth/Keys');
  const made = ((after.body && after.body.Items) || []).find((k) => k.AppName === app);
  if (!made) throw h.failure(page, `The media server made no API key "${app}".`, { hint: 'The dialog\'s Create makes the key; check the dashboard\'s API Keys page.' });
  this.jfKeys[app] = made.AccessToken;
});

/**
 * The dashboard's API Keys page lists a key of this app name (its value is never read here).
 *
 * Example #1: Then the media server should list the API key "webship-player"
 * Example #2: And the media server should list the API key "living-room-tv"
 * Example #3: Then the media server should list the API key "home-automation"
 * Example #4: And the media server should list the API key "webship-player"
 * Example #5: * the media server should list the API key "webship-player"
 *
 */
Then(/^the media server should list the API key "([^"]+)"$/, async function (app) {
  const page = this.page;
  if (!/#\/dashboard\/keys/.test(page.url())) await gotoUrl(page, `${h.base(this)}/web/#/dashboard/keys`);
  else await page.reload();
  const cell = page.locator('td:visible, .MuiTableCell-root:visible').filter({ hasText: new RegExp(`^\\s*${h.escape(app)}\\s*$`) }).first();
  if (!(await cell.waitFor({ state: 'visible', timeout: h.WAIT.element }).then(() => true, () => false))) {
    throw h.failure(page, `The media server's API Keys page lists no key "${app}".`, { hint: 'Make it first: When I create the API key "…" on the media server' });
  }
});

/**
 * The server answers its API (GET /System/Info) to a request with the key of this app name: 200.
 *
 * Example #1: Then the media server's API should answer with the key "webship-player"
 * Example #2: And the media server's API should answer with the key "living-room-tv"
 * Example #3: Then the media server's API should answer with the key "home-automation"
 * Example #4: And the media server's API should answer with the key "webship-player"
 * Example #5: * the media server's API should answer with the key "webship-player"
 *
 */
Then(/^the media server's API should answer with the key "([^"]+)"$/, async function (app) {
  const key = (this.jfKeys || {})[app];
  if (!key) throw h.failure(this.page, `The scenario has made no API key "${app}".`, { hint: `Make it first: When I create the API key "${app}" on the media server` });
  const a = await h.send(this, 'GET', '/System/Info', { token: key });
  if (a.status !== 200) {
    throw h.failure(this.page, `The media server answered GET /System/Info with the key "${app}" with ${a.status}, not 200.`, { hint: 'A revoked key is refused (401); check the API Keys page.' });
  }
});

/**
 * The server refuses its API (GET /System/Info) to a request without a key: 401.
 *
 * Example #1: Then the media server's API should refuse a request without a key
 * Example #2: And the media server's API should refuse a request without a key
 * Example #3: Then the media server's API should refuse a request without a key
 * Example #4: And the media server's API should refuse a request without a key
 * Example #5: * the media server's API should refuse a request without a key
 *
 */
Then(/^the media server's API should refuse a request without a key$/, async function () {
  const a = await h.send(this, 'GET', '/System/Info');
  if (a.status !== 401) {
    throw h.failure(this.page, `The media server answered GET /System/Info without a key with ${a.status}, not 401.`, { hint: 'Its system information is for signed-in clients only; only /System/Info/Public answers everyone.' });
  }
});

/**
 * Every request the page sent in the scenario went to the media server's own address: nothing to another site while
 * browsing, searching and playing (no artwork, no metadata, no font from elsewhere).
 *
 * Example #1: Then the media server should have sent no request outside its address
 * Example #2: And the media server should have sent no request outside its address
 * Example #3: Then the media server should have sent no request outside its address
 * Example #4: And the media server should have sent no request outside its address
 * Example #5: * the media server should have sent no request outside its address
 *
 */
Then(/^the media server should have sent no request outside its address$/, async function () {
  const origin = new URL(h.base(this)).origin;
  const outside = (this.jfRequests || []).filter((u) => /^https?:/.test(u) && new URL(u).origin !== origin);
  if (outside.length) {
    throw h.failure(this.page, `The media server's web client sent ${outside.length} request(s) outside ${origin}: ${[...new Set(outside.map((u) => new URL(u).origin))].join(', ')}.`, {
      hint: 'Artwork a metadata fetcher found is served by the server itself; a request elsewhere is an image or a link of another site.',
    });
  }
});

/**
 * A library asks no site on the internet: every kind of item it holds has no metadata downloader, and only image
 * fetchers that read the media itself.
 *
 * Example #1: Then the media server's library "Movies" should fetch no metadata from the internet
 * Example #2: And the media server's library "Music" should fetch no metadata from the internet
 * Example #3: Then the media server's library "Music" should fetch no metadata from the internet
 * Example #4: And the media server's library "Movies" should fetch no metadata from the internet
 * Example #5: * the media server's library "Movies" should fetch no metadata from the internet
 *
 */
Then(/^the media server's library "([^"]+)" should fetch no metadata from the internet$/, async function (name) {
  const folders = await h.api(this, 'GET', '/Library/VirtualFolders');
  const lib = ((Array.isArray(folders.body) && folders.body) || []).find((f) => f.Name === name);
  if (!lib) throw h.failure(this.page, `The media server has no library "${name}".`, { hint: 'The libraries are on the dashboard\'s Libraries page.' });
  const kinds = await h.api(this, 'GET', `/Libraries/AvailableOptions?libraryContentType=${encodeURIComponent(lib.CollectionType || '')}&isNewLibrary=false`);
  const types = ((kinds.body && kinds.body.TypeOptions) || []).map((t) => t.Type);
  const own = ((lib.LibraryOptions && lib.LibraryOptions.TypeOptions) || []);
  const asks = [];
  for (const type of types) {
    const t = own.find((o) => o.Type === type);
    // A kind of item with no options of its own takes the server's defaults, which ask the internet.
    if (!t) { asks.push(`${type}: the server's defaults`); continue; }
    for (const f of t.MetadataFetchers || []) asks.push(`${type}: ${f}`);
    for (const f of t.ImageFetchers || []) if (!LOCAL_IMAGE_FETCHERS.includes(f)) asks.push(`${type}: ${f}`);
  }
  if (asks.length) {
    throw h.failure(this.page, `The media server's library "${name}" fetches from the internet: ${asks.join(', ')}.`, {
      hint: 'Untick the metadata downloaders and the image fetchers of other sites in the library\'s settings (Dashboard, Libraries).',
    });
  }
});

/**
 * The server lists no plugin repository: it never asks a catalogue on the internet for plugins.
 *
 * Example #1: Then the media server's plugin repository list should be empty
 * Example #2: And the media server's plugin repository list should be empty
 * Example #3: Then the media server's plugin repository list should be empty
 * Example #4: And the media server's plugin repository list should be empty
 * Example #5: * the media server's plugin repository list should be empty
 *
 */
Then(/^the media server's plugin repository list should be empty$/, async function () {
  const a = await h.api(this, 'GET', '/Repositories');
  const repos = (Array.isArray(a.body) && a.body) || [];
  if (repos.length) {
    throw h.failure(this.page, `The media server lists ${repos.length} plugin repositor${repos.length === 1 ? 'y' : 'ies'}: ${repos.map((r) => `"${r.Name}"`).join(', ')}.`, {
      hint: 'Remove them on the dashboard\'s Plugins page (Manage Repositories).',
    });
  }
});

/**
 * The server's activity log holds an entry with this text in its last 100 entries.
 *
 * Example #1: Then the media server's activity should show "is playing Webship - Tone 220 Hz"
 * Example #2: And the media server's activity should show "webship-admin successfully authenticated"
 * Example #3: Then the media server's activity should show "is playing Webship Colour Bars (2026)"
 * Example #4: And the media server's activity should show "User webship-viewer has been created"
 * Example #5: * the media server's activity should show "has finished playing"
 *
 */
Then(/^the media server's activity should show "([^"]+)"$/, async function (text) {
  const end = Date.now() + h.WAIT.element;
  let names = [];
  while (Date.now() < end) {
    const a = await h.api(this, 'GET', '/System/ActivityLog/Entries?limit=100');
    names = ((a.body && a.body.Items) || []).map((e) => e.Name);
    if (names.some((n) => n.includes(text))) return;
    await this.page.waitForTimeout(500);
  }
  throw h.failure(this.page, `The media server's activity shows no "${text}"; its latest: ${names.slice(0, 3).map((n) => `"${h.hide(this, n)}"`).join(', ') || 'none'}.`, {
    hint: 'The activity names a user and an item as the dashboard shows them; a play is logged once it starts.',
  });
});
