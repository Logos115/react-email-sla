import express from 'express';
import { getGraphAccessToken, graphGet } from '../graph/client.js';
import { broadcast } from '../sse.js';

export const webhookRouter = express.Router();

// Graph validation handshake: must echo validationToken as plain text (Microsoft sends GET)
webhookRouter.get('/notifications', (req, res) => {
  const validationToken = req.query.validationToken;
  if (validationToken) {
    res.set('Content-Type', 'text/plain');
    return res.status(200).send(String(validationToken));
  }
  res.status(404).send('Not found');
});

webhookRouter.post('/notifications', async (req, res) => {
  const validationToken = req.query.validationToken;
  if (validationToken) {
    res.set('Content-Type', 'text/plain');
    return res.status(200).send(String(validationToken));
  }

  // Acknowledge within 3s (Microsoft requirement); process in next tick so response is sent first
  res.status(202).json({ ok: true });

  const body = req.body;
  const notifications = body?.value || [];
  if (!Array.isArray(notifications) || notifications.length === 0) return;

  process.nextTick(() => processNotifications(req.app, notifications));
});

async function processNotifications(app, notifications) {
  for (const n of notifications) {
    try {
      if (n.clientState !== process.env.WEBHOOK_CLIENT_STATE) continue;

      const resource = n.resource; // e.g. users/{id}/mailFolders/inbox/messages/{id} or .../sentitems/messages/{id}
      const isOutbound = /mailFolders\/sentitems\//i.test(resource);
      const { accessToken } = await getGraphAccessToken(app);

      // Fetch message
      const msgRes = await graphGet(
        accessToken,
        `https://graph.microsoft.com/v1.0/${resource}?$select=id,conversationId,subject,from,sentDateTime,receivedDateTime,isRead`
      );

      const msg = msgRes.data;
      const conversationId = msg.conversationId;
      if (!conversationId) continue;

      const prisma = app.locals.prisma;
      const now = new Date();
      const msgTime = isOutbound
        ? (msg.sentDateTime ? new Date(msg.sentDateTime) : now)
        : (msg.receivedDateTime ? new Date(msg.receivedDateTime) : now);

      if (isOutbound) {
        // SentItems: we sent a reply → mark REPLIED
        await prisma.thread.upsert({
          where: { conversationId },
          update: {
            subject: msg.subject ?? undefined,
            lastMessageId: msg.id,
            lastOutboundAt: msgTime,
            status: 'REPLIED'
          },
          create: {
            conversationId,
            subject: msg.subject ?? null,
            lastMessageId: msg.id,
            lastOutboundAt: msgTime,
            status: 'REPLIED',
            assignedToEmail: process.env.DEFAULT_RESPONDER_EMAIL || null
          }
        });
        await prisma.message.upsert({
          where: { messageId: msg.id },
          update: { sentAt: msgTime },
          create: {
            messageId: msg.id,
            conversationId,
            direction: 'OUTBOUND',
            sentAt: msgTime
          }
        });
      } else {
        // Inbox: inbound from client
        // If we already sent (lastOutboundAt) and this message is after our send → client replied → REPLIED
        // Otherwise: new/initial message from client → NEW (resets AWAITING_REPLY/OVERDUE if client sent again)
        const existing = await prisma.thread.findUnique({ where: { conversationId } });
        const isClientReplyAfterOurs = existing?.lastOutboundAt && msgTime >= existing.lastOutboundAt;
        const newStatus = isClientReplyAfterOurs ? 'REPLIED' : 'NEW';

        await prisma.thread.upsert({
          where: { conversationId },
          update: {
            subject: msg.subject ?? undefined,
            lastMessageId: msg.id,
            lastInboundAt: msgTime,
            status: newStatus
          },
          create: {
            conversationId,
            subject: msg.subject ?? null,
            lastMessageId: msg.id,
            lastInboundAt: msgTime,
            status: 'NEW',
            assignedToEmail: process.env.DEFAULT_RESPONDER_EMAIL || null
          }
        });
        await prisma.message.upsert({
          where: { messageId: msg.id },
          update: { receivedAt: msgTime },
          create: {
            messageId: msg.id,
            conversationId,
            direction: 'INBOUND',
            receivedAt: msgTime
          }
        });
      }
    } catch (e) {
      app.locals.log.error(e, 'Webhook processing error');
    }
  }
  broadcast('refresh', {});
}
