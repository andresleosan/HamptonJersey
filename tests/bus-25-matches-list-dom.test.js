// BUS-25: the Matches tab as a list with Details, the folded group of failed must-haves, and Review's Accept.
// Synthetic data only.
const test = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const React = require('react');
const { createRoot } = require('react-dom/client');

const SCOPE = 'Shortlisting approves a first availability enquiry about the property, nothing else: '
  + 'no must-have is waived, no client details are shared and the search stays as it is.';
const tick = () => new Promise(resolve => setTimeout(resolve, 30));
const check = (key, result, priority) => ({ key, result, evidence: null, priority });
// A match card as the server sends it: its listing, its checks and the summary they were stored with.
const card = (id, title, requirements_status, checks, over = {}) => ({ id, status: 'found', score: 80 - id, requirements_status, checks,
  created_at: '2026-11-10T10:00:00.000Z', reviewed_by: null, reviewed_at: null, reject_reason: null,
  states: { evaluation: 'to_confirm', decision: 'undecided', availability: 'not_confirmed', enquiry: 'not_sent' },
  listing: { id: `FIX-${id}`, title, operation: 'sale', availability: 'for_sale', sale_price: 900000 + id, currency: 'GBP', bedrooms: 3,
    bathrooms: 2, parish: 'St Helier', published: 1, has_public_photo: 1, archived_at: null, updated_at: '2026-11-09T10:00:00.000Z' }, ...over });
const fixtures = () => [
  card(1, 'Fixture to confirm', 'pending', [check('budget', 'meets', 'must'), check('parking', 'unknown', 'must')]),
  card(2, 'Fixture met', 'meets', [check('budget', 'meets', 'must'), check('furnished', 'fails', 'preferred')]),
  card(3, 'Fixture failed', 'alternative', [check('budget', 'meets', 'must'), check('bedrooms', 'fails', 'must')]),
];

// A panel page in jsdom, with the panel's API answered by `answer(method, url, body)`.
async function panel(answer, run) {
  const { createServer } = await import('vite');
  const vite = await createServer({ logLevel: 'silent', server: { middlewareMode: true }, appType: 'custom' });
  const dom = new JSDOM('<div id="root"></div>', { url: 'http://localhost/', pretendToBeVisual: true });
  const names = ['window', 'document', 'fetch', 'Event', 'IS_REACT_ACT_ENVIRONMENT'];
  const old = Object.fromEntries(names.map(k => [k, global[k]]));
  global.window = dom.window; global.document = dom.window.document; global.Event = dom.window.Event;
  global.IS_REACT_ACT_ENVIRONMENT = true;
  const calls = [];
  global.fetch = async (url, options = {}) => {
    const method = options.method ?? 'GET', body = options.body ? JSON.parse(options.body) : undefined;
    calls.push({ method, url: String(url), body });
    const [status, data] = answer(method, new URL(url, 'http://localhost'), body);
    return { ok: status < 300, status, json: async () => data };
  };
  const root = createRoot(dom.window.document.getElementById('root'));
  const doc = dom.window.document;
  const act = async step => React.act(async () => { await step?.(); await tick(); });
  try {
    await run({ vite, root, doc, act, calls, window: dom.window });
  } finally {
    await React.act(async () => root.unmount());
    dom.window.close(); await vite.close();
    for (const [k, v] of Object.entries(old)) v === undefined ? delete global[k] : global[k] = v;
  }
}
const group = (doc, status) => doc.getElementById(`group-${status}`).closest('section');
const row = (doc, title) => [...doc.querySelectorAll('article.match')].find(a => a.querySelector('h3 a').textContent === title);
const button = (within, label) => [...within.querySelectorAll('button')].find(b => b.textContent.trim().startsWith(label));
const facts = article => [...article.querySelectorAll('.match-tally span')].map(s => s.textContent);

test('the Matches tab lists one compact row per home; Details opens today\'s card in place and keeps the focus', async () => {
  const matches = fixtures();
  await panel((method, url, body) => {
    if (method === 'PUT') {
      const m = matches.find(x => x.id === Number(url.pathname.split('/').pop()));
      Object.assign(m, { status: body.status, reviewed_by: 'admin@example.test', reviewed_at: '2026-11-11T10:00:00.000Z',
        states: { ...m.states, decision: 'approved' } });
      return [200, { match: m, revision: 1 }];
    }
    const status = url.searchParams.get('status'), counts = Object.fromEntries(['found', 'shortlisted', 'rejected']
      .map(s => [s, matches.filter(m => m.status === s).length]));
    return [200, { rankingVersion: 1, revision: 1, counts, matches: matches.filter(m => m.status === status), next: null }];
  }, async ({ vite, root, doc, act, calls }) => {
    const { default: ApplicantMatches } = await vite.ssrLoadModule('/admin/src/ApplicantMatches.jsx');
    const applicant = { search_state: 'active', stage: 'searching', search_category: 'residential', matches_revision: 1 };
    await act(() => root.render(React.createElement(ApplicantMatches, { applicantId: 1, applicant, counts: {},
      onChange: async () => ({ applicant }), onBusy: () => {} })));

    // One row per home: its price, bedrooms, the three counts and the line of why. Nothing else of the card yet.
    const found = group(doc, 'found');
    assert.equal(found.querySelector('h2 .count').textContent, '3', 'the total counts every found match');
    assert.equal(found.querySelectorAll('article.match.compact').length, 3);
    assert.equal(doc.querySelectorAll('dl.checks, dl.match-states, .match-actions, .match-photo').length, 0);
    const first = row(doc, 'Fixture to confirm');
    assert.equal(first.querySelector('.match-price .num').textContent, '£900,001');
    assert.match(first.querySelector('.match-price').textContent, /3 bedrooms/);
    assert.deepEqual(facts(first), ['Meets 1', 'To confirm 1', 'Fails 0']);
    assert.equal(first.querySelector('.match-line').textContent, 'To confirm: Parking.');
    assert.deepEqual(facts(row(doc, 'Fixture met')), ['Meets 1', 'To confirm 0', 'Fails 1']);
    assert.equal(row(doc, 'Fixture met').querySelector('.match-line').textContent, 'Meets the stated must-haves. Preference not met: Furnished.');

    // The home that fails a must-have goes last, in a folded group that says why it is there; it is not ticked in a batch.
    const folded = found.querySelector('details.match-out');
    assert.ok(folded, 'a folded group');
    assert.equal(folded.open, false);
    assert.match(folded.querySelector('summary').textContent, /Not in Review: a must-have fails/);
    assert.match(folded.querySelector('summary').textContent, /1 on this page/);
    assert.deepEqual([...folded.querySelectorAll('article.match h3 a')].map(a => a.textContent), ['Fixture failed']);
    assert.equal(row(doc, 'Fixture failed').querySelector('.match-line').textContent, 'Must-have not met: Bedrooms.');
    assert.equal(folded.compareDocumentPosition(row(doc, 'Fixture met')) & 2, 2, 'after the homes Review serves'); // 2: preceding
    assert.equal(folded.querySelectorAll('input[type=checkbox]').length, 0);
    assert.deepEqual([...found.querySelectorAll('input[type=checkbox]')].map(i => i.closest('label').textContent),
      ['Select Fixture to confirm', 'Select Fixture met']);

    // The batch keeps working under its new name, with what it approves said beside it, word for word.
    assert.equal(button(found, 'Accept selected').textContent, 'Accept selected (0)');
    assert.equal(button(found, 'Accept selected').disabled, true);
    assert.equal(button(found, 'Shortlist selected'), undefined);
    assert.ok([...found.querySelectorAll('p')].some(p => p.textContent === SCOPE), 'the approval scope, unchanged');
    await act(() => row(doc, 'Fixture met').querySelector('input[type=checkbox]').click());
    assert.equal(button(found, 'Accept selected').textContent, 'Accept selected (1)');

    // Details: a real button that says whether it is open, opens the full card in place and keeps the focus.
    const details = () => button(row(doc, 'Fixture to confirm'), 'Details');
    assert.equal(details().getAttribute('aria-expanded'), 'false');
    assert.match(details().textContent, /^Details of Fixture to confirm.$/);
    details().focus();
    await act(() => details().click());
    assert.equal(details().getAttribute('aria-expanded'), 'true');
    assert.equal(doc.activeElement, details(), 'the focus stays on Details');
    const open = row(doc, 'Fixture to confirm');
    assert.equal(open.classList.contains('compact'), false);
    assert.equal(open.querySelectorAll('dl.checks > div').length, 2, 'every check, as today');
    assert.ok(open.querySelector('dl.match-states') && open.querySelector('.match-photo'));
    assert.deepEqual(facts(open), ['Meets 1', 'To confirm 1', 'Fails 0'], 'the open card keeps its counts');
    assert.equal(doc.querySelectorAll('article.match.compact').length, 2, 'the other rows stay closed');
    assert.equal(open.querySelector('input[type=checkbox]').closest('label').textContent, 'Select Fixture to confirm');
    assert.ok(button(open, 'Reject'), 'everything the card does is still there');
    assert.equal(button(open, 'Shortlist'), undefined);

    // Accept from the open card: stored as shortlisted, as before; the card moves to its group and stays open.
    await act(() => button(open, 'Accept').click());
    assert.deepEqual(calls.filter(c => c.method === 'PUT').map(c => [c.url, c.body]),
      [['/api/admin/matches/1', { status: 'shortlisted', from: 'found', matches_revision: 1 }]]);
    assert.match(doc.querySelector('[role=status]').textContent, /Shortlisted Fixture to confirm\./);
    const moved = [...group(doc, 'shortlisted').querySelectorAll('article.match')];
    assert.deepEqual(moved.map(a => a.querySelector('h3 a').textContent), ['Fixture to confirm']);
    assert.equal(moved[0].classList.contains('compact'), false, 'still open after the list reloads');
    assert.ok(button(moved[0], 'Undo'));
    assert.equal(moved[0].querySelectorAll('input[type=checkbox]').length, 0, 'only found matches are ticked');
    await act(() => details().click());
    assert.equal(row(doc, 'Fixture to confirm').classList.contains('compact'), true, 'and closes again');
    assert.equal(details().getAttribute('aria-expanded'), 'false');
  });
});

test('a page that holds only failed must-haves shows its folded group, not the empty list', async () => {
  const matches = [fixtures()[2], card(4, 'Fixture failed too', 'alternative', [check('budget', 'fails', 'must')])];
  await panel((method, url, body) => {
    if (method === 'PUT') {
      const m = matches.find(x => x.id === Number(url.pathname.split('/').pop()));
      Object.assign(m, { status: body.status, reject_reason: body.reject_reason, states: { ...m.states, decision: 'rejected' } });
      return [200, { match: m, revision: 1 }];
    }
    const status = url.searchParams.get('status');
    return [200, { rankingVersion: 1, revision: 1, counts: { found: matches.filter(m => m.status === 'found').length },
      matches: matches.filter(m => m.status === status), next: null }];
  }, async ({ vite, root, doc, act, calls, window }) => {
    const { default: ApplicantMatches } = await vite.ssrLoadModule('/admin/src/ApplicantMatches.jsx');
    const applicant = { search_state: 'active', stage: 'searching', search_category: 'residential', matches_revision: 1 };
    await act(() => root.render(React.createElement(ApplicantMatches, { applicantId: 1, applicant, counts: {},
      onChange: async () => ({ applicant }), onBusy: () => {} })));
    const found = group(doc, 'found'), folded = () => found.querySelector('details.match-out');
    assert.doesNotMatch(found.textContent, /No listings to review right now/);
    assert.equal(folded().querySelectorAll('article.match').length, 2);
    assert.match(folded().querySelector('summary').textContent, /2 on this page/);
    assert.match(folded().textContent, /Details says what fails/);
    // Opened by a person, it stays open while the list reloads, and each home can be decided from its Details.
    await act(() => { folded().open = true; folded().dispatchEvent(new window.Event('toggle')); });
    await act(() => button(row(doc, 'Fixture failed'), 'Details').click());
    assert.ok(button(row(doc, 'Fixture failed'), 'Accept'), 'it can still be accepted, one by one');
    await act(() => button(row(doc, 'Fixture failed'), 'Reject').click());
    await act(() => button(row(doc, 'Fixture failed'), 'Price').click());
    assert.deepEqual(calls.filter(c => c.method === 'PUT').map(c => c.body),
      [{ status: 'rejected', reject_reason: 'price', from: 'found', matches_revision: 1 }]);
    assert.equal(folded().open, true, 'still open after the reload');
    assert.deepEqual([...folded().querySelectorAll('article.match h3 a')].map(a => a.textContent), ['Fixture failed too']);
    assert.match(folded().querySelector('summary').textContent, /1 on this page/);
  });
});

test('Review offers Accept, Reject and Skip with the line of why; the stored value stays shortlisted', async () => {
  const [pending] = fixtures(), { listing, ...match } = pending;
  await panel((method, url) => method === 'PUT' ? [200, { match: { ...pending, status: 'shortlisted' }, revision: 2 }]
    : url.searchParams.has('after') ? [200, { match: null, remaining: 0 }]
    : [200, { match, listing, applicant: { id: 1, name: 'Fixture search', operation: 'buy', matches_revision: 1 }, remaining: 1 }],
  async ({ vite, root, doc, act, calls, window }) => {
    const { default: Review } = await vite.ssrLoadModule('/admin/src/Review.jsx');
    await act(() => root.render(React.createElement(Review)));
    await act();
    const queue = doc.querySelector('.review-queue'), shown = doc.querySelector('.review article.match');
    // The key legend: A is Accept, and it says that accepting shortlists.
    const keys = [...queue.querySelectorAll('dl.shortcuts dd')].map(d => d.textContent);
    assert.deepEqual(keys, ['Accept: the home is shortlisted', 'Reject', 'Choose a rejection reason', 'Skip', 'Cancel']);
    assert.ok([...queue.querySelectorAll('p')].some(p => p.textContent === SCOPE), 'the approval scope, unchanged');
    assert.match(doc.querySelector('.head').textContent, /A home that fails a must-have is not shown here: it stays in its search's Matches tab\./);
    // The card: full, never folded, with the three buttons and their keys, the counts and the line of why.
    assert.equal(shown.classList.contains('compact'), false);
    assert.equal(button(shown, 'Details'), undefined);
    assert.deepEqual([...shown.querySelectorAll('.match-actions button')].slice(0, 3).map(b => b.textContent),
      ['Accept Fixture to confirmA', 'Reject Fixture to confirmR', 'Skip Fixture to confirmS']);
    assert.equal(button(shown, 'Accept').getAttribute('aria-keyshortcuts'), 'A');
    assert.deepEqual(facts(shown), ['Meets 1', 'To confirm 1', 'Fails 0']);
    assert.equal(shown.querySelector('.match-line').textContent, 'To confirm: Parking.');
    assert.match(shown.querySelector('dl.match-states').textContent, /Requirements to confirm/, 'marked to confirm');
    // A, by keyboard: the review saved is the same value as before.
    doc.getElementById('match-1').focus();
    await act(() => doc.getElementById('match-1').dispatchEvent(new window.KeyboardEvent('keydown', { key: 'a', bubbles: true })));
    assert.deepEqual(calls.filter(c => c.method === 'PUT').map(c => c.body), [{ status: 'shortlisted', from: 'found', matches_revision: 1 }]);
    assert.match(doc.querySelector('.review-msg').textContent, /^Shortlisted\. 0 left\./);
    assert.ok(button(doc.querySelector('.review-msg'), 'Undo'), 'the last action can still be undone');
  });
});
