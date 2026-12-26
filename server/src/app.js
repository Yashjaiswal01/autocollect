import { existsSync } from 'node:fs';
import cookieParser from 'cookie-parser';
import express from 'express';
import helmet from 'helmet';
import { ZodError } from 'zod';
import { requireMerchant } from './auth.js';
import { config, ROOT } from './config.js';
import { ExtractError } from './services/extract.js';
import accounts from './routes/accounts.js';
import customers from './routes/customers.js';
import imports from './routes/imports.js';
import invoices from './routes/invoices.js';
import overview from './routes/overview.js';
import reminders from './routes/reminders.js';
import webhook from './routes/webhook.js';

export const app = express();
if (config.production) app.set('trust proxy', 1);
app.use(helmet());
// The raw bytes are kept because Meta signs them, not the parsed JSON.
app.use('/api/webhooks/whatsapp', express.json({ limit: '3mb', verify: (req, res, buf) => (req.rawBody = buf) }), webhook);
app.use(express.json({ limit: '2mb' }), cookieParser());

app.use('/api/auth', accounts);
app.use('/api/overview', requireMerchant, overview);
app.use('/api/customers', requireMerchant, customers);
app.use('/api/invoices', requireMerchant, invoices);
app.use('/api/imports', requireMerchant, imports);
app.use('/api/reminders', requireMerchant, reminders);
app.use('/api', (req, res) => res.status(404).json({ error: 'Not found.' }));

const dist = `${ROOT}client/dist`;
if (existsSync(dist)) {
  app.use(express.static(dist));
  app.use((req, res, next) => (req.method === 'GET' ? res.sendFile('index.html', { root: dist }) : next()));
}

app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  if (err instanceof ZodError) return res.status(400).json({ error: err.issues[0].message });
  if (err instanceof ExtractError) return res.status(422).json({ error: err.message });
  if (err.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ error: 'The file is larger than 10 MB.' });
  if (err.name === 'CastError') return res.status(404).json({ error: 'Not found.' });
  if (err.status && err.status < 500) return res.status(err.status).json({ error: 'The request could not be read.' });
  console.error(err);
  res.status(500).json({ error: 'Something went wrong on our side. Please try again.' });
});
