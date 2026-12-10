// BUS-28: the matcher's housing gate. Off (the default) a listing with no housing category stays "to confirm" for
// Entitled for Work Only and Registered status; on, that cell is a failed must-have, so it is never offered to them.
// Every other status, and every listing with a category, is evaluated as before.
import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluate } from '../../server/matching.js';

const rentAt = { operation: 'rent', rent: 1500, rent_period: 'month', currency: 'GBP', availability: 'to_let', archived_at: null,
  use: 'residential', parish: 'St Helier', bedrooms: 2 };
const buyAt = { operation: 'sale', sale_price: 500000, currency: 'GBP', availability: 'for_sale', archived_at: null,
  use: 'residential', parish: 'St Helier', bedrooms: 2, tenure_type: 'share_transfer' };
const person = (operation, housing_status, extra = {}) => ({ search_category: 'residential', operation, housing_status,
  budget_max: operation === 'rent' ? 2000 : 600000, ...extra });
const housing = r => r.checks.find(c => c.key === 'housing');
const MESSAGE = 'Housing category to confirm: not offered to Entitled for Work Only or Registered status';
const GATED = ['entitled_work_only', 'standard'], OTHER = ['permanent_entitled', 'entitled', 'licensed', 'licensed_lease_only', 'not_sure', null];

test('off by default: the missing category is still "to confirm" for the two statuses', () => {
  for (const [op, l] of [['rent', rentAt], ['buy', buyAt]]) for (const s of GATED) {
    for (const r of [evaluate(person(op, s), l), evaluate(person(op, s), l, {}), evaluate(person(op, s), l, { housingGate: false })]) {
      assert.deepEqual(housing(r), { key: 'housing', result: 'unknown', evidence: 'Housing category not given' }, `${op} ${s}`);
      assert.equal(r.pass, true);
    }
  }
});

test('on: the missing category fails the housing must-have for the two statuses, with its reason', () => {
  for (const [op, l] of [['rent', rentAt], ['buy', buyAt]]) for (const s of GATED) {
    const r = evaluate(person(op, s), l, { housingGate: true });
    assert.deepEqual(housing(r), { key: 'housing', result: 'fails', evidence: MESSAGE }, `${op} ${s}`);
    assert.equal(r.pass, false);
    assert.equal(r.requirements_status, 'excluded');
  }
});

test('on: the same with the requirement priorities of a current search', () => {
  const priorities = JSON.stringify({ version: 1, values: { budget: 'must' }, unknown: [] });
  const r = evaluate(person('rent', 'standard', { requirement_priorities: priorities }), rentAt, { housingGate: true });
  assert.equal(r.pass, false);
  assert.equal(housing(r).result, 'fails');
  assert.equal(evaluate(person('rent', 'standard', { requirement_priorities: priorities }), rentAt).pass, true);
});

test('on: other statuses, and listings with a category, are evaluated exactly as before', () => {
  for (const [op, l] of [['rent', rentAt], ['buy', buyAt]]) {
    for (const s of OTHER) assert.deepEqual(evaluate(person(op, s), l, { housingGate: true }), evaluate(person(op, s), l), `${op} ${s}`);
    for (const category of ['qualified', 'registered']) for (const s of [...GATED, ...OTHER])
      assert.deepEqual(evaluate(person(op, s), { ...l, housing_category: category }, { housingGate: true }),
        evaluate(person(op, s), { ...l, housing_category: category }), `${op} ${s} ${category}`);
  }
  // A Royal Court sale has no category cell: the gate leaves it alone.
  const court = { ...buyAt, tenure_type: 'freehold' };
  for (const s of GATED) assert.deepEqual(evaluate(person('buy', s), court, { housingGate: true }), evaluate(person('buy', s), court));
});

test('on: an applicant with no status is unchanged by the gate', () => {
  for (const [op, l] of [['rent', rentAt], ['buy', buyAt]])
    assert.deepEqual(evaluate(person(op, undefined), l, { housingGate: true }), evaluate(person(op, undefined), l));
});

test('on: with no tenure given either, the no-category sale is gated too (the tenure may be a share transfer); Royal Court sales stay', () => {
  const noTenure = { ...buyAt, tenure_type: null };
  for (const s of GATED) {
    assert.deepEqual(housing(evaluate(person('buy', s), noTenure)), { key: 'housing', result: 'unknown', evidence: 'Tenure not given' }, s);
    const r = evaluate(person('buy', s), noTenure, { housingGate: true });
    assert.deepEqual(housing(r), { key: 'housing', result: 'fails', evidence: MESSAGE }, s);
    assert.equal(r.pass, false);
    // With a category given, the tenure cell is as before.
    assert.deepEqual(evaluate(person('buy', s), { ...noTenure, housing_category: 'registered' }, { housingGate: true }),
      evaluate(person('buy', s), { ...noTenure, housing_category: 'registered' }), s);
  }
  for (const s of ['licensed_lease_only', 'entitled', null])
    assert.deepEqual(evaluate(person('buy', s), noTenure, { housingGate: true }), evaluate(person('buy', s), noTenure), String(s));
  for (const s of GATED) for (const tenure_type of ['freehold', 'leasehold'])
    assert.deepEqual(evaluate(person('buy', s), { ...buyAt, tenure_type }, { housingGate: true }), evaluate(person('buy', s), { ...buyAt, tenure_type }));
});
