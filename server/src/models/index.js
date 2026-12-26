import mongoose from 'mongoose';

const { Schema, model } = mongoose;
const id = Schema.Types.ObjectId;
const merchant = { type: id, ref: 'Merchant', required: true, index: true };

// All money is stored as whole paise, so there are no rounding errors.

export const Merchant = model('Merchant', new Schema({
  business: { type: String, required: true },
  email: { type: String, required: true, unique: true },
  passwordHash: { type: String, required: true },
  termsDays: { type: Number, default: 30 },
}, { timestamps: true }));

const customer = new Schema({
  merchant,
  name: { type: String, required: true },
  nameKey: { type: String, required: true }, // for matching "ACME Pvt. Ltd." with "Acme Pvt Ltd"
  phone: { type: String, default: '' },
  termsDays: { type: Number, default: null }, // null = the merchant's default
  optedOut: { type: Boolean, default: false },
}, { timestamps: true });
customer.index({ merchant: 1, nameKey: 1 }, { unique: true });
customer.index({ phone: 1 });
export const Customer = model('Customer', customer);

const invoice = new Schema({
  merchant,
  customer: { type: id, ref: 'Customer', required: true },
  number: { type: String, required: true },
  numberKey: { type: String, required: true },
  issueDate: { type: Date, required: true },
  dueDate: { type: Date, required: true },
  amount: { type: Number, required: true, min: 1 },
  paid: { type: Number, default: 0, min: 0 },
  payments: [{ amount: Number, date: Date, reference: String, key: String }],
  source: { type: String, default: 'manual' },
  lastReminderAt: { type: Date, default: null },
}, { timestamps: true });
invoice.index({ merchant: 1, numberKey: 1 }, { unique: true });
invoice.index({ merchant: 1, dueDate: 1 });
export const Invoice = model('Invoice', invoice);

const reminder = new Schema({
  merchant,
  customer: { type: id, ref: 'Customer', required: true },
  invoice: { type: id, ref: 'Invoice', required: true },
  phone: String,
  text: String,
  messageId: { type: String },
  status: { type: String, enum: ['pending', 'sent', 'delivered', 'read', 'failed'], default: 'pending' },
  error: { type: String, default: '' },
  simulated: { type: Boolean, default: false },
  history: [{ status: String, at: Date }],
}, { timestamps: true });
reminder.index({ messageId: 1 }, { unique: true, partialFilterExpression: { messageId: { $type: 'string' } } });
reminder.index({ merchant: 1, createdAt: -1 });
export const Reminder = model('Reminder', reminder);
