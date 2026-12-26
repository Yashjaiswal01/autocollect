import bcrypt from 'bcryptjs';
import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { requireMerchant, signIn, signOut } from '../auth.js';
import { config } from '../config.js';
import { Merchant } from '../models/index.js';
import { DEMO_EMAIL } from '../seed.js';
import { terms, words } from './checks.js';

const router = Router();
const demo = !config.production && !config.whatsapp.live;
const limit = rateLimit({ windowMs: 15 * 60_000, limit: config.authLimit, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many attempts. Try again in 15 minutes.' } });
const show = (m) => ({ business: m.business, email: m.email, termsDays: m.termsDays, whatsappLive: config.whatsapp.live });
const email = z.string().trim().toLowerCase().pipe(z.email('Enter a valid email address.'));

router.get('/options', (req, res) => res.json({ demo }));

router.post('/register', limit, async (req, res) => {
  const input = z.object({
    business: words('your business name'),
    email,
    password: z.string().min(8, 'Use at least 8 characters for the password.').refine((p) => Buffer.byteLength(p) <= 72, 'That password is too long.'),
  }).parse(req.body);
  const passwordHash = await bcrypt.hash(input.password, 11);
  try {
    const merchant = await Merchant.create({ business: input.business, email: input.email, passwordHash });
    signIn(res, merchant);
    res.status(201).json(show(merchant));
  } catch (e) {
    if (e.code !== 11000) throw e;
    res.status(409).json({ error: 'An account with this email already exists. Sign in instead.' });
  }
});

const NOBODY = bcrypt.hashSync('no such account', 11); // keeps the response time the same
router.post('/login', limit, async (req, res) => {
  const input = z.object({ email, password: z.string().max(200) }).parse(req.body);
  const merchant = await Merchant.findOne({ email: input.email });
  const ok = await bcrypt.compare(input.password, merchant?.passwordHash || NOBODY);
  if (!merchant || !ok) return res.status(401).json({ error: 'The email or password is not right.' });
  signIn(res, merchant);
  res.json(show(merchant));
});

router.post('/demo', limit, async (req, res) => {
  const merchant = demo && (await Merchant.findOne({ email: DEMO_EMAIL }));
  if (!merchant) return res.status(404).json({ error: 'The demo is not available.' });
  signIn(res, merchant);
  res.json(show(merchant));
});

router.post('/logout', (req, res) => {
  signOut(res);
  res.status(204).end();
});
router.get('/me', requireMerchant, (req, res) => res.json(show(req.merchant)));
router.patch('/me', requireMerchant, async (req, res) => {
  const input = z.object({ business: words('your business name'), termsDays: terms }).parse(req.body);
  Object.assign(req.merchant, input);
  await req.merchant.save();
  res.json(show(req.merchant));
});
export default router;
