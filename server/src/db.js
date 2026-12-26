import { mkdirSync } from 'node:fs';
import mongoose from 'mongoose';
import { config, ROOT } from './config.js';

export async function connect() {
  if (config.mongoUri) {
    await mongoose.connect(config.mongoUri);
    return;
  }
  if (config.production) throw new Error('Set MONGODB_URI in production.');
  // Nothing to install for development: run a private MongoDB in .data/
  const { MongoMemoryServer } = await import('mongodb-memory-server');
  const dbPath = `${ROOT}.data`;
  mkdirSync(dbPath, { recursive: true });
  console.log('No MONGODB_URI set. Starting a local MongoDB (the first start downloads it)...');
  const local = await MongoMemoryServer.create({ instance: { dbPath, storageEngine: 'wiredTiger', dbName: 'autocollect' } });
  const stop = async () => {
    await mongoose.disconnect();
    await local.stop({ doCleanup: false });
    process.exit(0);
  };
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  await mongoose.connect(local.getUri('autocollect'));
}
