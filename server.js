import dotenv from 'dotenv';
dotenv.config();

import app from './app.js';
import { connectDB } from './config/db.js';
import { redisConnect } from './config/redis.js';

const PORT = process.env.PORT || 5000;

async function start() {
  await connectDB();
  try { await redisConnect(); } catch (e) { console.warn('Redis not connected:', e.message); }
  app.listen(PORT, () => console.log(`Server started on port ${PORT}`));
}

start().catch(err => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
