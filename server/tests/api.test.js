import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { after, afterEach, test } from 'node:test';
import { addInvoice, app, Customer, Invoice, iso, newMerchant, Reminder, request, stop } from './setup.js';

const sample = (f) => new URL(`../../samples/${f}`, import.meta.url).pathname;
const read = async (agent, kind, file) => (await agent.post(`/api/imports/${kind}/read`).attach('file', readFileSync(sample(file)), file).expect(200)).body.rows;
const saveAll = (agent, rows) => agent.post('/api/imports/invoices/save').send({ rows: rows.map((invoice) => ({ invoice })) }).expect(200);

// A fake Meta that records what it was sent
const realFetch = globalThis.fetch;
let sent = [];
let messages = 0;
const meta = (answer = () => ({ ok: true, json: async () => ({ messages: [{ id: `wamid.${++messages}` }] }) })) => {
  sent = [];
  globalThis.fetch = async (url, options) => {
    sent.push({ url, options, body: JSON.parse(options.body) });
    return answer();
  };
};
afterEach(() => (globalThis.fetch = realFetch));
after(stop);

const webhook = (body, secret = 'app-secret') => {
  const text = JSON.stringify(body);
  return request(app).post('/api/webhooks/whatsapp').set('Content-Type', 'application/json')
    .set('X-Hub-Signature-256', `sha256=${createHmac('sha256', secret).update(text).digest('hex')}`).send(text);
};
const change = (value) => ({ object: 'whatsapp_business_account', entry: [{ id: '1', changes: [{ field: 'messages', value }] }] });
const status = (id, s, extra) => change({ statuses: [{ id, status: s, timestamp: '1790000000', ...extra }] });

test('accounts: sign up, sign in, and refuse wrong or missing credentials', async () => {
  const a = await newMerchant();
  const { email } = (await a.get('/api/auth/me').expect(200)).body;
  await request(app).post('/api/auth/login').send({ email, password: 'long-password' }).expect(200);
  await request(app).post('/api/auth/login').send({ email, password: 'wrong-password' }).expect(401);
  await request(app).post('/api/auth/login').send({ email: { $ne: null }, password: 'x' }).expect(400);
  await request(app).post('/api/auth/register').send({ business: 'B', email, password: 'long-password' }).expect(409);
  await request(app).post('/api/auth/demo').expect(404);
  for (const path of ['overview', 'invoices', 'customers', 'reminders']) await request(app).get(`/api/${path}`).expect(401);
  await request(app).get('/api/invoices').set('Cookie', 'autocollect=eyJhbGciOiJub25lIn0.eyJzdWIiOiIxIn0.').expect(401);
});

test('a merchant can never see or change another merchant\'s data', async () => {
  const [a, b] = [await newMerchant(), await newMerchant()];
  const id = await addInvoice(a);
  const customer = (await a.get('/api/customers')).body[0].id;
  assert.equal((await b.get('/api/invoices')).body.total, 0);
  assert.equal((await b.get('/api/customers')).body.length, 0);
  assert.equal((await b.get('/api/overview')).body.outstanding, 0);
  await b.get(`/api/invoices/${id}`).expect(404);
  await b.get(`/api/reminders/preview/${id}`).expect(404);
  await b.delete(`/api/invoices/${id}`).expect(404);
  await b.post(`/api/invoices/${id}/payments`).send({ amount: 100, date: iso(0) }).expect(409);
  await b.patch(`/api/customers/${customer}`).send({ phone: '', termsDays: 1, optedOut: true }).expect(404);
  await b.post('/api/imports/payments/save').send({ rows: [{ invoiceId: id, amount: 100, date: iso(0), reference: '', key: 'a'.repeat(24) }] });
  meta();
  assert.equal((await b.post('/api/reminders').send({ invoiceIds: [id] })).body.sent, 0);
  assert.equal(sent.length, 0);
  assert.equal((await Invoice.findById(id)).paid, 0);
  await addInvoice(b); // the same invoice number is fine for a different merchant
});

test('reads the Excel sample, and calculates due dates from credit days', async () => {
  const rows = await read(await newMerchant(), 'invoices', 'invoices.xlsx');
  assert.equal(rows.length, 4);
  assert.deepEqual(rows.map((r) => r.action), ['add', 'add', 'add', 'add']);
  assert.equal(rows[1].amount, 11890050);
  assert.equal(rows[1].phone, '12025550111');
  assert.equal(rows[1].issueDate.slice(0, 10), '2026-11-04');
  assert.equal(rows[1].dueDate.slice(0, 10), '2026-11-19');
});

test('reads the CSV sample and flags the impossible date', async () => {
  const rows = await read(await newMerchant(), 'invoices', 'invoices.csv');
  assert.deepEqual(rows.map((r) => r.action), ['add', 'add', 'fix', 'add']);
  assert.match(rows[2].problems[0], /31-02-2026/);
  assert.equal(rows[3].amount, 10260075);
  assert.equal(rows[3].dueDate.slice(0, 10), '2026-12-18'); // 30 days by default
});

test('reads a PDF table over several pages, and a single PDF invoice', async () => {
  const agent = await newMerchant();
  const rows = await read(agent, 'invoices', 'invoices-report.pdf');
  assert.equal(rows.length, 40);
  assert.ok(rows.every((r) => r.action === 'add'), JSON.stringify(rows.find((r) => r.action !== 'add')));
  assert.equal(rows[2].customer, 'Banyan Tree Events & Exhibitions');
  assert.equal(rows[39].number, 'SR-540');
  assert.equal(rows.reduce((s, r) => s + r.amount, 0), 157269500);
  const [one] = await read(agent, 'invoices', 'single-invoice.pdf');
  assert.deepEqual([one.number, one.customer, one.amount, one.dueDate.slice(0, 10), one.phone], ['TI-7781', 'Silver Oak Residency', 5333600, '2026-12-05', '12025550119']);
});

test('refuses files it cannot read, with a reason', async () => {
  const agent = await newMerchant();
  const send = (content, name) => agent.post('/api/imports/invoices/read').attach('file', Buffer.from(content), name);
  assert.match((await send('hello', 'a.txt').expect(422)).body.error, /PDF, Excel/);
  assert.match((await send('not a pdf', 'a.pdf').expect(422)).body.error, /could not be opened/);
  assert.match((await send('not excel', 'a.xlsx').expect(422)).body.error, /could not be opened/);
  assert.match((await send('a,b,c\n1,2,3', 'a.csv').expect(422)).body.error, /No invoices found/);
  assert.match((await send('Invoice No,Customer,Amount\n', 'a.csv').expect(422)).body.error, /no rows/);
});

test('importing twice adds nothing, and changed amounts are pointed out', async () => {
  const agent = await newMerchant();
  const rows = await read(agent, 'invoices', 'invoices.xlsx');
  assert.equal((await saveAll(agent, rows)).body.added, 4);
  assert.equal((await saveAll(agent, rows)).body.added, 0);
  assert.ok((await read(agent, 'invoices', 'invoices.xlsx')).every((r) => r.action === 'skip'));
  await Invoice.updateOne({ number: 'INV-2003', amount: 3240000 }, { amount: 5 });
  const conflict = (await read(agent, 'invoices', 'invoices.xlsx'))[2];
  assert.equal(conflict.action, 'conflict');
  await agent.post('/api/imports/invoices/save').send({ rows: [{ update: true, invoice: conflict }] }).expect(200);
  assert.equal((await read(agent, 'invoices', 'invoices.xlsx'))[2].action, 'skip');
});

test('reconciles a bank statement, and the same statement only once', async () => {
  const agent = await newMerchant();
  await saveAll(agent, await read(agent, 'invoices', 'invoices.xlsx'));
  const rows = await read(agent, 'payments', 'bank-statement.csv');
  assert.deepEqual(rows.map((r) => [r.action, r.how, r.invoiceNumber]), [
    ['apply', 'number', 'INV-2001'], ['apply', 'customer', 'INV-2003'], ['apply', 'number', 'INV-2002'],
    ['suggest', 'amount', 'INV-2004'], ['unmatched', undefined, undefined],
  ]);
  const save = { rows: rows.filter((r) => r.action === 'apply') };
  assert.equal((await agent.post('/api/imports/payments/save').send(save).expect(200)).body.added, 3);
  assert.equal((await agent.post('/api/imports/payments/save').send(save).expect(200)).body.added, 0);
  assert.equal((await Invoice.findById(rows[2].invoiceId)).paid, 5000000);
  assert.deepEqual((await read(agent, 'payments', 'bank-statement.csv')).slice(0, 3).map((r) => r.action), ['skip', 'skip', 'skip']);
});

test('short invoice numbers do not match inside other numbers', async () => {
  const agent = await newMerchant();
  await addInvoice(agent, { number: '12', amount: 7700 });
  const csv = 'Date,Narration,Credit\n01/12/2026,NEFT 991234,50\n01/12/2026,BILL 12,60\n';
  const { rows } = (await agent.post('/api/imports/payments/read').attach('file', Buffer.from(csv), 'b.csv')).body;
  assert.deepEqual(rows.map((r) => r.action), ['unmatched', 'apply']);
});

test('payments cannot exceed the balance, even at the same moment', async () => {
  const agent = await newMerchant();
  const id = await addInvoice(agent);
  const pay = () => agent.post(`/api/invoices/${id}/payments`).send({ amount: 60000, date: iso(0) });
  const codes = (await Promise.all([pay(), pay(), pay()])).map((r) => r.status).sort();
  assert.deepEqual(codes, [201, 409, 409]);
  assert.equal((await agent.get(`/api/invoices/${id}`)).body.balance, 40000);
});

test('overview and filters add up', async () => {
  const agent = await newMerchant();
  await addInvoice(agent, { number: '1', amount: 1000, dueDate: iso(-45), issueDate: iso(-60) });
  await addInvoice(agent, { number: '2', amount: 2000, dueDate: iso(5), issueDate: iso(-5) });
  const id = await addInvoice(agent, { number: '3', amount: 4000 });
  await agent.post(`/api/invoices/${id}/payments`).send({ amount: 4000, date: iso(0) }).expect(201);
  const o = (await agent.get('/api/overview')).body;
  assert.deepEqual([o.outstanding, o.overdue, o.dueSoon, o.collected], [3000, 1000, 2000, 4000]);
  assert.deepEqual(o.ageing.map((a) => a.amount), [2000, 0, 1000, 0, 0]);
  const total = async (q) => (await agent.get(`/api/invoices?${q}`)).body.total;
  assert.deepEqual([await total('status=overdue'), await total('status=unpaid'), await total('status=paid'), await total('q=asha'), await total('q=(')], [1, 2, 1, 3, 0]);
});

test('sends bulk reminders once, and skips those that should not get one', async () => {
  const agent = await newMerchant();
  const ids = [
    await addInvoice(agent), await addInvoice(agent, { number: 'A-2' }),
    await addInvoice(agent, { number: 'A-3', customer: 'No Phone Ltd', phone: '' }),
  ];
  const paid = await addInvoice(agent, { number: 'A-4', amount: 500 });
  await agent.post(`/api/invoices/${paid}/payments`).send({ amount: 500, date: iso(0) });
  meta();
  const send = (again) => agent.post('/api/reminders').send({ invoiceIds: [...ids, paid], again });
  const [one, two] = await Promise.all([send(), send()]);
  assert.equal(one.body.sent + two.body.sent, 2, 'a double click sends each reminder once');
  assert.equal(sent.length, 2);
  assert.match(sent[0].url, /^https:\/\/graph\.facebook\.com\/v\d+\.0\/1000\/messages$/);
  const { body } = sent[0];
  assert.equal(body.to, '12025550150');
  assert.deepEqual(body.template.components[0].parameters.slice(0, 3).map((p) => p.text), ['Asha Stores', body.template.components[0].parameters[1].text, '₹1,000']);
  assert.equal((await send(true)).body.sent, 2);
});

test('a failed reminder is recorded and can be tried again at once', async () => {
  const agent = await newMerchant();
  const id = await addInvoice(agent);
  meta(() => ({ ok: false, status: 400, json: async () => ({ error: { message: 'Template not found' } }) }));
  assert.equal((await agent.post('/api/reminders').send({ invoiceIds: [id] })).body.failed, 1);
  assert.equal((await agent.get('/api/reminders')).body.reminders[0].error, 'Template not found');
  meta();
  assert.equal((await agent.post('/api/reminders').send({ invoiceIds: [id] })).body.sent, 1);
});

test('webhooks: verified, signed, and never moving backwards', async () => {
  const get = (token) => request(app).get('/api/webhooks/whatsapp').query({ 'hub.mode': 'subscribe', 'hub.verify_token': token, 'hub.challenge': '42' });
  assert.equal((await get('verify-me').expect(200)).text, '42');
  await get('wrong').expect(403);

  const agent = await newMerchant();
  const id = await addInvoice(agent);
  meta(() => ({ ok: true, json: async () => ({ messages: [{ id: 'wamid.HOOK' }] }) }));
  await agent.post('/api/reminders').send({ invoiceIds: [id] });
  const now = async () => (await Reminder.findOne({ messageId: 'wamid.HOOK' })).status;
  await webhook(status('wamid.HOOK', 'read'), 'wrong-secret').expect(401);
  await request(app).post('/api/webhooks/whatsapp').send(status('wamid.HOOK', 'read')).expect(401);
  assert.equal(await now(), 'sent');
  await webhook(status('wamid.HOOK', 'read')).expect(200);
  await webhook(status('wamid.HOOK', 'delivered')).expect(200);
  await webhook(status('wamid.HOOK', 'failed', { errors: [{ title: 'x' }] })).expect(200);
  assert.equal(await now(), 'read');
});

test('replying STOP turns reminders off', async () => {
  const agent = await newMerchant();
  const id = await addInvoice(agent, { phone: '+1 202 555 0199' });
  await webhook(change({ messages: [{ from: '12025550199', type: 'text', text: { body: ' Stop ' } }] })).expect(200);
  assert.ok((await Customer.findOne({ phone: '12025550199' })).optedOut);
  meta();
  assert.equal((await agent.post('/api/reminders').send({ invoiceIds: [id], again: true })).body.results[0].reason, 'Customer turned off reminders');
  assert.equal(sent.length, 0);
});
