-- Allow Conversation to belong to EITHER an Order (post-transaction) OR a PreTransactionInquiry (pre-transaction threaded chat)
-- Preserves exact 17-table 3NF SSOT with strict XOR integrity constraint.

ALTER TABLE "conversations"
  ALTER COLUMN "order_id" DROP NOT NULL;

ALTER TABLE "conversations"
  ADD COLUMN "inquiry_id" UUID;

CREATE UNIQUE INDEX "conversations_inquiry_id_key"
  ON "conversations"("inquiry_id");

ALTER TABLE "conversations"
  ADD CONSTRAINT "conversations_inquiry_id_fkey"
  FOREIGN KEY ("inquiry_id") REFERENCES "pre_transaction_inquiries"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "conversations"
  ADD CONSTRAINT "conversations_single_parent_xor_chk"
  CHECK (("order_id" IS NOT NULL) <> ("inquiry_id" IS NOT NULL));

-- Backfill existing pre_transaction_inquiries rows into threaded conversations + messages (zero data loss)
INSERT INTO "conversations" ("id", "inquiry_id", "status", "last_message_at", "created_at", "updated_at")
SELECT
  gen_random_uuid(),
  p."id",
  'OPEN'::"ConversationStatus",
  COALESCE(p."resolved_at", p."created_at"),
  p."created_at",
  p."updated_at"
FROM "pre_transaction_inquiries" p
WHERE NOT EXISTS (
  SELECT 1 FROM "conversations" c WHERE c."inquiry_id" = p."id"
);

INSERT INTO "messages" ("id", "conversation_id", "sender_id", "sender_role", "content", "read_by_customer", "read_by_admin", "read_at", "created_at")
SELECT
  gen_random_uuid(),
  c."id",
  p."customer_id",
  'CUSTOMER'::"ActorRole",
  p."message",
  true,
  (p."status" = 'RESOLVED'::"InquiryStatus"),
  CASE WHEN p."status" = 'RESOLVED'::"InquiryStatus" THEN COALESCE(p."resolved_at", p."updated_at") ELSE NULL END,
  p."created_at"
FROM "pre_transaction_inquiries" p
JOIN "conversations" c ON c."inquiry_id" = p."id"
WHERE NOT EXISTS (
  SELECT 1 FROM "messages" m WHERE m."conversation_id" = c."id"
);

INSERT INTO "messages" ("id", "conversation_id", "sender_id", "sender_role", "content", "read_by_customer", "read_by_admin", "read_at", "created_at")
SELECT
  gen_random_uuid(),
  c."id",
  NULL,
  'ADMIN'::"ActorRole",
  p."admin_reply",
  false,
  true,
  NULL,
  COALESCE(p."resolved_at", p."created_at" + interval '1 second')
FROM "pre_transaction_inquiries" p
JOIN "conversations" c ON c."inquiry_id" = p."id"
WHERE p."admin_reply" IS NOT NULL
  AND length(trim(p."admin_reply")) > 0
  AND NOT EXISTS (
    SELECT 1 FROM "messages" m WHERE m."conversation_id" = c."id" AND m."sender_role" = 'ADMIN'::"ActorRole"
  );
