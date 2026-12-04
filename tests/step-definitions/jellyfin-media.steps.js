'use strict';

// The media server's web client: its libraries on the home page, an item opened (a movie, an album), a track listed,
// a video or a track played and checked to really play (its time moving, from the server's own stream), playback
// stopped, a search, and favorites. What a scenario plays or marks as a favorite is undone at its end.

const { When, Then } = require('@cucumber/cucumber');
const { gotoUrl } = require('webship-js/tests/step-definitions/webship');
const h = require('./jellyfin-support');

/** The id of the account signed in to the web client (the admin, or an account the scenario made). */
async function signedInId(world) {
  const name = world.jfSignedIn;
  if (!name) throw h.failure(world.page, 'Nobody is signed in to the media server.', { hint: 'Sign in first: Given I am signed in to the media server as its admin' });
  if (world.jfUsers && world.jfUsers[name]) return world.jfUsers[name].id;
  await h.adminToken(world);
  if (name === h.settings(world).adminUser) return world.jfAdminId;
  const u = await h.findUser(world, name);
  return u && u.Id;
}

/** The playing media element of a kind ('video' or 'audio'): its address (no query), time and state, or null. */
async function media(page, kind) {
  return page.evaluate((k) => {
    const el = [...document.querySelectorAll(k)].find((m) => m.currentSrc);
    return el ? { src: el.currentSrc.split('?')[0], time: el.currentTime, paused: el.paused, ended: el.ended } : null;
  }, kind);
}

/** Wait until a media element plays the item: its stream is the item's, and its time moves on. Else the last stream seen. */
async function waitPlaying(world, kind, item) {
  const page = world.page;
  const end = Date.now() + h.WAIT.play;
  let first = null;
  // The last stream seen (a short item may end, and its player close, within the wait).
  let seen = null;
  while (Date.now() < end) {
    const now = await media(page, kind);
    if (now) seen = now;
    if (now && now.src.includes(`/${item.Id}/`) && !now.paused) {
      if (first === null) first = now.time;
      else if (now.time > first + 0.4) return now;
    }
    await page.waitForTimeout(250);
  }
  return seen ? { ...seen, notMoving: true } : null;
}

/**
 * The home page's "My Media" row shows a library of this name.
 *
 * Example #1: Then I should see the library "Movies" on the media server's home
 * Example #2: And I should see the library "Music" on the media server's home
 * Example #3: Then we should see the library "Movies" on the media server's home
 * Example #4: And we should see the library "Music" on the media server's home
 * Example #5: * I should see the library "Movies" on the media server's home
 *
 */
Then(/^(?:I|we) should see the library "([^"]+)" on the media server's home$/, async function (name) {
  const page = this.page;
  if (!/#\/home/.test(page.url())) await gotoUrl(page, `${h.base(this)}/web/#/home`);
  const card = page.locator('.section0 .cardText:visible, .homeSectionsContainer .cardText:visible').filter({ hasText: new RegExp(`^\\s*${h.escape(name)}\\s*$`) }).first();
  if (!(await card.waitFor({ state: 'visible', timeout: h.WAIT.element }).then(() => true, () => false))) {
    const shown = (await page.locator('.section0 .cardText:visible').allInnerTexts().catch(() => [])).filter(Boolean);
    throw h.failure(page, `The media server's home shows no library "${name}"${shown.length ? `; it shows ${shown.map((s) => `"${s}"`).join(', ')}` : ''}.`, {
      hint: 'Sign in first; an account sees only the libraries it may open (Enable access to all libraries).',
    });
  }
});

/**
 * Open the page of an item by its title, as the server shows it (a movie keeps its year): a movie, an album, an artist,
 * a track.
 *
 * Example #1: When I open the item "Webship Colour Bars (2026)" on the media server
 * Example #2: When we open the item "Webship Tones" on the media server
 * Example #3: And I open the item "Webship Test Circles (2026)" on the media server
 * Example #4: Given I open the item "Webship" on the media server
 * Example #5: * I open the item "Tone 440 Hz" on the media server
 *
 */
When(/^(?:I|we) open the item "([^"]+)" on the media server$/, async function (title) {
  const page = this.page;
  const item = await h.findItem(this, title);
  if (this.jfItemSince === null || this.jfItemSince === undefined) this.jfItemSince = (this._jsErrors || []).length;
  await gotoUrl(page, `${h.base(this)}/web/#/details?id=${item.Id}`);
  const name = page.locator('.itemName:visible').first();
  const shown = await name.waitFor({ state: 'visible', timeout: h.WAIT.element }).then(() => name.innerText(), () => '');
  if (!shown.includes(title.replace(/\s*\(\d{4}\)$/, ''))) {
    throw h.failure(page, `The media server's page of "${title}" did not open${shown ? `: it shows "${shown.trim()}"` : ''}.`, { hint: 'Sign in first: the web client opens items for a signed-in account.' });
  }
  this.jfItem = item;
});

/**
 * The open album's page lists a track of this title.
 *
 * Example #1: Then the media server's album should list the track "Tone 220 Hz"
 * Example #2: And the media server's album should list the track "Tone 330 Hz"
 * Example #3: Then the media server's album should list the track "Tone 440 Hz"
 * Example #4: And the media server's album should list the track "Tone 220 Hz"
 * Example #5: * the media server's album should list the track "Tone 440 Hz"
 *
 */
Then(/^the media server's album should list the track "([^"]+)"$/, async function (title) {
  const page = this.page;
  const row = page.locator('.listItem:visible .listItemBodyText').filter({ hasText: new RegExp(`^\\s*${h.escape(title)}\\s*$`) }).first();
  if (!(await row.waitFor({ state: 'visible', timeout: h.WAIT.element }).then(() => true, () => false))) {
    const rows = (await page.locator('.listItem:visible .listItemBodyText').allInnerTexts().catch(() => [])).filter(Boolean).slice(0, 8);
    throw h.failure(page, `The media server's album lists no track "${title}"${rows.length ? `; it lists ${rows.map((r) => `"${r}"`).join(', ')}` : ''}.`, {
      hint: 'Open the album first: When I open the item "…" on the media server',
    });
  }
});

/**
 * Press the open item's Play button: a movie opens its player; an album plays from its first track.
 *
 * Example #1: When I press play on the media server
 * Example #2: When we press play on the media server
 * Example #3: And I press play on the media server
 * Example #4: Then I press play on the media server
 * Example #5: * I press play on the media server
 *
 */
When(/^(?:I|we) press play on the media server$/, async function () {
  const page = this.page;
  const play = page.locator('.mainDetailButtons button[title="Play"]:visible, .mainDetailButtons button[title="Resume"]:visible').first();
  if (!(await play.waitFor({ state: 'visible', timeout: h.WAIT.element }).then(() => true, () => false))) {
    throw h.failure(page, 'The media server\'s page shows no Play button.', { hint: 'Open an item first: When I open the item "…" on the media server' });
  }
  // The page may still be loading the item as the button shows: playback starts when the player opens (#/video) or the
  // now-playing bar shows; pressed once more when neither came.
  const started = async () => /#\/video/.test(page.url()) || page.locator('.nowPlayingBar:visible').count().then((n) => n > 0);
  for (let attempt = 0; attempt < 2; attempt += 1) {
    await play.click();
    const end = Date.now() + 5000;
    while (Date.now() < end) {
      if (await started()) return;
      await page.waitForTimeout(250);
    }
  }
});

/**
 * The browser plays the video of this title: the player's stream is the item's own, and its time moves on.
 *
 * Example #1: Then the media server should be playing the video "Webship Colour Bars (2026)"
 * Example #2: And the media server should be playing the video "Webship Test Circles (2026)"
 * Example #3: Then the media server should be playing the video "Webship Test Circles (2026)"
 * Example #4: And the media server should be playing the video "Webship Colour Bars (2026)"
 * Example #5: * the media server should be playing the video "Webship Colour Bars (2026)"
 *
 */
Then(/^the media server should be playing the video "([^"]+)"$/, async function (title) {
  const item = await h.findItem(this, title, 'Movie,Episode,MusicVideo,Video');
  const state = await waitPlaying(this, 'video', item);
  if (!state || state.notMoving || !state.src.includes(`/${item.Id}/`)) {
    const why = !state ? 'no video plays' : !state.src.includes(`/${item.Id}/`) ? 'another video plays' : 'its video does not move on';
    throw h.failure(this.page, `The media server is not playing the video "${title}": ${why}.`, {
      hint: 'Open the movie and press play first; a video the browser cannot play directly is converted by the server, which takes longer.',
    });
  }
  this.jfPlayed.push({ item: item.Id, user: await signedInId(this) });
});

/**
 * The browser plays the track of this title: the now-playing bar names it, the stream is the track's own, and its time
 * moves on.
 *
 * Example #1: Then the media server should be playing the track "Tone 220 Hz"
 * Example #2: And the media server should be playing the track "Tone 330 Hz"
 * Example #3: Then the media server should be playing the track "Tone 440 Hz"
 * Example #4: And the media server should be playing the track "Tone 220 Hz"
 * Example #5: * the media server should be playing the track "Tone 440 Hz"
 *
 */
Then(/^the media server should be playing the track "([^"]+)"$/, async function (title) {
  const page = this.page;
  const item = await h.findItem(this, title, 'Audio');
  const state = await waitPlaying(this, 'audio', item);
  const bar = (await page.locator('.nowPlayingBarText:visible').allInnerTexts().catch(() => [])).join(' ');
  if (!state || state.notMoving || !state.src.includes(`/${item.Id}/`) || !bar.includes(title)) {
    const why = !state ? 'no track plays' : !state.src.includes(`/${item.Id}/`) ? `another track plays${bar ? ` ("${bar.split('\n')[0]}")` : ''}` : state.notMoving ? 'its sound does not move on' : 'the now-playing bar does not name it';
    throw h.failure(page, `The media server is not playing the track "${title}": ${why}.`, {
      hint: 'Open the album and press play first: it plays from its first track.',
    });
  }
  this.jfPlayed.push({ item: item.Id, user: await signedInId(this) });
});

/**
 * Stop what plays: the video player is left, or the now-playing bar's Stop is pressed; then nothing plays.
 *
 * Example #1: When I stop playback on the media server
 * Example #2: When we stop playback on the media server
 * Example #3: And I stop playback on the media server
 * Example #4: Then I stop playback on the media server
 * Example #5: * I stop playback on the media server
 *
 */
When(/^(?:I|we) stop playback on the media server$/, async function () {
  const page = this.page;
  if (/#\/video/.test(page.url())) {
    await page.goBack();
  } else {
    const stop = page.locator('.nowPlayingBar button[title="Stop"]:visible').first();
    if (await stop.isVisible().catch(() => false)) await stop.click();
  }
  const end = Date.now() + h.WAIT.element;
  while (Date.now() < end) {
    const playing = await page.evaluate(() => [...document.querySelectorAll('video, audio')].some((m) => m.currentSrc && !m.paused && !m.ended));
    if (!playing) return;
    await page.waitForTimeout(250);
  }
  throw h.failure(page, 'The media server still plays after stopping.', { hint: 'Stop leaves the video player, or presses Stop in the now-playing bar.' });
});

/**
 * Search the web client for a text; waits for its results.
 *
 * Example #1: When I search the media server for "Tone 440"
 * Example #2: When we search the media server for "Colour Bars"
 * Example #3: And I search the media server for "Webship"
 * Example #4: Given I search the media server for "Circles"
 * Example #5: * I search the media server for "Tones"
 *
 */
When(/^(?:I|we) search the media server for "([^"]+)"$/, async function (text) {
  const page = this.page;
  await gotoUrl(page, `${h.base(this)}/web/#/search`);
  const box = page.locator('#searchTextInput');
  if (!(await box.waitFor({ state: 'visible', timeout: h.WAIT.element }).then(() => true, () => false))) {
    throw h.failure(page, 'The media server shows no search box.', { hint: 'Sign in first: the web client searches for a signed-in account.' });
  }
  await box.fill(text);
  await page.waitForResponse((r) => /\/Items\?|\/Search\/Hints|\/Artists\?/.test(r.url()) && /searchTerm=/i.test(r.url()), { timeout: h.WAIT.element }).catch(() => {});
  await page.waitForTimeout(800);
});

/**
 * The search's results show a card of this title.
 *
 * Example #1: Then the media server's search should show "Tone 440 Hz"
 * Example #2: And the media server's search should show "Webship Colour Bars (2026)"
 * Example #3: Then the media server's search should show "Webship"
 * Example #4: And the media server's search should show "Webship Tones"
 * Example #5: * the media server's search should show "Webship Test Circles (2026)"
 *
 */
Then(/^the media server's search should show "([^"]+)"$/, async function (title) {
  const page = this.page;
  const card = page.locator('.cardText:visible').filter({ hasText: new RegExp(`^\\s*${h.escape(title)}\\s*$`) }).first();
  if (!(await card.waitFor({ state: 'visible', timeout: h.WAIT.element }).then(() => true, () => false))) {
    const shown = (await page.locator('.cardText:visible').allInnerTexts().catch(() => [])).filter(Boolean).slice(0, 8);
    throw h.failure(page, `The media server's search shows no "${title}"${shown.length ? `; it shows ${shown.map((s) => `"${s}"`).join(', ')}` : ': it found nothing'}.`, {
      hint: 'Search first: When I search the media server for "…"; a movie keeps its year in its title.',
    });
  }
});

/**
 * Press the open item's "Add to favorites"; undone at the scenario's end.
 *
 * Example #1: When I add the item to the media server's favorites
 * Example #2: When we add the item to the media server's favorites
 * Example #3: And I add the item to the media server's favorites
 * Example #4: Given I add the item to the media server's favorites
 * Example #5: * I add the item to the media server's favorites
 *
 */
When(/^(?:I|we) add the item to the media server's favorites$/, async function () {
  const page = this.page;
  if (!this.jfItem) throw h.failure(page, 'No item is open on the media server.', { hint: 'Open it first: When I open the item "…" on the media server' });
  const add = page.locator('.mainDetailButtons button[title="Add to favorites"]:visible').first();
  if (!(await add.waitFor({ state: 'visible', timeout: h.WAIT.element }).then(() => true, () => false))) {
    throw h.failure(page, `The media server's page of "${this.jfItem.Name}" shows no "Add to favorites" (it may be a favorite already).`, { hint: 'A favorite shows "Remove from favorites" instead.' });
  }
  const user = await signedInId(this);
  await Promise.all([
    page.waitForResponse((r) => /\/(UserFavoriteItems|FavoriteItems)\//.test(r.url()) && r.request().method() === 'POST', { timeout: h.WAIT.element }).catch(() => {}),
    add.click(),
  ]);
  this.jfFavorites.push({ item: this.jfItem.Id, user });
});

/**
 * The signed-in account's favorites hold the item of this title (the server's own list).
 *
 * Example #1: Then the media server should have "Webship Tones" among my favorites
 * Example #2: And the media server should have "Webship Colour Bars (2026)" among my favorites
 * Example #3: Then the media server should have "Webship Test Circles (2026)" among our favorites
 * Example #4: And the media server should have "Tone 440 Hz" among my favorites
 * Example #5: * the media server should have "Webship Tones" among our favorites
 *
 */
Then(/^the media server should have "([^"]+)" among (?:my|our) favorites$/, async function (title) {
  const user = await signedInId(this);
  const a = await h.api(this, 'GET', `/Items?userId=${user}&Filters=IsFavorite&Recursive=true`);
  const names = ((a.body && a.body.Items) || []).map((i) => i.Name);
  if (!names.includes(title)) {
    throw h.failure(this.page, `The media server's favorites of "${this.jfSignedIn}" do not hold "${title}"${names.length ? `; they hold ${names.map((n) => `"${n}"`).join(', ')}` : ': they are empty'}.`, {
      hint: 'Open the item and add it: When I add the item to the media server\'s favorites',
    });
  }
});
