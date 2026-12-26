// Shared input checks. Everything from the browser passes through one of these.
import { z } from 'zod';
import { parseDate, parsePhone } from '../services/values.js';

export const id = z.string().regex(/^[a-f0-9]{24}$/, 'That item was not found.');
export const paise = z.number('Enter an amount.').int().positive('The amount must be more than zero.').max(1e13, 'That amount is too large.');
export const date = z.string('Enter a date.').transform((v, ctx) => {
  const d = parseDate(v.slice(0, 10));
  if (!d) ctx.addIssue({ code: 'custom', message: 'Enter a valid date.' });
  return d;
});
export const phone = z.string().max(30).transform((v, ctx) => {
  const p = parsePhone(v);
  if (p === null) ctx.addIssue({ code: 'custom', message: 'Enter a 10 digit mobile number, or start with + and the country code.' });
  return p;
});
export const terms = z.number().int().min(0, 'Payment terms cannot be negative.').max(365, 'Payment terms can be at most 365 days.');
export const words = (what, max = 120) => z.string(`Enter ${what}.`).trim().min(1, `Enter ${what}.`).max(max, `${what[0].toUpperCase()}${what.slice(1)} is too long.`);
export const invoiceFields = z.object({
  number: words('the invoice number', 60).regex(/[\p{L}\p{N}]/u, 'Enter the invoice number.'),
  customer: words('the customer name').regex(/[\p{L}\p{N}]/u, 'Enter the customer name.'),
  phone: phone.default(''),
  issueDate: date,
  dueDate: date.nullish(),
  terms: terms.nullish(),
  amount: paise,
}).refine((v) => !v.dueDate || !v.issueDate || v.dueDate >= v.issueDate, 'The due date is before the invoice date.')
  .transform((v) => ({ ...v, dueDate: v.dueDate ?? null, terms: v.terms ?? null }));
