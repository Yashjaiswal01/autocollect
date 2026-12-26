import jwt from 'jsonwebtoken';
import { config } from './config.js';
import { Merchant } from './models/index.js';

const COOKIE = 'autocollect';
const WEEK = 7 * 24 * 3600;
const options = { httpOnly: true, sameSite: 'lax', secure: config.production, path: '/' };

export function signIn(res, merchant) {
  const token = jwt.sign({ sub: String(merchant._id) }, config.jwtSecret, { algorithm: 'HS256', expiresIn: WEEK });
  res.cookie(COOKIE, token, { ...options, maxAge: WEEK * 1000 });
}
export const signOut = (res) => res.clearCookie(COOKIE, options);

// Every private route goes through here, and every query below uses req.merchant._id.
export async function requireMerchant(req, res, next) {
  let id;
  try {
    id = jwt.verify(req.cookies[COOKIE] || '', config.jwtSecret, { algorithms: ['HS256'] }).sub;
  } catch {
    return res.status(401).json({ error: 'Please sign in.' });
  }
  req.merchant = await Merchant.findById(id);
  if (!req.merchant) return res.status(401).json({ error: 'Please sign in.' });
  next();
}
