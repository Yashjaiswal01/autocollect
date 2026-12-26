import { app } from './app.js';
import { config } from './config.js';
import { connect } from './db.js';
import { seedDemo } from './seed.js';

await connect();
if (!config.production && !config.whatsapp.live) await seedDemo();
app.listen(config.port, () => {
  console.log(`API ready on http://localhost:${config.port}`);
  console.log(config.whatsapp.live ? 'WhatsApp: live' : 'WhatsApp: demo mode, no real messages are sent');
});
