// BUS-26: how the Channels page words and filters what the route says of each channel. Made-up agencies only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { STATES, agenciesShown, agencyName, channelName, failure, inState, reading, stateOf } from '../admin/src/channel-reading.js';

const never = { hosts: [], paths: [], sub: false, last_full_pass_at: null, listings: null, recorded: null, last_attempt: null };
const http = { ...never, status: 'allowed', method: 'http', hosts: ['norvandry.example.test'], paths: ['/'] };
const READ = '2026-12-05T01:20:00.000Z', LATER = '2026-12-08T01:10:00.000Z';
const C = {
  review: { ...never, channel_id: 'c-review', status: 'pending', method: null },
  manual: { ...never, channel_id: 'c-manual', status: 'manual_only', method: 'manual' },
  denied: { ...never, channel_id: 'c-denied', status: 'denied', method: null },
  paused: { ...never, channel_id: 'c-paused', status: 'paused', method: null },
  untried: { ...http, channel_id: 'c-untried' },
  noReader: { ...http, channel_id: 'c-no-reader', last_attempt: { outcome: 'no_reader', at: LATER } },
  failed: { ...http, channel_id: 'c-failed', last_attempt: { outcome: 'unavailable', at: LATER } },
  uploaded: { ...never, channel_id: 'c-uploaded', status: 'manual_only', method: 'manual', recorded: 1 },
  halfway: { ...http, channel_id: 'c-halfway', recorded: 20, last_attempt: { outcome: 'page', at: LATER } },
  read: { ...http, channel_id: 'c-read', last_full_pass_at: READ, listings: 12, last_attempt: { outcome: 'complete', at: READ } },
  one: { ...http, channel_id: 'c-one', last_full_pass_at: READ, listings: 1 },
  stale: { ...http, channel_id: 'c-stale', last_full_pass_at: READ, listings: 12, last_attempt: { outcome: 'access_denied', at: LATER } },
  empty: { ...http, channel_id: 'c-empty', last_full_pass_at: READ, listings: 0, last_attempt: { outcome: 'complete', at: READ } },
  covered: { ...http, channel_id: 'c-covered', paths: ['/to-let'], sub: true, last_full_pass_at: READ, listings: 0 },
  // A sub-page of a site whose main channel reads it whole, before anything was read: not covered yet.
  subUnread: { ...http, channel_id: 'c-sub-unread', paths: ['/to-let'], sub: true },
};

test('each channel says its reading in the words of the market inventory', () => {
  assert.deepEqual(Object.fromEntries(Object.entries(C).map(([key, c]) => [key, reading(c)])), {
    review: 'Waiting for access review, not read', manual: 'Waiting for a manual upload, not read',
    denied: 'Not permitted, not read', paused: 'Paused, not read',
    untried: 'Waiting for its reader, not read', noReader: 'Waiting for its reader, not read', failed: 'Waiting for its reader, not read',
    uploaded: '1 listing recorded, not a full pass', halfway: '20 listings recorded, not a full pass',
    read: 'Fully read, 12 listings', one: 'Fully read, 1 listing', stale: 'Fully read, 12 listings',
    empty: 'Fully read, no listings found', covered: "Covered by the agency's main channel", subUnread: 'Waiting for its reader, not read' });
});

test('a channel never read in full says so and never shows a count of zero', () => {
  for (const key of ['review', 'manual', 'denied', 'paused', 'untried', 'noReader', 'failed', 'subUnread']) {
    assert.match(reading(C[key]), /, not read$/, key);
    assert.doesNotMatch(reading(C[key]), /\d/, key);
  }
  for (const c of Object.values(C)) assert.doesNotMatch(reading(c), /\b0\b/, c.channel_id);
});

test('the words shared with the market inventory are still the ones it uses', () => {
  const inventory = readFileSync(new URL('../admin/src/MarketInventory.jsx', import.meta.url), 'utf8');
  for (const words of ['Fully read, ', ' recorded, not a full pass', 'Not permitted, not read', 'Paused, not read',
    'Waiting for a manual upload, not read', 'Waiting for its reader, not read', 'Waiting for access review, not read']) {
    assert.ok(inventory.includes(words), `MarketInventory.jsx no longer says "${words}": reword admin/src/channel-reading.js with it`);
    assert.ok(Object.values(C).some(c => reading(c).includes(words)), words);
  }
});

test('the last failure is said only while it is newer than the last full read and the channel is still read by itself', () => {
  assert.equal(failure(C.failed), 'the site did not answer');
  assert.equal(failure(C.stale), 'the site refused access or asked to sign in');
  assert.equal(failure({ ...C.failed, last_attempt: { outcome: 'invalid_response', at: LATER } }), 'its page could not be read');
  assert.equal(failure({ ...C.failed, last_attempt: { outcome: 'rate_limited', at: LATER } }), 'the site asked to wait');
  for (const key of ['review', 'manual', 'untried', 'noReader', 'halfway', 'read', 'empty', 'covered', 'subUnread']) assert.equal(failure(C[key]), null, key);
  // Read in full again after the failure, or no longer read automatically: the failure is history.
  assert.equal(failure({ ...C.stale, last_full_pass_at: LATER, last_attempt: { outcome: 'access_denied', at: READ } }), null);
  assert.equal(failure({ ...C.failed, status: 'manual_only', method: 'manual' }), null);
});

test('every channel is in the one reading state its sentence says; a failed last attempt is one more state on top', () => {
  assert.deepEqual(Object.fromEntries(Object.entries(C).map(([key, c]) => [key, stateOf(c)])), {
    review: 'review', manual: 'manual', denied: 'closed', paused: 'closed', untried: 'reader', noReader: 'reader', failed: 'reader',
    uploaded: 'recorded', halfway: 'recorded', read: 'read', one: 'read', stale: 'read', empty: 'read', covered: 'covered', subUnread: 'reader' });
  // The filter finds a row by either: every row that says "Fully read" is read, with or without a later failure.
  assert.deepEqual(Object.keys(C).filter(key => inState(C[key], 'read')), ['read', 'one', 'stale', 'empty']);
  assert.deepEqual(Object.keys(C).filter(key => inState(C[key], 'failed')), ['failed', 'stale']);
  assert.deepEqual(Object.keys(C).filter(key => inState(C[key], 'reader')), ['untried', 'noReader', 'failed', 'subUnread']);
  assert.deepEqual(STATES.map(([key]) => key).sort(), [...new Set(Object.values(C).map(stateOf)), 'failed'].sort());
  assert.ok(STATES.every(([, name]) => /^[A-Z][a-z]/.test(name)));
});

test('an agency and a channel are named from what the directory holds', () => {
  assert.equal(agencyName('src-norvandry-estates'), 'Norvandry Estates');
  assert.equal(agencyName('src-q9-lets-je'), 'Q9 Lets Je');
  assert.equal(agencyName('halvorn-row'), 'Halvorn Row');
  assert.equal(channelName(C.read), 'norvandry.example.test');
  assert.equal(channelName(C.covered), 'norvandry.example.test/to-let');
  assert.equal(channelName(C.review), 'Channel c-review');
});

test('the list filters by text and by reading state, with the agencies read last first', () => {
  const agencies = [
    { source_ref: 'src-tivvenmoor-rooms', advertiser: null, channels: [C.review] },
    { source_ref: 'src-halvorn-row-lettings', advertiser: null, channels: [{ ...C.read, last_full_pass_at: LATER }, C.manual] },
    { source_ref: 'src-quorvale-homes', advertiser: null, channels: [C.failed] },
    { source_ref: 'src-norvandry-estates', advertiser: { id: 3, name: 'Norvandry Estates' }, channels: [C.read, C.covered] },
    { source_ref: 'src-mirrowby-estates', advertiser: null, channels: [C.denied] },
  ];
  const names = list => list.map(a => [a.name, a.channels.map(c => c.channel_id)]);
  // Read on the 8th, read on the 5th, then never read, by name. Nothing is lost or changed in the agencies given.
  assert.deepEqual(names(agenciesShown(agencies)), [['Halvorn Row Lettings', ['c-read', 'c-manual']], ['Norvandry Estates', ['c-read', 'c-covered']],
    ['Mirrowby Estates', ['c-denied']], ['Quorvale Homes', ['c-failed']], ['Tivvenmoor Rooms', ['c-review']]]);
  assert.equal(agenciesShown(agencies)[1].advertiser.id, 3);
  assert.equal(agencies[0].name, undefined);
  // Text: the agency's name or reference, a channel's site or its id; upper or lower case, spaces around ignored.
  assert.deepEqual(names(agenciesShown(agencies, ' estates ')).map(([name]) => name), ['Norvandry Estates', 'Mirrowby Estates']);
  assert.deepEqual(names(agenciesShown(agencies, 'SRC-QUOR')).map(([name]) => name), ['Quorvale Homes']);
  assert.deepEqual(names(agenciesShown(agencies, '/to-let')), [['Norvandry Estates', ['c-read', 'c-covered']]]);
  assert.deepEqual(names(agenciesShown(agencies, 'c-review')).map(([name]) => name), ['Tivvenmoor Rooms']);
  // State: only the channels in it, and only the agencies that have one.
  assert.deepEqual(names(agenciesShown(agencies, '', 'read')), [['Halvorn Row Lettings', ['c-read']], ['Norvandry Estates', ['c-read']]]);
  assert.deepEqual(names(agenciesShown(agencies, 'halvorn', 'manual')), [['Halvorn Row Lettings', ['c-manual']]]);
  assert.deepEqual(agenciesShown(agencies, 'halvorn', 'failed'), []);
  assert.deepEqual(names(agenciesShown(agencies, '', 'failed')), [['Quorvale Homes', ['c-failed']]]);
  assert.deepEqual(names(agenciesShown(agencies, '', 'reader')), [['Quorvale Homes', ['c-failed']]]);
});
