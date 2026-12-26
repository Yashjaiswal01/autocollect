// Saving invoices and matching payments to them.
import { createHash } from 'node:crypto';
import { Customer, Invoice } from '../models/index.js';
import { dueDateFor, nameKey, numberKey } from './values.js';

export async function findOrCreateCustomer(merchantId, { name, phone }) {
  const customer = await Customer.findOneAndUpdate(
    { merchant: merchantId, nameKey: nameKey(name) },
    { $setOnInsert: { name } },
    { upsert: true, returnDocument: 'after' }
  );
  // Fill in a missing number, but never replace one the merchant already has
  if (phone && !customer.phone) {
    customer.phone = phone;
    await customer.save();
  }
  return customer;
}

export async function createInvoice(merchant, row, source) {
  const customer = await findOrCreateCustomer(merchant._id, { name: row.customer, phone: row.phone });
  return Invoice.create({
    merchant: merchant._id,
    customer: customer._id,
    number: row.number,
    numberKey: numberKey(row.number),
    issueDate: row.issueDate,
    dueDate: dueDateFor(row, customer.termsDays, merchant.termsDays),
    amount: row.amount,
    source,
  });
}

// Compare extracted invoices with what is already saved.
export async function reviewInvoices(merchant, rows) {
  const [saved, customers] = await Promise.all([
    Invoice.find({ merchant: merchant._id, numberKey: { $in: rows.map((r) => numberKey(r.number)) } }).lean(),
    Customer.find({ merchant: merchant._id }).lean(),
  ]);
  const byNumber = new Map(saved.map((i) => [i.numberKey, i]));
  const byName = new Map(customers.map((c) => [c.nameKey, c]));
  const seen = new Set();
  return rows.map((row) => {
    if (row.problems.length) return { ...row, action: 'fix' };
    const key = numberKey(row.number);
    if (seen.has(key)) return { ...row, action: 'skip', note: 'Repeated in this file' };
    seen.add(key);
    const customer = byName.get(nameKey(row.customer));
    const dueDate = dueDateFor(row, customer?.termsDays, merchant.termsDays);
    const dueFrom = row.dueDate ? 'file' : row.terms !== null ? 'terms' : 'default';
    const old = byNumber.get(key);
    if (!old) return { ...row, dueDate, dueFrom, action: 'add' };
    return old.amount === row.amount
      ? { ...row, dueDate, dueFrom, action: 'skip', note: 'Already saved' }
      : { ...row, dueDate, dueFrom, action: 'conflict', note: 'Already saved with a different amount', savedAmount: old.amount };
  });
}

export const paymentKey = (p) =>
  createHash('sha256').update([p.date.toISOString().slice(0, 10), p.amount, p.reference.toLowerCase().replace(/\s+/g, ' ')].join('|')).digest('hex').slice(0, 24);

/*
 * Match bank payments to unpaid invoices, most certain first:
 *   1. the invoice number appears in the reference
 *   2. the customer's name appears and one of their invoices has this balance
 *   3. exactly one unpaid invoice has this balance (only a suggestion)
 */
export async function reviewPayments(merchantId, rows) {
  const invoices = await Invoice.find({ merchant: merchantId }).populate('customer', 'name nameKey').sort('dueDate').lean();
  const used = new Set(invoices.flatMap((i) => i.payments.map((p) => p.key).filter(Boolean)));
  const balance = new Map(invoices.map((i) => [String(i._id), i.amount - i.paid]));
  const repeats = new Map();

  return rows.map((row) => {
    if (row.problems.length) return { ...row, action: 'fix' };
    // Two identical lines in one statement are two payments, so number them
    const base = paymentKey(row);
    const n = repeats.get(base) || 0;
    repeats.set(base, n + 1);
    const key = n ? `${base}-${n}` : base;
    if (used.has(key)) return { ...row, key, action: 'skip', note: 'Already recorded' };

    const left = (i) => balance.get(String(i._id));
    const text = `${row.number} ${row.reference}`;
    const packed = numberKey(text);
    const tokens = new Set(text.split(/[\s,;:|()]+/).map(numberKey));
    const payer = nameKey(`${row.customer} ${row.reference}`);
    const open = invoices.filter((i) => left(i) > 0);

    // Short numbers such as "12" must stand alone, or they would match almost anything
    const mentions = (i) => tokens.has(i.numberKey) || (i.numberKey.length >= 6 && new RegExp(`(?<!\\d)${i.numberKey}(?!\\d)`).test(packed));
    const named = invoices.filter(mentions);
    let match = named.find((i) => left(i) > 0);
    let how = 'number';
    if (!match && named.length) return { ...row, key, action: 'unmatched', note: `${named[0].number} is already fully paid` };
    if (!match) {
      match = open.find((i) => left(i) === row.amount && i.customer.nameKey.length >= 4 && payer.includes(i.customer.nameKey));
      how = 'customer';
    }
    if (!match) {
      const same = open.filter((i) => left(i) === row.amount);
      if (same.length === 1) [match] = same;
      how = 'amount';
    }
    if (!match) return { ...row, key, action: 'unmatched', note: 'No matching invoice' };
    if (row.amount > left(match))
      return { ...row, key, action: 'unmatched', note: `More than the balance on ${match.number}` };

    const result = { ...row, key, invoiceId: match._id, invoiceNumber: match.number, customerName: match.customer.name, balance: left(match), how };
    if (how !== 'amount') balance.set(String(match._id), left(match) - row.amount);
    return { ...result, action: how === 'amount' ? 'suggest' : 'apply', partial: row.amount < result.balance };
  });
}

// One atomic update: it cannot overpay an invoice or record the same payment twice.
export async function applyPayment(merchantId, invoiceId, { amount, date, reference = '', key }) {
  if (key && (await Invoice.exists({ merchant: merchantId, 'payments.key': key }))) return null;
  const filter = { _id: invoiceId, merchant: merchantId, $expr: { $lte: [{ $add: ['$paid', amount] }, '$amount'] } };
  if (key) filter['payments.key'] = { $ne: key };
  return Invoice.findOneAndUpdate(
    filter,
    { $inc: { paid: amount }, $push: { payments: { amount, date, reference, key } } },
    { returnDocument: 'after' }
  );
}
