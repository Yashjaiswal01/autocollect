import { Router } from 'express';
import { z } from 'zod';
import { Customer, Invoice, Reminder } from '../models/index.js';
import { applyPayment, createInvoice } from '../services/ledger.js';
import { DAY, statusOf, today } from '../services/values.js';
import { date, id, invoiceFields, paise } from './checks.js';

const router = Router();
export const showInvoice = (i, now = today()) => ({
  id: i._id, number: i.number, issueDate: i.issueDate, dueDate: i.dueDate, amount: i.amount, paid: i.paid,
  balance: i.amount - i.paid, status: statusOf(i, now), daysLate: Math.max(0, Math.round((now - i.dueDate) / DAY)),
  lastReminderAt: i.lastReminderAt, source: i.source,
  customer: { id: i.customer._id, name: i.customer.name, phone: i.customer.phone, optedOut: i.customer.optedOut },
});

const PAGE = 50;
router.get('/', async (req, res) => {
  const query = z.object({
    status: z.enum(['all', 'unpaid', 'overdue', 'paid']).catch('all'),
    q: z.string().trim().max(100).catch(''),
    page: z.coerce.number().int().min(1).catch(1),
  }).parse(req.query);
  const filter = { merchant: req.merchant._id };
  if (query.q) {
    const text = new RegExp(query.q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    const customers = await Customer.find({ merchant: req.merchant._id, name: text }, '_id').lean();
    filter.$or = [{ number: text }, { customer: { $in: customers.map((c) => c._id) } }];
  }
  if (query.status === 'paid') filter.$expr = { $gte: ['$paid', '$amount'] };
  if (query.status === 'unpaid' || query.status === 'overdue') filter.$expr = { $lt: ['$paid', '$amount'] };
  if (query.status === 'overdue') filter.dueDate = { $lt: today() };
  const [total, invoices] = await Promise.all([
    Invoice.countDocuments(filter),
    Invoice.find(filter).sort({ dueDate: 1, _id: 1 }).skip((query.page - 1) * PAGE).limit(PAGE).populate('customer').lean(),
  ]);
  res.json({ total, pages: Math.max(1, Math.ceil(total / PAGE)), invoices: invoices.map((i) => showInvoice(i)) });
});

router.post('/', async (req, res) => {
  const input = invoiceFields.parse(req.body);
  try {
    const invoice = await createInvoice(req.merchant, input, 'manual');
    res.status(201).json({ id: invoice._id });
  } catch (e) {
    if (e.code !== 11000) throw e;
    res.status(409).json({ error: `Invoice ${input.number} already exists.` });
  }
});

router.get('/:id', async (req, res) => {
  const mine = { _id: id.parse(req.params.id), merchant: req.merchant._id };
  const invoice = await Invoice.findOne(mine).populate('customer').lean();
  if (!invoice) return res.status(404).json({ error: 'That invoice was not found.' });
  const reminders = await Reminder.find({ invoice: invoice._id, merchant: req.merchant._id }).sort('-createdAt').limit(20).lean();
  res.json({
    ...showInvoice(invoice),
    payments: invoice.payments.map(({ amount, date, reference }) => ({ amount, date, reference })),
    reminders: reminders.map((r) => ({ id: r._id, status: r.status, error: r.error, at: r.createdAt })),
  });
});

router.post('/:id/payments', async (req, res) => {
  const input = z.object({ amount: paise, date, reference: z.string().trim().max(200).default('') }).parse(req.body);
  const done = await applyPayment(req.merchant._id, id.parse(req.params.id), input);
  if (!done) return res.status(409).json({ error: 'That is more than the balance, or the invoice was not found.' });
  res.status(201).json({ paid: done.paid });
});

router.delete('/:id', async (req, res) => {
  const mine = { _id: id.parse(req.params.id), merchant: req.merchant._id };
  const gone = await Invoice.findOneAndDelete(mine);
  if (!gone) return res.status(404).json({ error: 'That invoice was not found.' });
  await Reminder.deleteMany({ invoice: gone._id, merchant: req.merchant._id });
  res.status(204).end();
});
export default router;
