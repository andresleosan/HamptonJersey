// BUS-26: the Channels page and the advertiser record it opens, mounted with a made-up answer. No server, no real agency.
const test = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const React = require('react');

const READ = '2026-12-05T01:20:00.000Z', LATER = '2026-12-08T01:10:00.000Z';
const date = iso => new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const never = { sub: false, last_full_pass_at: null, listings: null, recorded: null, last_attempt: null };
const site = (name, path = '/') => ({ status: 'allowed', method: 'http', hosts: [`${name}.example.test`], paths: [path], ...never });
const AGENCIES = [
  { source_ref: 'src-halvorn-row-lettings', advertiser: null, channels: [{ channel_id: 'web-1', status: 'pending', method: null, hosts: [], paths: [], ...never },
    { channel_id: 'web-9', ...site('halvorn-row', '/lettings'), sub: true }] },
  { source_ref: 'src-norvandry-estates', advertiser: { id: 3, name: 'Norvandry Estates' }, channels: [
    { channel_id: 'site', ...site('norvandry'), last_full_pass_at: READ, listings: 12, last_attempt: { outcome: 'complete', at: READ } },
    { channel_id: 'to-let', ...site('norvandry', '/to-let'), sub: true, last_full_pass_at: READ, listings: 0 }] },
  { source_ref: 'src-quorvale-homes', advertiser: null, channels: [
    { channel_id: 'site', ...site('quorvale'), last_full_pass_at: READ, listings: 30, last_attempt: { outcome: 'unavailable', at: LATER } }] },
  { source_ref: 'src-stelvanny-agency', advertiser: { id: 9, name: 'Stelvanny' }, channels: [{ channel_id: 'web-2', status: 'manual_only', method: 'manual', hosts: [], paths: [], ...never }] },
];

// answer(path): the JSON the panel's API gives, or a number for an error status.
async function mount(t, answer) {
  const { createServer } = await import('vite');
  const dom = new JSDOM('<div id="root"></div>', { url: 'https://hampton.test/admin/#/channels', pretendToBeVisual: true });
  const names = ['window', 'document', 'Event', 'fetch', 'addEventListener', 'removeEventListener', 'requestAnimationFrame', 'IS_REACT_ACT_ENVIRONMENT'];
  const saved = Object.fromEntries(names.map(k => [k, global[k]])), calls = [];
  Object.assign(global, { window: dom.window, document: dom.window.document, Event: dom.window.Event, IS_REACT_ACT_ENVIRONMENT: true,
    addEventListener: dom.window.addEventListener.bind(dom.window), removeEventListener: dom.window.removeEventListener.bind(dom.window),
    requestAnimationFrame: f => setTimeout(f, 0) });
  global.fetch = async path => {
    calls.push(path);
    const body = answer(path), failed = typeof body === 'number';
    return { ok: !failed, status: failed ? body : 200, headers: { get: () => 'application/json' }, json: async () => failed ? { error: 'Made-up error' } : body };
  };
  const vite = await createServer({ logLevel: 'silent', server: { middlewareMode: true }, appType: 'custom' });
  const { createRoot } = require('react-dom/client');
  const root = createRoot(dom.window.document.getElementById('root'));
  t.after(async () => {
    await React.act(async () => root.unmount()); await vite.close(); dom.window.close();
    for (const [k, v] of Object.entries(saved)) v === undefined ? delete global[k] : global[k] = v;
  });
  const settle = () => React.act(async () => { await new Promise(r => setTimeout(r, 20)); });
  const render = async (file, props = {}) => {
    const { default: Page } = await vite.ssrLoadModule(file);
    await React.act(async () => { root.render(React.createElement(Page, props)); });
    await settle();
  };
  const doc = dom.window.document;
  // A change as React hears it: the element's own value setter, then the event.
  const set = async (element, value, event) => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(element), 'value').set.call(element, value);
    await React.act(async () => { element.dispatchEvent(new dom.window.Event(event, { bubbles: true })); });
  };
  const click = element => React.act(async () => { element.click(); });
  const groups = () => [...doc.querySelectorAll('table.channels tbody')].map(body => ({
    agency: body.querySelector('th').firstChild.textContent,
    link: [body.querySelector('th a').textContent, body.querySelector('th a').getAttribute('href')],
    channels: [...body.querySelectorAll('tr')].map(row => [...row.querySelectorAll('td')].map(cell => cell.textContent)) }));
  return { doc, render, settle, set, click, groups, calls };
}

test('one group per agency with its channels: the last full read, what it gave and, when not read, why', async t => {
  const { doc, render, groups, calls } = await mount(t, () => ({ agencies: AGENCIES }));
  await render('/admin/src/Channels.jsx');
  assert.deepEqual(calls, ['/api/admin/market/channels']);
  assert.equal(doc.querySelector('h1').textContent, 'Channels');
  assert.equal(doc.querySelector('a[href="#/advertisers"]').textContent, 'Advertisers directory');
  assert.deepEqual([...doc.querySelectorAll('table.channels thead th')].map(th => th.textContent), ['Agency', 'Channel', 'Reading', 'Last full read']);
  // The agencies read last come first; a channel never read says so, with why, and never a count.
  assert.deepEqual(groups(), [
    { agency: 'Norvandry Estates', link: ['Contacts and permissions', '#/advertisers/3'], channels: [
      ['norvandry.example.test', 'Fully read, 12 listings', date(READ)],
      ['norvandry.example.test/to-let', "Covered by the agency's main channel", '—']] },
    { agency: 'Quorvale Homes', link: ['Add contacts', '#/advertisers'], channels: [
      ['quorvale.example.test', `Fully read, 30 listingsLast attempt on ${date(LATER)} failed: the site did not answer.`, date(READ)]] },
    // A sub-page of a site not read yet is not read either: it is covered only once its own read is done.
    { agency: 'Halvorn Row Lettings', link: ['Add contacts', '#/advertisers'], channels: [
      ['Channel web-1', 'Waiting for access review, not read', 'Never'],
      ['halvorn-row.example.test/lettings', 'Waiting for its reader, not read', 'Never']] },
    // A record found under another name says which, so a wrong match is seen before it is opened.
    { agency: 'Stelvanny Agency', link: ['Contacts and permissions of Stelvanny', '#/advertisers/9'], channels: [
      ['Channel web-2', 'Waiting for a manual upload, not read', 'Never']] },
  ]);
  assert.equal(doc.querySelector('tbody th').getAttribute('rowspan'), '2');
  // Every row that says "Fully read" counts, also the one whose last attempt failed since.
  assert.match(doc.querySelector('.channels-summary').textContent, /^4 agencies with 6 channels: 2 read in full\.$/);
  assert.equal(doc.querySelector('tbody th a').getAttribute('aria-label'), 'Contacts and permissions of Norvandry Estates');
});

test('the filter by text and by reading state, and its way back when nothing matches', async t => {
  const { doc, render, set, click, groups } = await mount(t, () => ({ agencies: AGENCIES }));
  await render('/admin/src/Channels.jsx');
  const search = doc.querySelector('input[type=search]'), state = doc.querySelector('select'), live = doc.querySelector('[aria-live=polite]');
  // Only the states some channel is in, each with how many: the read channel that failed since is in both of its two.
  assert.deepEqual([...state.options].map(o => [o.value, o.textContent]), [['', 'All channels'], ['read', 'Fully read (2)'],
    ['failed', 'Last attempt failed (1)'], ['covered', 'Covered by the main channel (1)'], ['reader', 'Waiting for its reader (1)'],
    ['manual', 'Waiting for a manual upload (1)'], ['review', 'Waiting for access review (1)']]);
  assert.equal(live.textContent, '6 channels of 4 agencies');
  await set(state, 'failed', 'change');
  assert.deepEqual(groups().map(g => g.agency), ['Quorvale Homes']);
  await set(state, 'read', 'change');
  assert.deepEqual(groups().map(g => g.agency), ['Norvandry Estates', 'Quorvale Homes']);
  await set(state, 'manual', 'change');
  assert.deepEqual(groups().map(g => g.agency), ['Stelvanny Agency']);
  assert.equal(live.textContent, '1 channel of 1 agency');
  await set(search, 'norvandry', 'input');
  assert.equal(doc.querySelector('table.channels'), null);
  assert.match(doc.querySelector('.empty').textContent, /No channels match these filters\./);
  await click([...doc.querySelectorAll('.empty button')].find(b => b.textContent === 'Clear filters'));
  assert.equal(groups().length, 4);
  await set(search, 'to-let', 'input');
  assert.deepEqual(groups().map(g => [g.agency, g.channels.length]), [['Norvandry Estates', 2]]);
});

test('while the market inventory is off, or the directory is empty or does not load, the page says so and still leads to the advertisers', async t => {
  let answer = 404;
  const { doc, render, click, settle, groups } = await mount(t, () => answer);
  await render('/admin/src/Channels.jsx');
  assert.match(doc.querySelector('section').textContent, /Channels are not available yet\./);
  assert.equal(doc.querySelector('a[href="#/advertisers"]').textContent, 'Advertisers directory');
  assert.equal(doc.querySelector('table'), null);
  answer = 500;
  await render('/admin/src/Channels.jsx', { key: 'again' });
  assert.match(doc.querySelector('[role=alert]').textContent, /Couldn't load the channels\./);
  answer = { agencies: AGENCIES };
  await click([...doc.querySelectorAll('button')].find(b => b.textContent === 'Try again'));
  await settle();
  assert.equal(groups().length, 4);
  answer = { agencies: [] };
  await render('/admin/src/Channels.jsx', { key: 'empty' });
  assert.match(doc.querySelector('.empty').textContent, /No agency in the source directory yet\./);
  assert.equal(doc.querySelector('.empty a').getAttribute('href'), '#/automations');
});

test("the advertisers directory opens one agency's contacts and permissions when the address names its record", async t => {
  const record = { id: 7, name: 'Norvandry Estates', kind: 'agency', version: 1, activity_on: '2026-12-01', review_on: '2027-11-01',
    due_on: '2027-12-01', today: '2026-12-08', last_review_action: null, last_review_on: null, channels: [], source_ids: [], listing_ids: [],
    contacts: [{ name: 'Made-up front desk', email: 'office@norvandry.example.test', phones: [{ label: 'Office', number: '00000 000000' }] }],
    commission: '', photo_permission: 'Made-up permission note' };
  const { doc, render, calls } = await mount(t, path => path === '/api/admin/advertisers/7' ? { advertiser: record, reviews: [] }
    : path === '/api/admin/advertisers?offset=0' ? { advertisers: [record], more: false, offset: 0, suppression: false } : 404);
  const { createAdvertiserSession } = await import('../admin/src/advertiserSession.js');
  // As before without a record in the address: the list only.
  await render('/admin/src/Advertisers.jsx', { session: createAdvertiserSession(null) });
  assert.deepEqual(calls, ['/api/admin/advertisers?offset=0']);
  assert.equal(doc.querySelector('h2'), null);
  await render('/admin/src/Advertisers.jsx', { key: 'record', session: createAdvertiserSession(null), openId: '7' });
  assert.deepEqual(calls.slice(1).sort(), ['/api/admin/advertisers/7', '/api/admin/advertisers?offset=0']);
  assert.equal(doc.querySelector('h2').textContent, 'Advertiser details');
  assert.equal(doc.activeElement, doc.querySelector('h2'));
  const values = [...doc.querySelectorAll('.card input, .card textarea')].map(field => field.value);
  for (const value of ['Norvandry Estates', 'Made-up front desk', 'office@norvandry.example.test', '00000 000000', 'Made-up permission note'])
    assert.ok(values.includes(value), value);
});
