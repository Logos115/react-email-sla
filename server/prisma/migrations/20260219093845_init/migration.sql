-- CreateEnum
CREATE TYPE "ThreadStatus" AS ENUM ('NEW', 'REPLIED', 'AWAITING_REPLY', 'OVERDUE');

-- CreateTable
CREATE TABLE "OAuthToken" (
    "id" TEXT NOT NULL,
    "userPrincipalName" TEXT NOT NULL,
    "accessToken" TEXT NOT NULL,
    "refreshToken" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OAuthToken_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Thread" (
    "id" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "status" "ThreadStatus" NOT NULL DEFAULT 'NEW',
    "subject" TEXT,
    "lastMessageId" TEXT,
    "lastInboundAt" TIMESTAMP(3),
    "lastOutboundAt" TIMESTAMP(3),
    "assignedToEmail" TEXT,
    "reminderSentAt" TIMESTAMP(3),
    "escalationSentAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Thread_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "OAuthToken_userPrincipalName_key" ON "OAuthToken"("userPrincipalName");

-- CreateIndex
CREATE UNIQUE INDEX "Thread_conversationId_key" ON "Thread"("conversationId");

-- CreateIndex
CREATE INDEX "Thread_status_idx" ON "Thread"("status");

-- CreateIndex
CREATE INDEX "Thread_lastInboundAt_idx" ON "Thread"("lastInboundAt");
