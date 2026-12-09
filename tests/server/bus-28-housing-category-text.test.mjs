// BUS-28: the fixed rule that reads a housing category out of an advert's text. Only explicit labels count; two
// categories, a negation or another sense of the word ("qualified electrician", "VAT registered") give nothing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { housingCategoryFromText } from '../../server/housing-category-text.js';

const cat = text => housingCategoryFromText(text)?.category ?? null;

test('explicit labels give their category and the phrase they stand in', () => {
  for (const [text, want] of [
    ['Residential status: Qualified', 'qualified'], ['Housing status - Registered', 'registered'],
    ['HOUSING CATEGORY: registered', 'registered'], ['Residential category: Qualified', 'qualified'],
    ['A bright flat. Qualified accommodation.', 'qualified'], ['Registered property in St Helier', 'registered'],
    ['Suitable as a Registered dwelling', 'registered'], ['Qualified unit, two bedrooms', 'qualified'],
    ['Registered status only', 'registered'], ['Two bedrooms (Qualified)', 'qualified'], ['Garden flat (registered)', 'registered'],
    ['Lovely house\nQualified\nNear the beach', 'qualified'], ['Lovely house\n  - Registered.  \nNear the beach', 'registered'],
  ]) assert.equal(cat(text), want, text);
  const hit = housingCategoryFromText('Sea views.\nResidential status: Qualified\nAvailable now.');
  assert.deepEqual(hit, { category: 'qualified', phrase: 'Residential status: Qualified' });
});

test('the same label repeated is still one category', () => {
  assert.equal(cat('Qualified accommodation.\nResidential status: Qualified'), 'qualified');
});

test('both categories, or neither, give nothing', () => {
  for (const text of ['Qualified or Registered property', 'Residential status: Qualified\nRegistered accommodation', '', 'A nice flat',
    null, undefined, 42]) assert.equal(housingCategoryFromText(text), null, String(text));
});

test('other senses of the words never fire', () => {
  for (const text of ['Run by a qualified electrician', 'VAT registered business', 'The registered office is in St Helier',
    'A registered charity', 'Experienced and qualified staff', 'Registered in Jersey', 'VAT registered property',
    'Fully qualified agents will show you round', 'Registered trade mark']) assert.equal(housingCategoryFromText(text), null, text);
});

test('a negation in front reverses the sense, so it gives nothing', () => {
  for (const text of ['Non-qualified accommodation', 'non qualified property', 'Not registered property', 'Non-registered dwelling'])
    assert.equal(housingCategoryFromText(text), null, text);
});

test('the phrase is trimmed to 200 characters around the hit', () => {
  const long = `${'word '.repeat(80)}Registered accommodation ${'more '.repeat(80)}`;
  const hit = housingCategoryFromText(long);
  assert.equal(hit.category, 'registered');
  assert.ok(hit.phrase.length <= 200 && /Registered accommodation/.test(hit.phrase), hit.phrase.length);
});
