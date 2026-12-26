// Each test file gets its own empty MongoDB, and WhatsApp credentials that lead to a fake Meta.
process.env.AUTH_LIMIT = '1000';
process.env.WHATSAPP_TOKEN = 'token';
process.env.WHATSAPP_PHONE_NUMBER_ID = '1000';
process.env.WHATSAPP_APP_SECRET = 'app-secret';
process.env.WHATSAPP_VERIFY_TOKEN = 'verify-me';
process.env.JWT_SECRET = 'a-test-secret-that-is-long-enough-1234';
const { MongoMemoryServer } = await import('mongodb-memory-server');
const { default: mongoose } = await import('mongoose');
const { default: request } = await import('supertest');
const mongo = await MongoMemoryServer.create();
await mongoose.connect(mongo.getUri('test'));
const models = await import('../src/models/index.js');
await Promise.all(Object.values(models).map((m) => m.init()));
export const { app } = await import('../src/app.js');
export const { Invoice, Customer, Reminder } = models;
export { request };
export async function stop() {
  await mongoose.disconnect();
  await mongo.stop();
}
let n = 0;
export async function newMerchant() {
  const agent = request.agent(app);
  await agent.post('/api/auth/register').send({ business: `Shop ${++n}`, email: `shop${n}@test.example`, password: 'long-password' }).expect(201);
  return agent;
}
export const iso = (days) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
export async function addInvoice(agent, fields = {}) {
  const body = { number: 'A-1', customer: 'Asha Stores', phone: '+1 202 555 0150', issueDate: iso(-40), dueDate: iso(-10), amount: 100000, ...fields };
  return (await agent.post('/api/invoices').send(body).expect(201)).body.id;
}
