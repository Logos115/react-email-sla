import express from 'express';
import { broadcast, sseHandler } from '../sse.js';

export const apiRouter = express.Router();

apiRouter.get('/events', sseHandler);

apiRouter.get('/stats', async (req, res) => {
  const prisma = req.app.locals.prisma;
  const [newCount, awaiting, overdue, replied] = await Promise.all([
    prisma.thread.count({ where: { status: 'NEW' } }),
    prisma.thread.count({ where: { status: 'AWAITING_REPLY' } }),
    prisma.thread.count({ where: { status: 'OVERDUE' } }),
    prisma.thread.count({ where: { status: 'REPLIED' } })
  ]);

  res.json({ NEW: newCount, AWAITING_REPLY: awaiting, OVERDUE: overdue, REPLIED: replied });
});

apiRouter.get('/threads', async (req, res) => {
  const prisma = req.app.locals.prisma;
  const status = req.query.status;
  const where = status ? { status: String(status) } : {};
  const threads = await prisma.thread.findMany({
    where,
    orderBy: { updatedAt: 'desc' },
    take: 200
  });
  res.json(threads);
});

apiRouter.get('/threads/:conversationId/messages', async (req, res) => {
  const prisma = req.app.locals.prisma;
  const { conversationId } = req.params;
  const messages = await prisma.message.findMany({
    where: { conversationId },
    orderBy: { createdAt: 'asc' }
  });
  res.json(messages);
});
