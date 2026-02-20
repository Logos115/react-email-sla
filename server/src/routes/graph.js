import express from 'express';
import { getGraphAccessToken, graphGet, graphPost, graphDelete } from '../graph/client.js';
import { createSubscriptions } from '../subscription/service.js';

export const graphRouter = express.Router();

/** Verify token works: GET /graph/me */
graphRouter.get('/me', async (req, res) => {
  try {
    const { accessToken, upn } = await getGraphAccessToken(req.app);
    const me = await graphGet(accessToken, 'https://graph.microsoft.com/v1.0/me');
    const inbox = await graphGet(accessToken, 'https://graph.microsoft.com/v1.0/me/mailFolders/inbox');
    res.json({ user: me.data, inboxId: inbox.data.id, upn });
  } catch (err) {
    const msg = err.response?.data?.error?.message || err.message;
    res.status(err.response?.status || 500).json({ error: msg, details: err.response?.data });
  }
});

/**
 * Creates subscriptions watching Inbox and SentItems messages.
 * - Inbox: inbound (client sends) → NEW or REPLIED (if client replied after our outbound)
 * - SentItems: outbound (we send) → REPLIED
 * - If USE_SUBSCRIBER_MAILBOX=true: uses the signed-in user's own mailbox (no shared mailbox access needed).
 * - Otherwise: uses SHARED_MAILBOX (signed-in user must have access to that mailbox).
 */
graphRouter.post('/subscription/create', async (req, res) => {
  try {
    const result = await createSubscriptions(req.app);
    res.json(result);
  } catch (err) {
    const msg = err.response?.data?.error?.message || err.response?.data?.error_description || err.message;
    const code = err.response?.data?.error?.code;
    res.status(err.response?.status || 500).json({
      error: msg,
      code,
      details: err.response?.data
    });
  }
});

graphRouter.get('/subscription/list', async (req, res) => {
  try {
    const { accessToken } = await getGraphAccessToken(req.app);

    const result = await graphGet(
      accessToken,
      'https://graph.microsoft.com/v1.0/subscriptions'
    );

    res.json(result.data);
  } catch (err) {
    console.error(err.response?.data || err.message);
    res.status(500).json({ error: 'Failed to list subscriptions' });
  }
});

graphRouter.delete('/subscription/:id', async (req, res) => {
  try {
    const { accessToken } = await getGraphAccessToken(req.app);
    const id = req.params.id;

    await graphDelete(accessToken, `https://graph.microsoft.com/v1.0/subscriptions/${id}`);

    const prisma = req.app.locals.prisma;
    await prisma.subscription.deleteMany({ where: { id } });

    res.json({ deleted: id });
  } catch (err) {
    const msg = err.response?.data?.error?.message || err.message;
    res.status(err.response?.status || 500).json({ error: msg, details: err.response?.data });
  }
});
