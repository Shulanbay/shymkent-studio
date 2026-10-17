-- Card payments through Halyk ePay.
ALTER TYPE "PaymentMethod" ADD VALUE IF NOT EXISTS 'CARD';

ALTER TABLE "Payment" ADD COLUMN "providerInvoiceId" TEXT;
ALTER TABLE "Payment" ADD COLUMN "providerTransactionId" TEXT;
ALTER TABLE "Payment" ADD COLUMN "providerSecretHash" TEXT;
CREATE UNIQUE INDEX "Payment_providerInvoiceId_key" ON "Payment"("providerInvoiceId");

-- ePay invoice numbers must be digits and unique per payment attempt.
CREATE SEQUENCE IF NOT EXISTS "EpayInvoiceSeq" START WITH 100001 MINVALUE 100001 MAXVALUE 999999999999999;
