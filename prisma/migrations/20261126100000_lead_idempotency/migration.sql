-- Landing-page forms: a repeated submit (double click, retry) returns the same lead.
ALTER TABLE "Lead" ADD COLUMN "idempotencyKey" TEXT;
CREATE UNIQUE INDEX "Lead_idempotencyKey_key" ON "Lead"("idempotencyKey");
