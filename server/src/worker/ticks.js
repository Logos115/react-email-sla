import { getGraphAccessToken, graphPost } from '../graph/client.js';
import { broadcast } from '../sse.js';
import { renewSubscriptions } from '../subscription/service.js';

function hoursAgo(date) {
  return (Date.now() - date.getTime()) / (1000 * 60 * 60);
}

async function sendMailFromShared(accessToken, to, subject, contentHtml) {
  const shared = process.env.SHARED_MAILBOX;
  // Send as shared mailbox (requires Send As / Send on behalf configured)
  await graphPost(accessToken, `https://graph.microsoft.com/v1.0/users/${shared}/sendMail`, {
    message: {
      subject,
      body: { contentType: 'HTML', content: contentHtml },
      toRecipients: [{ emailAddress: { address: to } }]
    },
    saveToSentItems: true
  });
}

export async function runSlaTick(app) {
  const prisma = app.locals.prisma;
  const { accessToken } = await getGraphAccessToken(app);

  const reminderAfter = Number(process.env.REMINDER_AFTER_HOURS || 24);
  const escalateAfter = Number(process.env.ESCALATE_AFTER_HOURS || 36);

  const threads = await prisma.thread.findMany({
    where: { status: { in: ['NEW', 'AWAITING_REPLY'] } },
    take: 200,
    orderBy: { updatedAt: 'asc' }
  });

  for (const t of threads) {
    if (!t.lastInboundAt) continue;

    // If replied, we would set status elsewhere (SentItems subscription) — skip here.

    if (t.status === 'NEW') {
      if (hoursAgo(t.lastInboundAt) >= reminderAfter) {
        const to = t.assignedToEmail || process.env.DEFAULT_RESPONDER_EMAIL;
        if (!to) continue;

        await sendMailFromShared(
          accessToken,
          to,
          `Reminder: awaiting reply - ${t.subject || 'Email thread'}`,
          `<p>This thread has not been replied to within ${reminderAfter}h.</p>
           <p><b>Subject:</b> ${t.subject || '(no subject)'}</p>
           <p><b>ConversationId:</b> ${t.conversationId}</p>`
        );

        await prisma.thread.update({
          where: { id: t.id },
          data: { status: 'AWAITING_REPLY', reminderSentAt: new Date() }
        });
      }
    } else if (t.status === 'AWAITING_REPLY') {
      if (!t.reminderSentAt) continue;
      if (hoursAgo(t.lastInboundAt) >= escalateAfter && !t.escalationSentAt) {
        const manager = process.env.MANAGER_EMAIL;
        if (!manager) continue;

        await sendMailFromShared(
          accessToken,
          manager,
          `Escalation: OVERDUE reply - ${t.subject || 'Email thread'}`,
          `<p>This thread is overdue (${escalateAfter}h) without a reply.</p>
           <p><b>Subject:</b> ${t.subject || '(no subject)'}</p>
           <p><b>ConversationId:</b> ${t.conversationId}</p>
           <p><b>Assigned:</b> ${t.assignedToEmail || '(unassigned)'}</p>`
        );

        await prisma.thread.update({
          where: { id: t.id },
          data: { status: 'OVERDUE', escalationSentAt: new Date() }
        });
      }
    }
  }
  broadcast('refresh', {});
}

export async function runSubscriptionRenewalTick(app) {
  await renewSubscriptions(app);
}
