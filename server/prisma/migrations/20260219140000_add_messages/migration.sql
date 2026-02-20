-- CreateEnum
CREATE TYPE "email-sla"."MessageDirection" AS ENUM ('INBOUND', 'OUTBOUND');

-- CreateTable
CREATE TABLE "email-sla"."Message" (
    "id" TEXT NOT NULL,
    "messageId" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "direction" "email-sla"."MessageDirection" NOT NULL,
    "sentAt" TIMESTAMP(3),
    "receivedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Message_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Message_messageId_key" ON "email-sla"."Message"("messageId");

-- CreateIndex
CREATE INDEX "Message_conversationId_idx" ON "email-sla"."Message"("conversationId");

-- AddForeignKey
ALTER TABLE "email-sla"."Message" ADD CONSTRAINT "Message_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "email-sla"."Thread"("conversationId") ON DELETE CASCADE ON UPDATE CASCADE;
