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
    ['A bright flat. Qualified accommodation.', 'qualified'], ['Qualified unit, two bedrooms', 'qualified'],
    ['Two bedrooms (Qualified)', 'qualified'], ['Garden flat (registered)', 'registered'],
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
  const long = `${'word '.repeat(80)}Qualified accommodation ${'more '.repeat(80)}`;
  const hit = housingCategoryFromText(long);
  assert.equal(hit.category, 'qualified');
  assert.ok(hit.phrase.length <= 200 && /Qualified accommodation/.test(hit.phrase), hit.phrase.length);
});

test('a negation, an exclusion or another trade in the sentence or the line before gives nothing for the whole text', () => {
  for (const text of ['Not suitable for Registered status', 'No Registered status applicants', 'Registered status not accepted',
    'This is not a Registered property', 'Not suitable for:\nRegistered', 'Previously tourism registered accommodation',
    'Formerly a hotel\nQualified accommodation now.', 'Except Registered property', 'Excluding Registered dwelling',
    'Never a Qualified unit', 'Unsuitable for Registered property', 'A former guest house, Registered property',
    'Holiday lodging (Registered)', 'Not for tourists:\nResidential status: Qualified',
    'Registered property. Qualified accommodation not available', 'Unqualified Qualified property'])
    assert.equal(housingCategoryFromText(text), null, text);
  // The word sits in a hit's own sentence only: a "no" two sentences away does not cancel it.
  assert.equal(cat('No pets. Garden. Qualified accommodation'), null); // a "no" in the six words before the word vetoes the text
  assert.equal(cat('Residential status: Qualified. No smoking'), 'qualified');
});

test('a bare word on a line, and "status" after the word, are not labels', () => {
  for (const text of ['Lovely house\nQualified\nNear the beach', 'Registered status only', 'Qualified status applicants welcome'])
    assert.equal(housingCategoryFromText(text), null, text);
});

test('second review: lists of exclusions, other registers, agency names and a bare "(Registered)" give nothing', () => {
  for (const text of ['Not suitable for:\n- Entitled for Work Only\n- (Registered)', 'Restrictions: Entitled or Licensed only\n\n(Registered)',
    'Registered property, approx. 2 miles from town. Unavailable to anyone with no Registered status', 'Rent Safe registered property',
    'Visit Jersey registered accommodation', 'Our engineer (qualified)', 'Internal market reference. Advertised by Registered Property Lettings. Source availability: to let.',
    'Flat in town\nSource: https://agency.example.test/registered-property-lettings/1'])
    assert.equal(housingCategoryFromText(text), null, text);
  // The app's own lines are not the advert: a real label elsewhere still counts.
  assert.equal(cat('Internal market reference. Advertised by Registered Property Lettings.\nResidential status: Qualified\nOriginal listing https://x.example.test/a'), 'qualified');
  for (const [text, want] of [['Qualified accommodation, no pets', 'qualified'], ['Residential status: Qualified - no smokers', 'qualified'],
    ['Two bedroom flat (Registered)', 'registered'], ['Garden house (qualified)', 'qualified']]) assert.equal(cat(text), want, text);
  // A parenthesis with no property noun before it, or after a cue, is not a label.
  for (const text of ['Fully insured (Qualified)', 'Not a flat (Registered)']) assert.equal(housingCategoryFromText(text), null, text);
});

test('third review: an Entitled/Licensed-only text, both category words, and an agency named by hand give nothing', () => {
  for (const text of ['Sorry - Entitled & Licensed only!\nRegistered accommodation seekers please see our other homes',
    'Advertised by Registered Property Lettings Ltd.', 'Marketed by Registered Property Estates', 'Courtesy of Smith Lettings, Registered property',
    'Qualified accommodation. Not for registered tenants', 'Registered property. Licensed or Entitled only'])
    assert.equal(housingCategoryFromText(text), null, text);
  for (const [text, want] of [['Residential status: Qualified', 'qualified'], ['Qualified accommodation.', 'qualified'],
    ['Two bedrooms (Qualified)', 'qualified'], ['Housing category: Registered\nAvailable now', 'registered'],
    ['Qualified accommodation, no pets', 'qualified'],
    ['Qualified accommodation. Entitled or Licensed buyers only', 'qualified']]) assert.equal(cat(text), want, text);
});

// Fourth review (10-dic): a wrong Registered offers a Qualified-only home to someone who cannot occupy it, so Registered is read
// only from its explicit labels, and a text that contradicts the label gives nothing.
test('fourth review: Registered only from "status: Registered" or "(Registered)" after a home; free text and contradictions give nothing', () => {
  for (const text of ['Registered property in St Helier', 'Suitable as a Registered dwelling', 'Registered property with no onward chain',
    'Spacious 3 bed house. Landlord is a registered property owner and lives abroad.',
    'Registered property available only to Entitled or Licensed persons', 'Registered accommodation \u2013 unavailable',
    'Residential status: Registered\n\nPlease note Registered status tenants cannot take this flat',
    'Three bed flat (Registered). Available only to Entitled or Licensed persons.'])
    assert.equal(housingCategoryFromText(text), null, text);
  for (const [text, want] of [['Housing status - Registered', 'registered'], ['Garden flat (registered)', 'registered'],
    ['Residential status: Registered\nAvailable now', 'registered'], ['Qualified property in St Helier', 'qualified']])
    assert.equal(cat(text), want, text);
});
