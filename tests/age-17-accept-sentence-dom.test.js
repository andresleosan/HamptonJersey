// AGE-17: the sentence beside Accept, in the Matches tab and in Review, when the server says that an Accept now also asks the
// agency and, once it confirms, emails the client its private link (accept_agency). Switched off it is AGE-16's and today's, word for word
// (tests/age-16-accept-sentence-dom.test.js). Synthetic data only.
const test = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const React = require('react');
const { createRoot } = require('react-dom/client');

const BASE = 'Accepting approves a first availability enquiry about the property: no must-have is waived, no client details are shared and '
  + 'the search stays as it is.';
const WEBSITE = ' A home on the website is also emailed to the client 10 minutes later, unless the Accept is undone before then.';
const ASKS = ' A home that is not on the website is also asked about by email to its agency straight away, in your name.';
const LINK = ' When such a home is recorded as still available, the client is emailed its private link 10 minutes later, unless the Accept is undone before then.';
const tick = () => new Promise(resolve => setTimeout(resolve, 30));
const ago = days => new Date(Date.now() - days * 864e5).toISOString();
// A match card as the server sends it; switched on, each carries what the server says an Accept does.
const card = more => ({ id: 1, status: 'found', score: 80, requirements_status: 'meets', checks: [{ key: 'budget', result: 'meets', evidence: null, priority: 'must' }],
  created_at: ago(2), reviewed_by: null, reviewed_at: null, reject_reason: null,
  states: { evaluation: 'to_confirm', decision: 'undecided', availability: 'not_confirmed', enquiry: 'not_sent' },
  listing: { id: 'FIX-1', title: 'Fixture home', operation: 'sale', availability: 'for_sale', sale_price: 900000, currency: 'GBP', bedrooms: 3,
    bathrooms: 2, parish: 'St Helier', published: 1, has_public_photo: 1, archived_at: null, updated_at: ago(3) },
  ...more });

// A panel page in jsdom, with the panel's API answered by `answer(method, url)`.
async function panel(answer, run) {
  const { createServer } = await import('vite');
  const vite = await createServer({ logLevel: 'silent', server: { middlewareMode: true }, appType: 'custom' });
  const dom = new JSDOM('<div id="root"></div>', { url: 'http://localhost/', pretendToBeVisual: true });
  const names = ['window', 'document', 'fetch', 'Event', 'IS_REACT_ACT_ENVIRONMENT'];
  const old = Object.fromEntries(names.map(k => [k, global[k]]));
  global.window = dom.window; global.document = dom.window.document; global.Event = dom.window.Event;
  global.IS_REACT_ACT_ENVIRONMENT = true;
  global.fetch = async (url, options = {}) => {
    const [status, data] = answer(options.method ?? 'GET', new URL(url, 'http://localhost'));
    return { ok: status < 300, status, json: async () => data };
  };
  const root = createRoot(dom.window.document.getElementById('root'));
  const act = async step => React.act(async () => { await step?.(); await tick(); });
  try {
    await run({ vite, root, doc: dom.window.document, act });
  } finally {
    await React.act(async () => root.unmount());
    dom.window.close(); await vite.close();
    for (const [k, v] of Object.entries(old)) v === undefined ? delete global[k] : global[k] = v;
  }
}
const said = within => [...within.querySelectorAll('p')].map(p => p.textContent).filter(text => /approves a first availability enquiry/.test(text));

const AGENCY = (enquiry, link) => ({ accept_agency: { enquiry, link, minutes: 10 } });
for (const [state, more, sentence] of [['the enquiry only', AGENCY(true, false), BASE + ASKS], ['both', AGENCY(true, true), BASE + ASKS + LINK],
  ['the link only', AGENCY(false, true), BASE + LINK], ['both with AGE-16', { accept_email_minutes: 10, ...AGENCY(true, true) }, BASE + WEBSITE + ASKS + LINK]]) {
  test(`with ${state} on, the Matches tab says beside Accept selected what an Accept does`, async () => {
    const matches = [card(more)];
    await panel((method, url) => {
      const status = url.searchParams.get('status');
      return [200, { rankingVersion: 1, revision: 1, counts: { found: 1, shortlisted: 0, rejected: 0 }, matches: matches.filter(m => m.status === status), next: null }];
    }, async ({ vite, root, doc, act }) => {
      const { default: ApplicantMatches } = await vite.ssrLoadModule('/admin/src/ApplicantMatches.jsx');
      const applicant = { search_state: 'active', stage: 'searching', search_category: 'residential', matches_revision: 1 };
      await act(() => root.render(React.createElement(ApplicantMatches, { applicantId: 1, applicant, counts: {},
        onChange: async () => ({ applicant }), onBusy: () => {} })));
      assert.deepEqual(said(doc.getElementById('group-found').closest('section')), [sentence]);
    });
  });

  test(`with ${state} on, Review says it under its keys, also once the queue is empty`, async () => {
    const { listing, ...match } = card(more);
    let left = 1;
    await panel(() => (left-- > 0 ? [200, { match, listing, applicant: { id: 1, name: 'Fixture search', operation: 'buy', matches_revision: 1 }, remaining: 1, ...more }]
      : [200, { match: null, remaining: 0, ...more }]),
    async ({ vite, root, doc, act }) => {
      const { default: Review } = await vite.ssrLoadModule('/admin/src/Review.jsx');
      await act(() => root.render(React.createElement(Review)));
      await act();
      assert.ok(doc.querySelector('.review article.match'), 'a match is shown');
      assert.deepEqual(said(doc.querySelector('.review-queue')), [sentence]);
      // Skip: the queue is now empty, and the sentence is still the same one.
      await act(() => [...doc.querySelectorAll('.review button')].find(b => b.textContent.startsWith('Skip')).click());
      assert.equal(doc.querySelector('.review article.match'), null);
      assert.deepEqual(said(doc.querySelector('.review-queue')), [sentence]);
    });
  });
}
