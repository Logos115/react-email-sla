/**
 * Subscription service: create, renew, and auto-recreate Microsoft Graph webhook subscriptions.
 * Production-ready: uses max expiration (4230 min ≈ 3 days), renews before expiry, recreates when missing.
 */
import { getGraphAccessToken, graphPost, graphPatch } from '../graph/client.js';

/** Max expiration for mail subscriptions (Graph API limit) */
const MAX_EXPIRY_MINUTES = 4230;

/** Renew when expiring within this many minutes */
const RENEW_BEFORE_MINUTES = 120;

export function getMaxExpiryMs() {
  return MAX_EXPIRY_MINUTES * 60 * 1000;
}

export function getRenewBeforeMs() {
  return RENEW_BEFORE_MINUTES * 60 * 1000;
}

/**
 * Create Inbox + SentItems subscriptions. Idempotent: upserts into DB.
 * @param {object} app - Express app (for prisma, log)
 * @returns {Promise<{ subscriptions: object[] }>}
 */
export async function createSubscriptions(app) {
  const prisma = app.locals.prisma;
  const log = app.locals.log;

  const { accessToken } = await getGraphAccessToken(app);
  const notificationUrl = `${process.env.BASE_URL}/webhook/notifications`;
  const expiration = new Date(Date.now() + getMaxExpiryMs()).toISOString();

  const useSubscriber = process.env.USE_SUBSCRIBER_MAILBOX === 'true';
  const baseResource = useSubscriber
    ? 'me/mailFolders'
    : `users/${process.env.SHARED_MAILBOX}/mailFolders`;
  if (!useSubscriber && !process.env.SHARED_MAILBOX) {
    throw new Error('SHARED_MAILBOX not configured');
  }

  const created = [];
  for (const folder of ['inbox', 'sentitems']) {
    const resource = `${baseResource}/${folder}/messages`;
    const subRes = await graphPost(accessToken, 'https://graph.microsoft.com/v1.0/subscriptions', {
      changeType: 'created,updated',
      notificationUrl,
      resource,
      expirationDateTime: expiration,
      clientState: process.env.WEBHOOK_CLIENT_STATE,
      latestSupportedTlsVersion: 'v1_2'
    });

    const sub = subRes.data;
    await prisma.subscription.upsert({
      where: { id: sub.id },
      update: { resource: sub.resource, expirationDateTime: new Date(sub.expirationDateTime) },
      create: { id: sub.id, resource: sub.resource, expirationDateTime: new Date(sub.expirationDateTime) }
    });
    created.push(sub);
    log.info({ subscriptionId: sub.id, resource: sub.resource }, 'Subscription created');
  }
  return { subscriptions: created };
}

/**
 * Renew subscriptions expiring soon. Recreates if missing (404 or empty).
 */
export async function renewSubscriptions(app) {
  const prisma = app.locals.prisma;
  const log = app.locals.log;

  const renewBeforeMs = getRenewBeforeMs();
  const newExpiryMs = getMaxExpiryMs();

  let accessToken;
  try {
    ({ accessToken } = await getGraphAccessToken(app));
  } catch (e) {
    log.warn(e, 'Subscription renewal: no token, skipping');
    return;
  }

  const due = await prisma.subscription.findMany({
    where: { expirationDateTime: { lt: new Date(Date.now() + renewBeforeMs) } }
  });

  // If no subscriptions at all, recreate
  const all = await prisma.subscription.findMany();
  if (all.length === 0) {
    log.warn('No subscriptions in DB, recreating');
    try {
      await createSubscriptions(app);
    } catch (e) {
      log.error(e, 'Failed to recreate subscriptions');
    }
    return;
  }

  if (due.length === 0) return;

  for (const sub of due) {
    try {
      const newExpiry = new Date(Date.now() + newExpiryMs).toISOString();
      await graphPatch(accessToken, `https://graph.microsoft.com/v1.0/subscriptions/${sub.id}`, {
        expirationDateTime: newExpiry
      });
      await prisma.subscription.update({
        where: { id: sub.id },
        data: { expirationDateTime: new Date(newExpiry), updatedAt: new Date() }
      });
      log.info({ subscriptionId: sub.id }, 'Subscription renewed');
    } catch (e) {
      if (e.response?.status === 404) {
        await prisma.subscription.delete({ where: { id: sub.id } }).catch(() => {});
        log.warn({ subscriptionId: sub.id }, 'Subscription expired at Graph, removed from DB');
        // Recreate all subscriptions on next tick (or we could recreate here)
      } else {
        log.error(e, 'Subscription renewal failed');
      }
    }
  }

  // If we deleted any (404), check if we need to recreate (expect 2: inbox + sentitems)
  const remaining = await prisma.subscription.count();
  if (remaining < 2) {
    log.warn({ remaining }, 'Subscriptions missing, recreating');
    await prisma.subscription.deleteMany({});
    try {
      await createSubscriptions(app);
    } catch (e) {
      log.error(e, 'Failed to recreate subscriptions');
    }
  }
}
