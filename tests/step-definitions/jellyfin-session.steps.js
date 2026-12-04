'use strict';

// Signing in to the media server's web client (as its admin, or as an account a scenario made), signing out, and the
// accounts a scenario makes. A password is handed to the page in memory, set into the password field by its id: it is
// never in a step's words, never typed through a tool's argument, never in a message.

const { Given, When, Then } = require('@cucumber/cucumber');
const { gotoUrl } = require('webship-js/tests/step-definitions/webship');
const h = require('./jellyfin-support');

// The error the dashboard's users page logs of its own as it loads and as it is left (12.4).
const USERS_PAGE_ERROR = /^Unexpected null reference @ [^ ]+\/users\.[0-9a-f]+\.chunk\.js/;

/** Sign in through the web client's login page; waits for the home page. */
async function signIn(world, name, password) {
  const page = world.page;
  const since = (world._jsErrors || []).length;
  await gotoUrl(page, `${h.base(world)}/web/#/login`);
  const field = page.locator('#txtManualName');
  // The login page may show the users' cards first, then the form: "Manual Login" opens the form when the cards stay.
  const manual = page.locator('button:visible').filter({ hasText: /^\s*Manual Login\s*$/i }).first();
  const end = Date.now() + h.WAIT.element;
  let shown = false;
  while (Date.now() < end) {
    if (await field.isVisible().catch(() => false)) { shown = true; break; }
    if (await manual.isVisible().catch(() => false)) await manual.click({ timeout: 1000 }).catch(() => {});
    await page.waitForTimeout(250);
  }
  if (!shown) {
    throw h.failure(page, 'The media server shows no login page at its address.', { hint: 'Check the launch URL: the web client is served at <address>/web/. The setup wizard must be done.' });
  }
  await field.fill(name);
  await page.locator('#txtManualPassword').evaluate((input, value) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }, password);
  await page.getByRole('button', { name: /^Sign In$/i }).click();
  try {
    await page.waitForURL(/#\/home/, { timeout: h.WAIT.element });
    // The home page loads its sections after the address changes: leaving it before then logs an error of its own.
    await page.locator('.homeSectionsContainer .section0, .homeSectionsContainer .verticalSection').first().waitFor({ state: 'visible', timeout: h.WAIT.element });
  } catch (e) {
    const said = (await page.locator('.toast, .toastContainer, [role=alert]').allInnerTexts().catch(() => [])).join(' ').trim();
    throw h.failure(page, `The media server did not sign "${name}" in${said ? `: it said "${h.hide(world, said)}"` : ''}.`, {
      hint: 'Check the account\'s name and password (the admin: worldParameters.jellyfin; an account of the scenario: Given the media server has a user "…").',
    });
  }
  world.jfSignedIn = name;
  if (world.jfHomeSince === null || world.jfHomeSince === undefined) world.jfHomeSince = since;
}

/**
 * Sign in to the web client as the media server's admin (its name and password from worldParameters.jellyfin, never in
 * the step's words). Ends on the home page.
 *
 * Example #1: Given I am signed in to the media server as its admin
 * Example #2: Given we are signed in to the media server as its admin
 * Example #3: And I am signed in to the media server as its admin
 * Example #4: When I am signed in to the media server as its admin
 * Example #5: * we are signed in to the media server as its admin
 *
 */
Given(/^(?:I am|we are) signed in to the media server as its admin$/, async function () {
  await signIn(this, h.settings(this).adminUser, h.adminPassword(this));
});

/**
 * Sign in to the web client as an account the scenario made (Given the media server has a user "…"), with the password
 * made for it. Ends on the home page.
 *
 * Example #1: Given I am signed in to the media server as "webship-viewer"
 * Example #2: Given we are signed in to the media server as "family-tv"
 * Example #3: And I am signed in to the media server as "webship-viewer"
 * Example #4: When I am signed in to the media server as "guest-room"
 * Example #5: * I am signed in to the media server as "webship-viewer"
 *
 */
Given(/^(?:I am|we are) signed in to the media server as "([^"]+)"$/, async function (name) {
  const user = (this.jfUsers || {})[name];
  if (!user) {
    throw h.failure(this.page, `The scenario has made no account "${name}" on the media server.`, { hint: `Make it first: Given the media server has a user "${name}"` });
  }
  await signIn(this, name, user.password);
});

/**
 * Sign out of the web client: its menu's "Sign Out", then the login page.
 *
 * Example #1: When I sign out of the media server
 * Example #2: When we sign out of the media server
 * Example #3: And I sign out of the media server
 * Example #4: Then I sign out of the media server
 * Example #5: * I sign out of the media server
 *
 */
When(/^(?:I|we) sign out of the media server$/, async function () {
  const page = this.page;
  const since = (this._jsErrors || []).length;
  // 12.4: the header's "User Menu" holds "Sign Out"; 10.11: the drawer menu (the header's menu button) holds it, or the
  // user's preferences page.
  const userMenu = page.locator('header button[aria-label="User Menu"]:visible').first();
  const drawer = page.locator('.mainDrawerButton:visible').first();
  const which = await Promise.race([
    userMenu.waitFor({ state: 'visible', timeout: h.WAIT.element }).then(() => 'menu'),
    drawer.waitFor({ state: 'visible', timeout: h.WAIT.element }).then(() => 'drawer'),
  ]).catch(() => null);
  if (!which) {
    throw h.failure(page, 'The media server shows no menu to sign out from.', { hint: 'Sign in first: Given I am signed in to the media server as its admin' });
  }
  await (which === 'menu' ? userMenu : drawer).click();
  const out = which === 'menu'
    ? page.getByRole('menuitem', { name: /^Sign Out$/i }).first()
    : page.locator('.mainDrawer .btnLogout').first();
  if (!(await out.waitFor({ state: 'visible', timeout: h.WAIT.element }).then(() => true, () => false))) {
    throw h.failure(page, 'The media server\'s menu shows no "Sign Out".', { hint: 'Sign in first: Given I am signed in to the media server as its admin' });
  }
  await out.click();
  try {
    await page.waitForURL(/#\/(login|selectserver)/, { timeout: h.WAIT.element });
  } catch (e) {
    throw h.failure(page, 'The media server did not go back to its login page after "Sign Out".', { hint: 'The web client goes to #/login when it signs a user out.' });
  }
  // The page's requests still under way as the session ends are refused (401), and the users page, when it was open,
  // logs its own error as it goes: allowed here only.
  await page.waitForTimeout(1000);
  const origin = h.escape(new URL(h.base(this)).origin);
  h.allowErrors(this, since, [
    new RegExp(`^Failed to load resource: the server responded with a status of 401 \\([^)]*\\) @ ${origin}/`),
    // The web client's live connection, closed with the session.
    new RegExp(`^WebSocket connection to 'wss?://${h.escape(new URL(h.base(this)).host)}/socket\\?`),
    USERS_PAGE_ERROR,
  ], 'signing out');
  this.jfSignedIn = null;
});

/**
 * The media server has an account of this name, made through its API by the admin with a password made for it (random,
 * in memory only), with access to every library; deleted at the scenario's end.
 *
 * Example #1: Given the media server has a user "webship-viewer"
 * Example #2: And the media server has a user "family-tv"
 * Example #3: Given the media server has a user "guest-room"
 * Example #4: And the media server has a user "webship-viewer"
 * Example #5: * the media server has a user "kitchen-speaker"
 *
 */
Given(/^the media server has a user "([^"]+)"$/, async function (name) {
  if (await h.findUser(this, name)) {
    throw h.failure(this.page, `The media server already has an account "${name}" this scenario did not make.`, {
      hint: 'A scenario makes its own accounts and deletes them at its end: pick a name the server does not have, or delete the account.',
    });
  }
  const password = h.newPassword();
  const made = await h.api(this, 'POST', '/Users/New', { Name: name, Password: password });
  if (made.status !== 200 || !made.body || !made.body.Id) {
    throw h.failure(this.page, `The media server did not make the account "${name}": it answered ${made.status} ${h.hide(this, JSON.stringify(made.body)).slice(0, 160)}.`, {
      hint: 'A name can hold letters, digits, spaces and - _ \' . @ +, and cannot begin or end with a space.',
    });
  }
  this.jfUsers[name] = { id: made.body.Id, password };
});

/**
 * The dashboard's Users page lists an account of this name.
 *
 * Example #1: Then the media server should list the user "webship-viewer"
 * Example #2: And the media server should list the user "family-tv"
 * Example #3: Then the media server should list the user "webship-admin"
 * Example #4: And the media server should list the user "guest-room"
 * Example #5: * the media server should list the user "webship-viewer"
 *
 */
Then(/^the media server should list the user "([^"]+)"$/, async function (name) {
  const page = this.page;
  const since = (this._jsErrors || []).length;
  await gotoUrl(page, `${h.base(this)}/web/#/dashboard/users`);
  const card = page.getByText(name, { exact: true }).first();
  const found = await card.waitFor({ state: 'visible', timeout: h.WAIT.element }).then(() => true, () => false);
  // The users page logs an error of its own as it loads (12.4): allowed here only.
  await page.waitForTimeout(300);
  h.allowErrors(this, since, [USERS_PAGE_ERROR], 'the users page');
  if (!found) {
    const names = (await page.locator('.cardText:visible, .cardText-first:visible').allInnerTexts().catch(() => [])).filter(Boolean).slice(0, 8);
    throw h.failure(page, `The media server's Users page lists no user "${name}"${names.length ? `; it lists ${names.map((n) => `"${n}"`).join(', ')}` : ''}.`, {
      hint: 'Only an admin sees the Users page: sign in as the admin first.',
    });
  }
});
