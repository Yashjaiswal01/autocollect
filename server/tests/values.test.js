import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dueDateFor, nameKey, parseDate, parseMoney, parsePhone, termsToDays } from '../src/services/values.js';

const day = (v) => parseDate(v)?.toISOString().slice(0, 10) ?? null;
test('reads dates the Indian way and refuses impossible ones', () => {
  for (const v of ['05/11/2026', '5-11-26', '5 Nov 2026', '5th November, 2026', 'Nov 5, 2026', '2026-11-05', '05.11.2026']) assert.equal(day(v), '2026-11-05', v);
  for (const v of ['31/02/2026', '13/13/2026', 'soon', '', null]) assert.equal(day(v), null);
});
test('reads rupees as whole paise', () => {
  assert.equal(parseMoney('₹1,25,000.50'), 12500050);
  assert.equal(parseMoney('Rs. 8,750/-'), 875000);
  assert.equal(parseMoney(1234.56), 123456);
  assert.equal(parseMoney('INR 900'), 90000);
  for (const v of ['', 'abc', '1,2', '12.345']) assert.equal(parseMoney(v), null, v);
});
test('reads phone numbers', () => {
  assert.equal(parsePhone('98765 43210'), '919876543210');
  assert.equal(parsePhone('098765-43210'), '919876543210');
  assert.equal(parsePhone('+1 202 555 0101'), '12025550101');
  assert.equal(parsePhone(''), '');
  assert.equal(parsePhone('12345'), null);
});
test('calculates due dates in the right order', () => {
  const issueDate = parseDate('2026-01-31');
  const due = (row, c, m) => dueDateFor({ issueDate, dueDate: null, terms: null, ...row }, c, m).toISOString().slice(0, 10);
  assert.equal(due({ dueDate: parseDate('2026-02-05'), terms: 90 }, 15, 30), '2026-02-05');
  assert.equal(due({ terms: termsToDays('Net 45') }, 15, 30), '2026-03-17');
  assert.equal(due({ terms: termsToDays('Due on receipt') }, 15, 30), '2026-01-31');
  assert.equal(due({}, 15, 30), '2026-02-15');
  assert.equal(due({}, null, 30), '2026-03-02');
});
test('treats spellings of one company as the same', () => assert.equal(nameKey('Orchid Furnishings Pvt. Ltd.'), nameKey('ORCHID Furnishings Private Limited')));
