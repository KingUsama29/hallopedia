-- DropIndex
DROP INDEX "order_item_accounts_order_item_id_idx";

-- DropIndex
DROP INDEX "package_accounts_package_id_idx";

-- CreateIndex
CREATE UNIQUE INDEX "order_item_accounts_order_item_id_media_account_id_key" ON "order_item_accounts"("order_item_id", "media_account_id");

-- Defense-in-Depth CHECK Constraint (L4): sellable media account must define at least one format price
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'media_accounts_sellable_requires_price_chk'
      AND conrelid = 'public.media_accounts'::regclass
  ) THEN
    ALTER TABLE "media_accounts"
      ADD CONSTRAINT "media_accounts_sellable_requires_price_chk"
      CHECK (
        NOT (
          "is_sellable" = true
          AND "feed_reels_price_idr" IS NULL
          AND "instastory_price_idr" IS NULL
        )
      );
  END IF;
END $$;
