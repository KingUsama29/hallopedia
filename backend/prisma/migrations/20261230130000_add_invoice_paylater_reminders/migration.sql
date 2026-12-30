-- Stage 04E: In-System PayLater Invoice Settlement (Midtrans Snap) & Daily WITA Due-Date Reminders
-- Preserves exact 17-table 3NF SSOT (zero new tables).

ALTER TYPE "PaymentPurpose" ADD VALUE IF NOT EXISTS 'INVOICE_SETTLEMENT';

ALTER TABLE "orders"
  ADD COLUMN "invoice_last_reminder_date" DATE,
  ADD COLUMN "invoice_reminder_count" SMALLINT NOT NULL DEFAULT 0;

ALTER TABLE "orders"
  ADD CONSTRAINT "orders_invoice_reminder_count_nonneg_chk"
  CHECK ("invoice_reminder_count" >= 0);

CREATE INDEX "orders_invoice_due_reminder_idx"
  ON "orders" ("invoice_due_at", "invoice_last_reminder_date")
  WHERE "payment_scheme" = 'INVOICE'
    AND "invoice_approval_status" = 'APPROVED'
    AND "remaining_amount" > 0
    AND "invoice_due_at" IS NOT NULL;

