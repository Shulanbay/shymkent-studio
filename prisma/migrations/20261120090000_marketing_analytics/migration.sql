-- Marketing analytics: first-party sessions/events, attribution of booking and
-- tour requests, manually entered ad spend, and the read-only ANALYST role.
-- Additive only: no existing table or column is changed, so the previous
-- release keeps working against the migrated database.

-- AlterEnum
ALTER TYPE "Role" ADD VALUE 'ANALYST';

-- CreateTable
CREATE TABLE "AnalyticsSession" (
    "id" TEXT NOT NULL,
    "visitorId" TEXT NOT NULL,
    "isNewVisitor" BOOLEAN NOT NULL DEFAULT true,
    "startedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "landingPath" TEXT NOT NULL,
    "referrerHost" TEXT,
    "platform" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "source" TEXT,
    "medium" TEXT,
    "campaign" TEXT,
    "content" TEXT,
    "term" TEXT,
    "clickIdType" TEXT,
    "locale" TEXT,
    "device" TEXT,
    "pageViews" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "AnalyticsSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AnalyticsEvent" (
    "id" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "path" TEXT NOT NULL,
    "params" JSONB,
    "value" INTEGER,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AnalyticsEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MarketingAttribution" (
    "id" TEXT NOT NULL,
    "bookingId" TEXT,
    "tourRequestId" TEXT,
    "visitorId" TEXT,
    "sessionId" TEXT,
    "platform" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "source" TEXT,
    "medium" TEXT,
    "campaign" TEXT,
    "content" TEXT,
    "term" TEXT,
    "landingPath" TEXT,
    "referrerHost" TEXT,
    "firstPlatform" TEXT,
    "firstChannel" TEXT,
    "firstSource" TEXT,
    "firstMedium" TEXT,
    "firstCampaign" TEXT,
    "firstLandingPath" TEXT,
    "firstTouchAt" TIMESTAMPTZ(3),
    "clickIds" JSONB,
    "browserIds" JSONB,
    "consentAnalytics" BOOLEAN NOT NULL DEFAULT false,
    "consentAds" BOOLEAN NOT NULL DEFAULT false,
    "eventId" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MarketingAttribution_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AdSpend" (
    "id" TEXT NOT NULL,
    "platform" TEXT NOT NULL,
    "campaign" TEXT,
    "dateFrom" TEXT NOT NULL,
    "dateTo" TEXT NOT NULL,
    "amount" INTEGER NOT NULL,
    "clicks" INTEGER,
    "impressions" INTEGER,
    "note" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AdSpend_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AnalyticsSession_startedAt_idx" ON "AnalyticsSession"("startedAt");

-- CreateIndex
CREATE INDEX "AnalyticsSession_visitorId_idx" ON "AnalyticsSession"("visitorId");

-- CreateIndex
CREATE INDEX "AnalyticsSession_platform_campaign_idx" ON "AnalyticsSession"("platform", "campaign");

-- CreateIndex
CREATE INDEX "AnalyticsEvent_createdAt_name_idx" ON "AnalyticsEvent"("createdAt", "name");

-- CreateIndex
CREATE INDEX "AnalyticsEvent_sessionId_idx" ON "AnalyticsEvent"("sessionId");

-- CreateIndex
CREATE UNIQUE INDEX "MarketingAttribution_bookingId_key" ON "MarketingAttribution"("bookingId");

-- CreateIndex
CREATE UNIQUE INDEX "MarketingAttribution_tourRequestId_key" ON "MarketingAttribution"("tourRequestId");

-- CreateIndex
CREATE INDEX "MarketingAttribution_createdAt_idx" ON "MarketingAttribution"("createdAt");

-- CreateIndex
CREATE INDEX "MarketingAttribution_platform_campaign_idx" ON "MarketingAttribution"("platform", "campaign");

-- CreateIndex
CREATE INDEX "AdSpend_platform_dateFrom_idx" ON "AdSpend"("platform", "dateFrom");

-- AddForeignKey
ALTER TABLE "AnalyticsEvent" ADD CONSTRAINT "AnalyticsEvent_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "AnalyticsSession"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MarketingAttribution" ADD CONSTRAINT "MarketingAttribution_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MarketingAttribution" ADD CONSTRAINT "MarketingAttribution_tourRequestId_fkey" FOREIGN KEY ("tourRequestId") REFERENCES "TourRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;

