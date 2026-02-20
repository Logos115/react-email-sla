-- CreateTable
CREATE TABLE "email-sla"."Subscription" (
    "id" TEXT NOT NULL,
    "resource" TEXT NOT NULL,
    "expirationDateTime" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Subscription_pkey" PRIMARY KEY ("id")
);
