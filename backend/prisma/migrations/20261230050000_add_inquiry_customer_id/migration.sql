-- AlterTable: Add optional customer_id to pre_transaction_inquiries so logged-in customers receive real-time replies & cross-device archive
ALTER TABLE "pre_transaction_inquiries" ADD COLUMN "customer_id" UUID;

-- CreateIndex: Index FK column per PostgreSQL best practices
CREATE INDEX "pre_transaction_inquiries_customer_id_created_at_idx" ON "pre_transaction_inquiries"("customer_id", "created_at");

-- AddForeignKey: Preserve inquiry history if a profile is ever removed
ALTER TABLE "pre_transaction_inquiries" ADD CONSTRAINT "pre_transaction_inquiries_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "profiles"("id") ON DELETE SET NULL ON UPDATE CASCADE;

