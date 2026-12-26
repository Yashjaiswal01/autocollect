/*
 * WhatsApp reminders through the Meta Cloud API.
 *
 * Without credentials the app runs in demo mode: nothing is sent, and delivery
 * updates are simulated through the same code that handles real webhooks.
 */
import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { config } from '../config.js';
import { Customer, Invoice, Reminder } from '../models/index.js';
import { DAY, formatDate, formatMoney, today } from './values.js';

const PER_CUSTOMER_WAIT = DAY; // at most one reminder per invoice per day
const wa = config.whatsapp;

// These are the {{1}} to {{5}} of the template registered with Meta.
export function reminderParts(invoice, customer, merchant) {
  const late = Math.round((today() - invoice.dueDate) / DAY);
  const when = late > 0 ? `was due on ${formatDate(invoice.dueDate)}` : `is due on ${formatDate(invoice.dueDate)}`;
  return [customer.name, invoice.number, formatMoney(invoice.amount - invoice.paid), when, merchant.business];
}
export const TEMPLATE = 'Hello {{1}}, this is a reminder that invoice {{2}} for {{3}} {{4}}. If you have already paid, please ignore this message. Thank you, {{5}}. Reply STOP to turn off reminders.';
export const reminderText = (parts) => parts.reduce((t, p, i) => t.replace(`{{${i + 1}}}`, () => p), TEMPLATE);

async function sendTemplate(phone, parts) {
  if (!wa.live) return `demo.${randomUUID()}`;
  const res = await fetch(`https://graph.facebook.com/${wa.apiVersion}/${wa.phoneNumberId}/messages`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${wa.token}`, 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(15_000),
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      to: phone,
      type: 'template',
      template: {
        name: wa.template,
        language: { code: wa.language },
        components: [{ type: 'body', parameters: parts.map((text) => ({ type: 'text', text })) }],
      },
    }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error?.message || `WhatsApp answered with status ${res.status}`);
  return body.messages[0].id;
}

function simulateDelivery(messageId) {
  const later = (status, ms) => setTimeout(() => updateStatus(messageId, status).catch(() => {}), ms).unref();
  later('delivered', 1200);
  if (Math.random() < 0.6) later('read', 3500);
}

async function remindOne(merchant, invoice, again) {
  const { customer } = invoice;
  const skip = (reason) => ({ invoice: invoice.number, result: 'skipped', reason });
  if (invoice.paid >= invoice.amount) return skip('Already paid');
  if (!customer.phone) return skip('No WhatsApp number');
  if (customer.optedOut) return skip('Customer turned off reminders');

  // Claim the invoice first, so a double click cannot send two messages.
  const now = new Date();
  const claim = { _id: invoice._id, merchant: merchant._id };
  if (!again) claim.$or = [{ lastReminderAt: null }, { lastReminderAt: { $lt: new Date(now - PER_CUSTOMER_WAIT) } }];
  const before = await Invoice.findOneAndUpdate(claim, { lastReminderAt: now });
  if (!before) return skip('Reminded in the last 24 hours');

  const parts = reminderParts(invoice, customer, merchant);
  const reminder = await Reminder.create({
    merchant: merchant._id, customer: customer._id, invoice: invoice._id,
    phone: customer.phone, text: reminderText(parts), simulated: !wa.live,
  });
  try {
    const messageId = await sendTemplate(customer.phone, parts);
    await Reminder.updateOne({ _id: reminder._id }, { messageId, status: 'sent', $push: { history: { status: 'sent', at: new Date() } } });
    if (!wa.live) simulateDelivery(messageId);
    return { invoice: invoice.number, result: 'sent' };
  } catch (e) {
    await Reminder.updateOne({ _id: reminder._id }, { status: 'failed', error: e.message, $push: { history: { status: 'failed', at: new Date() } } });
    await Invoice.updateOne({ _id: invoice._id }, { lastReminderAt: before.lastReminderAt });
    return { invoice: invoice.number, result: 'failed', reason: e.message };
  }
}

export async function sendReminders(merchant, invoiceIds, again = false) {
  const invoices = await Invoice.find({ merchant: merchant._id, _id: { $in: invoiceIds } })
    .populate('customer').lean();
  const results = [];
  const queue = [...invoices];
  const worker = async () => {
    for (let i; (i = queue.shift()); ) results.push(await remindOne(merchant, i, again));
  };
  await Promise.all(Array.from({ length: 5 }, worker));
  return results;
}

// ---- Webhook ----

export function validSignature(rawBody, header, secret = wa.appSecret) {
  if (!secret || !rawBody || !header) return false;
  const expected = Buffer.from(`sha256=${createHmac('sha256', secret).update(rawBody).digest('hex')}`);
  const given = Buffer.from(header);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

// Updates can arrive late or out of order, so a status never moves backwards.
const BEFORE = { sent: ['pending'], delivered: ['pending', 'sent'], read: ['pending', 'sent', 'delivered'], failed: ['pending', 'sent'] };
export async function updateStatus(messageId, status, { at = new Date(), error = '' } = {}) {
  if (!BEFORE[status] || typeof messageId !== 'string') return;
  const set = { status };
  if (error) set.error = error;
  await Reminder.updateOne(
    { messageId, status: { $in: BEFORE[status] } },
    { $set: set, $push: { history: { status, at } } },
  );
}

export async function handleWebhook(body) {
  for (const entry of body.entry || [])
    for (const { field, value } of entry.changes || []) {
      if (field !== 'messages' || !value) continue;
      for (const s of value.statuses || []) {
        const problem = s.errors?.[0];
        await updateStatus(s.id, s.status, {
          at: new Date(Number(s.timestamp) * 1000),
          error: problem ? problem.error_data?.details || problem.title || 'Not delivered' : '',
        });
      }
      for (const m of value.messages || [])
        if (typeof m.from === 'string' && /^\s*stop\s*$/i.test(m.text?.body || ''))
          await Customer.updateMany({ phone: m.from }, { optedOut: true });
    }
}
