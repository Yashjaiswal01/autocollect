import { Router } from 'express';
import { Invoice } from '../models/index.js';
import { DAY, today } from '../services/values.js';

const router = Router();
router.get('/', async (req, res) => {
  const now = today();
  const invoices = await Invoice.find({ merchant: req.merchant._id }).populate('customer', 'name phone').lean();
  const month = now.toISOString().slice(0, 7);
  // Ageing: how long money has been overdue
  const ageing = [
    { label: 'Not due yet', to: 0 }, { label: '1–30 days late', to: 30 },
    { label: '31–60 days late', to: 60 }, { label: '61–90 days late', to: 90 }, { label: 'Over 90 days late', to: Infinity },
  ].map((b) => ({ ...b, amount: 0, count: 0 }));
  const owed = new Map();
  let collected = 0;
  let dueSoon = 0;
  let noPhone = 0;
  for (const i of invoices) {
    for (const p of i.payments) if (p.date.toISOString().startsWith(month)) collected += p.amount;
    const balance = i.amount - i.paid;
    if (balance <= 0) continue;
    const late = Math.round((now - i.dueDate) / DAY);
    const bucket = ageing.find((b) => late <= b.to);
    bucket.amount += balance;
    bucket.count++;
    if (late <= 0 && late >= -7) dueSoon += balance;
    if (late > 0) {
      if (!i.customer.phone) noPhone++;
      const c = owed.get(String(i.customer._id)) || { id: i.customer._id, name: i.customer.name, overdue: 0, invoices: 0, oldest: 0 };
      c.overdue += balance;
      c.invoices++;
      c.oldest = Math.max(c.oldest, late);
      owed.set(String(c.id), c);
    }
  }
  const outstanding = ageing.reduce((a, b) => a + b.amount, 0);
  res.json({
    invoices: invoices.length, outstanding, overdue: outstanding - ageing[0].amount, collected, dueSoon, noPhone,
    ageing: ageing.map(({ label, amount, count }) => ({ label, amount, count })),
    customers: [...owed.values()].sort((a, b) => b.overdue - a.overdue).slice(0, 6),
  });
});
export default router;
