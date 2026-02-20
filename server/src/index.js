import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const envPath = path.resolve(__dirname, '../.env');
const envResult = dotenv.config({ path: envPath, override: true });
if (envResult.error) {
  console.error('[dotenv] Failed to load .env from', envPath, envResult.error.message);
}

import express from 'express';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import pino from 'pino';
import cron from 'node-cron';

import { PrismaClient } from './generated/prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { authRouter } from './routes/auth.js';
import { graphRouter } from './routes/graph.js';
import { webhookRouter } from './routes/webhook.js';
import { apiRouter } from './routes/api.js';
import { runSlaTick, runSubscriptionRenewalTick } from './worker/ticks.js';
import { renewSubscriptions } from './subscription/service.js';

const log = pino({ transport: { target: 'pino-pretty' } });
if (process.env.TENANT_ID?.startsWith('x')) {
  log.warn('TENANT_ID has invalid leading "x" - fix .env and restart');
}
const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL });
const prisma = new PrismaClient({ adapter });

const app = express();
app.set('trust proxy', 1); // for ngrok / reverse proxy
app.use(helmet());
app.use(cookieParser());

// IMPORTANT: webhook validation expects raw-ish response; but JSON parsing is fine if we handle validationToken via query
app.use(express.json({ limit: '2mb' }));

// Inject prisma/log for modules
app.locals.prisma = prisma;
app.locals.log = log;

app.get('/health', (_, res) => res.json({ ok: true }));
app.get('/api/env-check', (_, res) => {
  const tid = process.env.TENANT_ID || '(not set)';
  res.json({ TENANT_ID_prefix: tid.substring(0, 8), len: tid.length });
});

app.use('/auth', authRouter);
app.use('/graph', graphRouter);
app.use('/webhook', webhookRouter);
app.use('/api', apiRouter);

// Worker ticks on VPS
cron.schedule('*/2 * * * *', async () => {
  try { await runSlaTick(app); } catch (e) { log.error(e, 'SLA tick failed'); }
});

cron.schedule('*/10 * * * *', async () => {
  try { await runSubscriptionRenewalTick(app); } catch (e) { log.error(e, 'Renewal tick failed'); }
});

const port = Number(process.env.PORT || 8080);
app.listen(port, async () => {
  log.info(`Server listening on :${port}`);
  try {
    await renewSubscriptions(app);
    log.info('Startup: subscription renewal check complete');
  } catch (e) {
    log.warn(e, 'Startup: subscription renewal skipped (no token or other error)');
  }
});
