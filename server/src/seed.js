// A made-up business so the app has something to show. Numbers in the 555-01xx range are reserved for fiction.
import { randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { Customer, Invoice, Merchant } from './models/index.js';
import { nameKey, numberKey, DAY, today } from './services/values.js';

export const DEMO_EMAIL = 'demo@autocollect.example';

const CUSTOMERS = [
  ['Meenakshi Textiles', '12025550101', 30], ['Coastal Spice Traders', '12025550102', 15], ['Bright Path School', '12025550103', 45],
  ['Annapurna Caterers', '12025550104', null], ['Velocity Bike Works', '', null], ['Lotus Dental Clinic', '12025550106', 30],
  ['Himadri Tea House', '12025550107', null], ['Kaveri Print Studio', '12025550108', 15],
];
// customer, days since issue, rupees, share already paid
const INVOICES = [
  [0, 128, 84500, 0], [0, 52, 126000, 0.5], [0, 12, 98250, 0], [1, 74, 45600, 0], [1, 33, 38200, 1], [1, 9, 51750, 0],
  [2, 98, 215000, 0], [2, 20, 164000, 0], [3, 47, 27800, 0], [3, 36, 19400, 1], [3, 5, 32150, 0], [4, 65, 58900, 0],
  [4, 14, 41300, 0], [5, 41, 73000, 0], [5, 28, 68500, 0], [6, 88, 22400, 1], [6, 31, 36750, 0], [7, 25, 47200, 0.4], [7, 3, 55100, 0],
];

export async function seedDemo() {
  if (await Merchant.exists({ email: DEMO_EMAIL })) return;
  const merchant = await Merchant.create({
    business: 'Sunrise Office Supplies', email: DEMO_EMAIL,
    passwordHash: await bcrypt.hash(randomBytes(24).toString('hex'), 10), // only the demo button can sign in
  });
  const customers = await Customer.insertMany(CUSTOMERS.map(([name, phone, termsDays]) => ({ merchant: merchant._id, name, nameKey: nameKey(name), phone, termsDays })));
  const now = today().getTime();
  await Invoice.insertMany(INVOICES.map(([c, age, rupees, share], n) => {
    const amount = rupees * 100;
    const paid = Math.round(amount * share);
    const issueDate = new Date(now - age * DAY);
    const number = `SOS-${1041 + n}`;
    return {
      merchant: merchant._id, customer: customers[c]._id, number, numberKey: numberKey(number), issueDate,
      dueDate: new Date(issueDate.getTime() + (customers[c].termsDays ?? 30) * DAY), amount, paid, source: 'demo',
      payments: paid ? [{ amount: paid, date: new Date(now - Math.min(age - 1, (n % 5) + 1) * DAY), reference: 'NEFT', key: `demo-${n}` }] : [],
    };
  }));
}
