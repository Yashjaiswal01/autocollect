import { Router } from 'express';
import { z } from 'zod';
import { Customer, Invoice } from '../models/index.js';
import { statusOf, today } from '../services/values.js';
import { id, phone, terms } from './checks.js';

const router = Router();
router.get('/', async (req, res) => {
  const [customers, invoices] = await Promise.all([
    Customer.find({ merchant: req.merchant._id }).sort('name').lean(),
    Invoice.find({ merchant: req.merchant._id }, 'customer amount paid dueDate').lean(),
  ]);
  const now = today();
  const totals = new Map();
  for (const i of invoices) {
    const t = totals.get(String(i.customer)) || { invoices: 0, outstanding: 0, overdue: 0 };
    t.invoices++;
    t.outstanding += i.amount - i.paid;
    if (statusOf(i, now) === 'overdue') t.overdue += i.amount - i.paid;
    totals.set(String(i.customer), t);
  }
  res.json(customers.map((c) => ({
    id: c._id, name: c.name, phone: c.phone, termsDays: c.termsDays, optedOut: c.optedOut,
    invoices: 0, outstanding: 0, overdue: 0, ...totals.get(String(c._id)),
  })));
});

router.patch('/:id', async (req, res) => {
  const input = z.object({ phone, termsDays: terms.nullable(), optedOut: z.boolean() }).parse(req.body);
  const c = await Customer.findOneAndUpdate({ _id: id.parse(req.params.id), merchant: req.merchant._id }, { $set: input });
  if (!c) return res.status(404).json({ error: 'That customer was not found.' });
  res.status(204).end();
});
export default router;
