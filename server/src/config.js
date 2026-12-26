import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const ROOT = fileURLToPath(new URL('../../', import.meta.url));
if (existsSync(`${ROOT}.env`)) process.loadEnvFile(`${ROOT}.env`);
const env = process.env;

const whatsapp = {
  token: env.WHATSAPP_TOKEN || '',
  phoneNumberId: env.WHATSAPP_PHONE_NUMBER_ID || '',
  appSecret: env.WHATSAPP_APP_SECRET || '',
  verifyToken: env.WHATSAPP_VERIFY_TOKEN || '',
  apiVersion: env.WHATSAPP_API_VERSION || 'v26.0',
  template: env.WHATSAPP_TEMPLATE || 'payment_reminder',
  language: env.WHATSAPP_TEMPLATE_LANGUAGE || 'en',
};
const given = [whatsapp.token, whatsapp.phoneNumberId, whatsapp.appSecret, whatsapp.verifyToken].filter(Boolean).length;
if (given > 0 && given < 4)
  throw new Error('Set all four of WHATSAPP_TOKEN, WHATSAPP_PHONE_NUMBER_ID, WHATSAPP_APP_SECRET and WHATSAPP_VERIFY_TOKEN, or none for demo mode.');

const production = env.NODE_ENV === 'production';
if (production && (!env.JWT_SECRET || env.JWT_SECRET.length < 32))
  throw new Error('Set JWT_SECRET to at least 32 random characters in production.');

export const config = {
  production,
  port: Number(env.PORT || 4000),
  mongoUri: env.MONGODB_URI || '',
  // Without a secret, sessions simply end when the development server restarts.
  jwtSecret: env.JWT_SECRET || randomBytes(32).toString('hex'),
  authLimit: Number(env.AUTH_LIMIT || 20), // sign-in attempts per 15 minutes
  timeZone: env.TIME_ZONE || 'Asia/Kolkata',
  whatsapp: { ...whatsapp, live: given === 4 },
};
