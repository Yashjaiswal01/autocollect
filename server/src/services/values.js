// Turning text from files into clean values.
import { config } from '../config.js';

export const DAY = 86_400_000;
export const nameKey = (s) => s.toLowerCase().replace(/&/g, 'and').replace(/\bprivate\b/g, 'pvt').replace(/\blimited\b/g, 'ltd').replace(/[^\p{L}\p{N}]/gu, '');
export const numberKey = (s) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

// Dates are kept as midnight UTC, and "today" follows the business's time zone.
export function today(now = new Date()) {
  const text = new Intl.DateTimeFormat('en-CA', { timeZone: config.timeZone }).format(now);
  return new Date(`${text}T00:00:00Z`);
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
export function parseDate(value) {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : new Date(Math.floor(value.getTime() / DAY) * DAY);
  const text = String(value ?? '').trim();
  let y, m, d, match;
  if ((match = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[T ].*)?$/.exec(text))) [, y, m, d] = match.map(Number);
  // Indian order: day first
  else if ((match = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})$/.exec(text))) [, d, m, y] = match.map(Number);
  else if ((match = /^(\d{1,2})(?:st|nd|rd|th)?[-\s]+([a-z]{3,9})\.?,?[-\s]+(\d{4}|\d{2})$/i.exec(text))) {
    d = Number(match[1]); m = MONTHS.indexOf(match[2].slice(0, 3).toLowerCase()) + 1; y = Number(match[3]);
  } else if ((match = /^([a-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})$/i.exec(text))) {
    m = MONTHS.indexOf(match[1].slice(0, 3).toLowerCase()) + 1; d = Number(match[2]); y = Number(match[3]);
  } else return null;
  if (y < 100) y += 2000;
  const date = new Date(Date.UTC(y, m - 1, d));
  // Reject dates like 31 February, which JavaScript would silently move
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d ? date : null;
}

// "₹1,25,000.50" -> 12500050 paise
export function parseMoney(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? Math.round(value * 100) : null;
  const text = String(value ?? '').replace(/₹|\brs\.?|\binr\b|\/-|\s/gi, '').replace(/cr$/i, '');
  if (!/^-?(\d+|\d{1,3}(,\d{2,3})+)(\.\d{1,2})?$/.test(text)) return null;
  return Math.round(Number(text.replace(/,/g, '')) * 100);
}

// Digits with country code, as WhatsApp expects. 10 digit Indian mobiles get 91.
export function parsePhone(value) {
  const text = String(value ?? '').trim();
  let digits = text.replace(/\D/g, '');
  if (!digits) return '';
  if (!text.startsWith('+')) {
    if (digits.length === 11 && digits[0] === '0') digits = digits.slice(1);
    if (digits.length === 10) return /^[6-9]/.test(digits) ? `91${digits}` : null;
  }
  return digits.length >= 11 && digits.length <= 15 ? digits : null;
}

export function termsToDays(value) {
  const text = String(value ?? '').toLowerCase();
  if (/receipt|immediate|advance/.test(text)) return 0;
  const match = /(\d{1,3})/.exec(text);
  return match ? Number(match[1]) : null;
}

// Written due date first, then terms on the bill, then the customer's, then the merchant's.
export function dueDateFor({ dueDate, terms, issueDate }, customerTerms, merchantTerms) {
  if (dueDate) return dueDate;
  const days = terms ?? customerTerms ?? merchantTerms;
  return new Date(issueDate.getTime() + days * DAY);
}

export function statusOf(invoice, now = today()) {
  if (invoice.paid >= invoice.amount) return 'paid';
  if (invoice.dueDate < now) return 'overdue';
  return invoice.paid > 0 ? 'partial' : 'open';
}

export const formatMoney = (paise) =>
  new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: paise % 100 ? 2 : 0 }).format(paise / 100);
export const formatDate = (d) => new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(d);
