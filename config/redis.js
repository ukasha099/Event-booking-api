import { createClient } from 'redis';

const REDIS_URL = process.env.REDIS_URL || 'redis://localhost:6379';
const client = createClient({ url: REDIS_URL });

client.on('error', (err) => {
  console.error('Redis error', err);
});

let started = false;
export async function redisConnect() {
  if (started) return client;
  await client.connect();
  started = true;
  console.log('Redis connected');
  return client;
}

export default client;
