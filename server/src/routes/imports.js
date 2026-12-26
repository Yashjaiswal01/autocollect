// Importing is always two steps: read the file and show what was found, then save what the merchant approved.
import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { Invoice } from '../models/index.js';
import { extract } from '../services/extract.js';
import { applyPayment, createInvoice, reviewInvoices, reviewPayments } from '../services/ledger.js';
import { date, id, invoiceFields, paise } from './checks.js';
import { numberKey } from '../services/values.js';

const router = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024, files: 1 } }).single('file');

router.post('/:kind/read', upload, async (req, res) => {
  const kind = z.enum(['invoices', 'payments']).parse(req.params.kind);
  if (!req.file) return res.status(400).json({ error: 'Choose a file first.' });
  const rows = await extract(req.file.buffer, req.file.originalname, kind);
  res.json({ rows: kind === 'invoices' ? await reviewInvoices(req.merchant, rows) : await reviewPayments(req.merchant._id, rows) });
});

router.post('/invoices/save', async (req, res) => {
  const { rows } = z.object({
    rows: z.array(z.object({ update: z.boolean().default(false), invoice: invoiceFields })).min(1, 'Nothing was selected.').max(2000),
  }).parse(req.body);
  const result = { added: 0, updated: 0, skipped: [] };
  for (const { update, invoice } of rows) {
    if (update) {
      // Never lower an invoice below what has been paid
      const done = await Invoice.updateOne(
        { merchant: req.merchant._id, numberKey: numberKey(invoice.number), paid: { $lte: invoice.amount } },
        { amount: invoice.amount, issueDate: invoice.issueDate, ...(invoice.dueDate && { dueDate: invoice.dueDate }) }
      );
      if (done.matchedCount) result.updated++;
      else result.skipped.push(`${invoice.number}: more has already been paid than the new amount`);
      continue;
    }
    try {
      await createInvoice(req.merchant, invoice, 'import');
      result.added++;
    } catch (e) {
      if (e.code !== 11000) throw e;
      result.skipped.push(`${invoice.number}: already saved`);
    }
  }
  res.json(result);
});

router.post('/payments/save', async (req, res) => {
  const { rows } = z.object({
    rows: z.array(z.object({ invoiceId: id, amount: paise, date, reference: z.string().max(500), key: z.string().regex(/^[a-f0-9]{24}(-\d+)?$/) }))
      .min(1, 'Nothing was selected.').max(2000),
  }).parse(req.body);
  const result = { added: 0, skipped: [] };
  for (const { invoiceId, ...payment } of rows) {
    if (await applyPayment(req.merchant._id, invoiceId, payment)) result.added++;
    else result.skipped.push(`${payment.reference || 'Payment'}: already recorded, or more than the balance`);
  }
  res.json(result);
});
export default router;
