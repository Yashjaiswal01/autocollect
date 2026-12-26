import { Router } from 'express';
import { z } from 'zod';
import { Invoice, Reminder } from '../models/index.js';
import { reminderParts, reminderText, sendReminders } from '../services/whatsapp.js';
import { id } from './checks.js';

const router = Router();
router.get('/', async (req, res) => {
  const mine = { merchant: req.merchant._id };
  const [list, counts] = await Promise.all([
    Reminder.find(mine).sort('-createdAt').limit(100).populate('customer', 'name').populate('invoice', 'number').lean(),
    Reminder.aggregate([{ $match: mine }, { $group: { _id: '$status', n: { $sum: 1 } } }]),
  ]);
  res.json({
    counts: Object.fromEntries(counts.map((c) => [c._id, c.n])),
    reminders: list.map((r) => ({
      id: r._id, customer: r.customer?.name || '', invoice: r.invoice?.number || '', phone: r.phone, text: r.text,
      status: r.status, error: r.error, simulated: r.simulated, at: r.createdAt,
    })),
  });
});

router.get('/preview/:id', async (req, res) => {
  const invoice = await Invoice.findOne({ _id: id.parse(req.params.id), merchant: req.merchant._id }).populate('customer').lean();
  if (!invoice) return res.status(404).json({ error: 'That invoice was not found.' });
  res.json({ text: reminderText(reminderParts(invoice, invoice.customer, req.merchant)) });
});

// One invoice or many: the same route handles both.
router.post('/', async (req, res) => {
  const { invoiceIds, again } = z.object({
    invoiceIds: z.array(id).min(1, 'Select at least one invoice.').max(200, 'Send at most 200 reminders at a time.'),
    again: z.boolean().default(false),
  }).parse(req.body);
  const results = await sendReminders(req.merchant, [...new Set(invoiceIds)], again);
  const count = (r) => results.filter((x) => x.result === r).length;
  res.json({ sent: count('sent'), skipped: count('skipped'), failed: count('failed'), results });
});
export default router;
