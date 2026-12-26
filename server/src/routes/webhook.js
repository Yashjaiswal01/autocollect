import { Router } from 'express';
import { config } from '../config.js';
import { handleWebhook, validSignature } from '../services/whatsapp.js';

const router = Router();
// Meta calls this once, when the webhook is set up
router.get('/', (req, res) => {
  const q = req.query;
  const { verifyToken } = config.whatsapp;
  if (verifyToken && q['hub.mode'] === 'subscribe' && q['hub.verify_token'] === verifyToken)
    return res.type('text/plain').send(String(q['hub.challenge']));
  res.sendStatus(403);
});
router.post('/', async (req, res) => {
  if (!validSignature(req.rawBody, req.get('x-hub-signature-256'))) return res.sendStatus(401);
  await handleWebhook(req.body);
  res.sendStatus(200);
});
export default router;
