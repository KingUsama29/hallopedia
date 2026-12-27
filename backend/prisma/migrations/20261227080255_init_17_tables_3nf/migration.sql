-- CreateEnum
CREATE TYPE "UserRole" AS ENUM ('CUSTOMER', 'ADMIN');

-- CreateEnum
CREATE TYPE "MediaPlatform" AS ENUM ('INSTAGRAM', 'TIKTOK', 'YOUTUBE');

-- CreateEnum
CREATE TYPE "ServiceType" AS ENUM ('DIRECT_POST', 'VISIT_PRODUCTION');

-- CreateEnum
CREATE TYPE "ContentFormat" AS ENUM ('FEED_REELS', 'INSTASTORY', 'VISIT_BUNDLE');

-- CreateEnum
CREATE TYPE "PackagePricingStrategy" AS ENUM ('PICK_N_BUNDLE', 'FIXED_PACKAGE');

-- CreateEnum
CREATE TYPE "PaymentScheme" AS ENUM ('FULL', 'DP', 'INVOICE');

-- CreateEnum
CREATE TYPE "OrderStatus" AS ENUM ('PENDING_PAYMENT', 'WAITING_INVOICE_APPROVAL', 'DP_PAID', 'PAID', 'INVOICE_APPROVED', 'BRIEF_SUBMITTED', 'SCHEDULED', 'PUBLISHED', 'EXPIRED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "InvoiceApprovalStatus" AS ENUM ('PENDING_REVIEW', 'APPROVED', 'SETTLED');

-- CreateEnum
CREATE TYPE "OrderItemKind" AS ENUM ('A_LA_CARTE', 'ALL_IN_BUNDLE', 'VISIT_PACKAGE');

-- CreateEnum
CREATE TYPE "PublicationStyle" AS ENUM ('SEPARATE', 'COLLAB');

-- CreateEnum
CREATE TYPE "PaymentPurpose" AS ENUM ('FULL', 'DP_INITIAL', 'DP_SETTLEMENT');

-- CreateEnum
CREATE TYPE "PaymentChannel" AS ENUM ('QRIS', 'VA_BCA', 'VA_BRI', 'VA_MANDIRI', 'EWALLET', 'INVOICE');

-- CreateEnum
CREATE TYPE "PaymentStatus" AS ENUM ('PENDING', 'SETTLED', 'EXPIRED', 'FAILED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "ActorRole" AS ENUM ('CUSTOMER', 'ADMIN', 'SYSTEM');

-- CreateEnum
CREATE TYPE "MaterialKind" AS ENUM ('GOOGLE_DRIVE', 'UPLOADED_FILE');

-- CreateEnum
CREATE TYPE "ScheduleStatus" AS ENUM ('PLANNED', 'CONFIRMED', 'PUBLISHED');

-- CreateEnum
CREATE TYPE "ConversationStatus" AS ENUM ('OPEN', 'CLOSED');

-- CreateEnum
CREATE TYPE "InquiryStatus" AS ENUM ('WAITING_ADMIN', 'RESOLVED');

-- CreateTable
CREATE TABLE "profiles" (
    "id" UUID NOT NULL,
    "email" VARCHAR(160) NOT NULL,
    "password_hash" VARCHAR(255) NOT NULL,
    "full_name" VARCHAR(120) NOT NULL,
    "whatsapp_number" VARCHAR(24) NOT NULL,
    "brand_name" VARCHAR(120) NOT NULL,
    "role" "UserRole" NOT NULL DEFAULT 'CUSTOMER',
    "token_version" INTEGER NOT NULL DEFAULT 0,
    "failed_login_count" INTEGER NOT NULL DEFAULT 0,
    "locked_until" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "profiles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "media_accounts" (
    "id" UUID NOT NULL,
    "slug" VARCHAR(64) NOT NULL,
    "handle" VARCHAR(64) NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "platform" "MediaPlatform" NOT NULL DEFAULT 'INSTAGRAM',
    "profile_url" VARCHAR(255) NOT NULL,
    "region_code" VARCHAR(32) NOT NULL,
    "region_label" VARCHAR(64) NOT NULL,
    "monogram" VARCHAR(4) NOT NULL,
    "logo_path" VARCHAR(255),
    "is_built_in" BOOLEAN NOT NULL DEFAULT false,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "is_sellable" BOOLEAN NOT NULL DEFAULT true,
    "feed_reels_price_idr" DECIMAL(12,2),
    "instastory_price_idr" DECIMAL(12,2),
    "followers_count" INTEGER,
    "media_count" INTEGER,
    "metrics_synced_at" TIMESTAMPTZ(6),
    "recent_posts" JSONB,
    "brand_note" TEXT,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "media_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "packages" (
    "id" UUID NOT NULL,
    "slug" VARCHAR(64) NOT NULL,
    "sku" VARCHAR(24) NOT NULL,
    "badge_label" VARCHAR(48) NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "tagline" TEXT NOT NULL,
    "pricing_strategy" "PackagePricingStrategy" NOT NULL,
    "service_type" "ServiceType" NOT NULL,
    "content_format" "ContentFormat" NOT NULL,
    "regional_scope" VARCHAR(32) NOT NULL DEFAULT 'ALL_REGIONS',
    "regional_label" VARCHAR(80) NOT NULL,
    "required_account_count" SMALLINT NOT NULL,
    "allow_custom_accounts" BOOLEAN NOT NULL DEFAULT true,
    "price_idr" DECIMAL(12,2) NOT NULL,
    "price_note" VARCHAR(200) NOT NULL,
    "reach_headline" VARCHAR(120),
    "bonus_mirroring_note" VARCHAR(160),
    "deliverables" JSONB NOT NULL,
    "spec" JSONB NOT NULL,
    "allowed_payment_schemes" "PaymentScheme"[],
    "featured" BOOLEAN NOT NULL DEFAULT false,
    "is_built_in" BOOLEAN NOT NULL DEFAULT false,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "packages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "package_accounts" (
    "id" UUID NOT NULL,
    "package_id" UUID NOT NULL,
    "media_account_id" UUID NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "package_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "orders" (
    "id" UUID NOT NULL,
    "order_code" VARCHAR(32) NOT NULL,
    "customer_id" UUID NOT NULL,
    "brand_name" VARCHAR(120) NOT NULL,
    "contact_whatsapp" VARCHAR(24) NOT NULL,
    "service_type" "ServiceType" NOT NULL,
    "payment_scheme" "PaymentScheme" NOT NULL,
    "status" "OrderStatus" NOT NULL DEFAULT 'PENDING_PAYMENT',
    "total_amount" DECIMAL(12,2) NOT NULL,
    "paid_amount" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "remaining_amount" DECIMAL(12,2) NOT NULL,
    "invoice_company_name" VARCHAR(160),
    "invoice_po_number" VARCHAR(80),
    "invoice_approval_status" "InvoiceApprovalStatus",
    "invoice_due_at" DATE,
    "payment_expires_at" TIMESTAMPTZ(6),
    "target_publish_date" DATE,
    "target_publish_time_wita" VARCHAR(5),
    "visit_meeting_location" TEXT,
    "visit_meeting_maps_url" VARCHAR(255),
    "initial_notes" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "order_items" (
    "id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "package_id" UUID,
    "item_kind" "OrderItemKind" NOT NULL,
    "content_format" "ContentFormat" NOT NULL,
    "publication_style" "PublicationStyle",
    "label_snapshot" VARCHAR(160) NOT NULL,
    "sublabel_snapshot" VARCHAR(200) NOT NULL,
    "bonus_mirroring_snapshot" VARCHAR(160),
    "subtotal_amount" DECIMAL(12,2) NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "order_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "order_item_accounts" (
    "id" UUID NOT NULL,
    "order_item_id" UUID NOT NULL,
    "media_account_id" UUID NOT NULL,
    "account_name_snapshot" VARCHAR(100) NOT NULL,
    "account_handle_snapshot" VARCHAR(64) NOT NULL,
    "region_label_snapshot" VARCHAR(64) NOT NULL,
    "applied_unit_price_snapshot" DECIMAL(12,2),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "order_item_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payments" (
    "id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "midtrans_order_id" VARCHAR(64) NOT NULL,
    "midtrans_transaction_id" VARCHAR(128),
    "attempt_number" SMALLINT NOT NULL DEFAULT 1,
    "payment_purpose" "PaymentPurpose" NOT NULL,
    "channel" "PaymentChannel" NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "status" "PaymentStatus" NOT NULL DEFAULT 'PENDING',
    "snap_token" VARCHAR(255),
    "raw_webhook_payload" JSONB,
    "reconciliation_flag" BOOLEAN NOT NULL DEFAULT false,
    "expires_at" TIMESTAMPTZ(6),
    "paid_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "payments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "order_status_logs" (
    "id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "actor_id" UUID,
    "actor_role" "ActorRole" NOT NULL,
    "previous_status" "OrderStatus",
    "new_status" "OrderStatus" NOT NULL,
    "note" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "order_status_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "order_briefs" (
    "id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "service_type" "ServiceType" NOT NULL,
    "caption" TEXT,
    "mention_handles" VARCHAR(255),
    "cta_link" VARCHAR(255),
    "preferred_date" DATE,
    "preferred_time_wita" VARCHAR(5),
    "preferred_visit_slot" VARCHAR(80),
    "location_address" TEXT,
    "meeting_maps_url" VARCHAR(255),
    "pic_name" VARCHAR(120),
    "pic_phone" VARCHAR(24),
    "notes" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "order_briefs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "order_materials" (
    "id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "kind" "MaterialKind" NOT NULL,
    "label" VARCHAR(120) NOT NULL,
    "url_or_file_name" TEXT NOT NULL,
    "storage_path" TEXT,
    "mime_type" VARCHAR(100),
    "file_size" INTEGER,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "order_materials_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "publication_schedules" (
    "id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "media_account_id" UUID NOT NULL,
    "content_format" "ContentFormat" NOT NULL,
    "scheduled_date" DATE,
    "scheduled_time_wita" VARCHAR(5),
    "meeting_location" TEXT,
    "status" "ScheduleStatus" NOT NULL DEFAULT 'PLANNED',
    "published_permalink" VARCHAR(255),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "publication_schedules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "conversations" (
    "id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "status" "ConversationStatus" NOT NULL DEFAULT 'OPEN',
    "last_message_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "conversations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "messages" (
    "id" UUID NOT NULL,
    "conversation_id" UUID NOT NULL,
    "sender_id" UUID,
    "sender_role" "ActorRole" NOT NULL,
    "content" TEXT NOT NULL,
    "read_by_customer" BOOLEAN NOT NULL DEFAULT false,
    "read_by_admin" BOOLEAN NOT NULL DEFAULT false,
    "read_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "messages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "push_subscriptions" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "endpoint" TEXT NOT NULL,
    "p256dh_key" TEXT NOT NULL,
    "auth_key" TEXT NOT NULL,
    "user_agent" VARCHAR(255),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "push_subscriptions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "chatbot_faqs" (
    "id" UUID NOT NULL,
    "slug" VARCHAR(64) NOT NULL,
    "category" VARCHAR(32) NOT NULL DEFAULT 'GENERAL',
    "question" TEXT NOT NULL,
    "answer" TEXT NOT NULL,
    "is_starter_prompt" BOOLEAN NOT NULL DEFAULT false,
    "starter_label" VARCHAR(64),
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "chatbot_faqs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pre_transaction_inquiries" (
    "id" UUID NOT NULL,
    "contact" VARCHAR(120) NOT NULL,
    "package_context" VARCHAR(160),
    "message" TEXT NOT NULL,
    "admin_reply" TEXT,
    "status" "InquiryStatus" NOT NULL DEFAULT 'WAITING_ADMIN',
    "resolved_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "pre_transaction_inquiries_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "profiles_email_key" ON "profiles"("email");

-- CreateIndex
CREATE INDEX "profiles_role_idx" ON "profiles"("role");

-- CreateIndex
CREATE UNIQUE INDEX "media_accounts_slug_key" ON "media_accounts"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "media_accounts_handle_key" ON "media_accounts"("handle");

-- CreateIndex
CREATE INDEX "media_accounts_region_code_idx" ON "media_accounts"("region_code");

-- CreateIndex
CREATE INDEX "media_accounts_is_active_is_sellable_idx" ON "media_accounts"("is_active", "is_sellable");

-- CreateIndex
CREATE UNIQUE INDEX "packages_slug_key" ON "packages"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "packages_sku_key" ON "packages"("sku");

-- CreateIndex
CREATE INDEX "packages_is_active_service_type_idx" ON "packages"("is_active", "service_type");

-- CreateIndex
CREATE INDEX "package_accounts_package_id_idx" ON "package_accounts"("package_id");

-- CreateIndex
CREATE INDEX "package_accounts_media_account_id_idx" ON "package_accounts"("media_account_id");

-- CreateIndex
CREATE UNIQUE INDEX "package_accounts_package_id_media_account_id_key" ON "package_accounts"("package_id", "media_account_id");

-- CreateIndex
CREATE UNIQUE INDEX "orders_order_code_key" ON "orders"("order_code");

-- CreateIndex
CREATE INDEX "orders_customer_id_created_at_idx" ON "orders"("customer_id", "created_at");

-- CreateIndex
CREATE INDEX "orders_status_payment_expires_at_idx" ON "orders"("status", "payment_expires_at");

-- CreateIndex
CREATE INDEX "orders_created_at_idx" ON "orders"("created_at");

-- CreateIndex
CREATE INDEX "order_items_order_id_idx" ON "order_items"("order_id");

-- CreateIndex
CREATE INDEX "order_items_package_id_idx" ON "order_items"("package_id");

-- CreateIndex
CREATE INDEX "order_item_accounts_order_item_id_idx" ON "order_item_accounts"("order_item_id");

-- CreateIndex
CREATE INDEX "order_item_accounts_media_account_id_idx" ON "order_item_accounts"("media_account_id");

-- CreateIndex
CREATE UNIQUE INDEX "payments_midtrans_order_id_key" ON "payments"("midtrans_order_id");

-- CreateIndex
CREATE UNIQUE INDEX "payments_midtrans_transaction_id_key" ON "payments"("midtrans_transaction_id");

-- CreateIndex
CREATE INDEX "payments_order_id_idx" ON "payments"("order_id");

-- CreateIndex
CREATE INDEX "payments_status_expires_at_idx" ON "payments"("status", "expires_at");

-- CreateIndex
CREATE INDEX "order_status_logs_order_id_created_at_idx" ON "order_status_logs"("order_id", "created_at");

-- CreateIndex
CREATE INDEX "order_status_logs_actor_id_idx" ON "order_status_logs"("actor_id");

-- CreateIndex
CREATE UNIQUE INDEX "order_briefs_order_id_key" ON "order_briefs"("order_id");

-- CreateIndex
CREATE INDEX "order_materials_order_id_idx" ON "order_materials"("order_id");

-- CreateIndex
CREATE INDEX "publication_schedules_order_id_idx" ON "publication_schedules"("order_id");

-- CreateIndex
CREATE INDEX "publication_schedules_media_account_id_scheduled_date_idx" ON "publication_schedules"("media_account_id", "scheduled_date");

-- CreateIndex
CREATE INDEX "publication_schedules_scheduled_date_media_account_id_idx" ON "publication_schedules"("scheduled_date", "media_account_id");

-- CreateIndex
CREATE INDEX "conversations_last_message_at_idx" ON "conversations"("last_message_at");

-- CreateIndex
CREATE UNIQUE INDEX "conversations_order_id_key" ON "conversations"("order_id");

-- CreateIndex
CREATE INDEX "messages_conversation_id_created_at_idx" ON "messages"("conversation_id", "created_at");

-- CreateIndex
CREATE INDEX "messages_sender_id_idx" ON "messages"("sender_id");

-- CreateIndex
CREATE UNIQUE INDEX "push_subscriptions_endpoint_key" ON "push_subscriptions"("endpoint");

-- CreateIndex
CREATE INDEX "push_subscriptions_user_id_idx" ON "push_subscriptions"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "chatbot_faqs_slug_key" ON "chatbot_faqs"("slug");

-- CreateIndex
CREATE INDEX "chatbot_faqs_is_active_sort_order_idx" ON "chatbot_faqs"("is_active", "sort_order");

-- CreateIndex
CREATE INDEX "pre_transaction_inquiries_status_created_at_idx" ON "pre_transaction_inquiries"("status", "created_at");

-- AddForeignKey
ALTER TABLE "package_accounts" ADD CONSTRAINT "package_accounts_package_id_fkey" FOREIGN KEY ("package_id") REFERENCES "packages"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "package_accounts" ADD CONSTRAINT "package_accounts_media_account_id_fkey" FOREIGN KEY ("media_account_id") REFERENCES "media_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "orders" ADD CONSTRAINT "orders_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_package_id_fkey" FOREIGN KEY ("package_id") REFERENCES "packages"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_item_accounts" ADD CONSTRAINT "order_item_accounts_order_item_id_fkey" FOREIGN KEY ("order_item_id") REFERENCES "order_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_item_accounts" ADD CONSTRAINT "order_item_accounts_media_account_id_fkey" FOREIGN KEY ("media_account_id") REFERENCES "media_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_status_logs" ADD CONSTRAINT "order_status_logs_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_status_logs" ADD CONSTRAINT "order_status_logs_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "profiles"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_briefs" ADD CONSTRAINT "order_briefs_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_materials" ADD CONSTRAINT "order_materials_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "publication_schedules" ADD CONSTRAINT "publication_schedules_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "publication_schedules" ADD CONSTRAINT "publication_schedules_media_account_id_fkey" FOREIGN KEY ("media_account_id") REFERENCES "media_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "conversations" ADD CONSTRAINT "conversations_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "messages" ADD CONSTRAINT "messages_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "conversations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "messages" ADD CONSTRAINT "messages_sender_id_fkey" FOREIGN KEY ("sender_id") REFERENCES "profiles"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "push_subscriptions" ADD CONSTRAINT "push_subscriptions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ============================================================================
-- Defense-in-Depth PostgreSQL CHECK Constraints (Hallopedia Financial Integrity)
-- ============================================================================

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'media_accounts_prices_positive_chk'
      AND conrelid = 'public.media_accounts'::regclass
  ) THEN
    ALTER TABLE "media_accounts"
      ADD CONSTRAINT "media_accounts_prices_positive_chk"
      CHECK (
        ("feed_reels_price_idr" IS NULL OR "feed_reels_price_idr" > 0)
        AND ("instastory_price_idr" IS NULL OR "instastory_price_idr" > 0)
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'packages_price_and_count_positive_chk'
      AND conrelid = 'public.packages'::regclass
  ) THEN
    ALTER TABLE "packages"
      ADD CONSTRAINT "packages_price_and_count_positive_chk"
      CHECK ("price_idr" > 0 AND "required_account_count" > 0);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'orders_amounts_integrity_chk'
      AND conrelid = 'public.orders'::regclass
  ) THEN
    ALTER TABLE "orders"
      ADD CONSTRAINT "orders_amounts_integrity_chk"
      CHECK (
        "total_amount" >= 0
        AND "paid_amount" >= 0
        AND "remaining_amount" >= 0
        AND "paid_amount" <= "total_amount"
        AND ("paid_amount" + "remaining_amount") = "total_amount"
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'order_items_subtotal_non_negative_chk'
      AND conrelid = 'public.order_items'::regclass
  ) THEN
    ALTER TABLE "order_items"
      ADD CONSTRAINT "order_items_subtotal_non_negative_chk"
      CHECK ("subtotal_amount" >= 0);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'order_item_accounts_unit_price_positive_chk'
      AND conrelid = 'public.order_item_accounts'::regclass
  ) THEN
    ALTER TABLE "order_item_accounts"
      ADD CONSTRAINT "order_item_accounts_unit_price_positive_chk"
      CHECK ("applied_unit_price_snapshot" IS NULL OR "applied_unit_price_snapshot" > 0);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'payments_amount_and_attempt_positive_chk'
      AND conrelid = 'public.payments'::regclass
  ) THEN
    ALTER TABLE "payments"
      ADD CONSTRAINT "payments_amount_and_attempt_positive_chk"
      CHECK ("amount" > 0 AND "attempt_number" > 0);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'order_materials_file_size_positive_chk'
      AND conrelid = 'public.order_materials'::regclass
  ) THEN
    ALTER TABLE "order_materials"
      ADD CONSTRAINT "order_materials_file_size_positive_chk"
      CHECK ("file_size" IS NULL OR "file_size" > 0);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'profiles_security_counters_non_negative_chk'
      AND conrelid = 'public.profiles'::regclass
  ) THEN
    ALTER TABLE "profiles"
      ADD CONSTRAINT "profiles_security_counters_non_negative_chk"
      CHECK ("token_version" >= 0 AND "failed_login_count" >= 0);
  END IF;
END $$;
