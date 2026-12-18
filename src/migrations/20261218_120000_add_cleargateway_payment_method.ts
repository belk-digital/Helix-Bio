import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

// Schema-only migration, deliberately kept separate from the CMS-global seed in
// 20261218_120100_seed_cleargateway_payment_method_global.ts — Postgres won't allow a brand-new
// enum value to be used (e.g. by the Payload local API call that seed does) in the same
// transaction that added it via ALTER TYPE ... ADD VALUE. Mirrors
// 20260911_100000_add_dataopt_payment_method.ts exactly for the enum/column half, plus a new
// standalone table for ClearGateway's webhook event-id dedup (no existing precedent for that —
// every other gateway's webhook handler is naturally idempotent via finalizeOrder's atomic claim
// instead of an explicit processed-event table, but ClearGateway's spec calls for one directly).
export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
    ALTER TYPE "public"."enum_orders_payment_method" ADD VALUE IF NOT EXISTS 'cleargateway';
    ALTER TYPE "public"."enum_payment_methods_methods_key" ADD VALUE IF NOT EXISTS 'cleargateway';

    ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "cleargateway_payment_id" varchar;
    ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "cleargateway_payment_attempt" numeric DEFAULT 0;

    CREATE TABLE IF NOT EXISTS "cleargateway_webhook_events" (
      "id" serial PRIMARY KEY NOT NULL,
      "event_id" varchar NOT NULL,
      "type" varchar,
      "received_at" timestamp(3) with time zone,
      "updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
      "created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
    );

    CREATE UNIQUE INDEX IF NOT EXISTS "cleargateway_webhook_events_event_id_idx" ON "cleargateway_webhook_events" USING btree ("event_id");
    CREATE INDEX IF NOT EXISTS "cleargateway_webhook_events_created_at_idx" ON "cleargateway_webhook_events" USING btree ("created_at");
  `)
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  // Postgres has no ALTER TYPE ... DROP VALUE — reverting the enum itself would require
  // recreating both types from scratch and is intentionally not attempted here. Only the
  // additive, safely-reversible column/table changes are undone.
  await db.execute(sql`
    DROP TABLE IF EXISTS "cleargateway_webhook_events";
    ALTER TABLE "orders" DROP COLUMN IF EXISTS "cleargateway_payment_id";
    ALTER TABLE "orders" DROP COLUMN IF EXISTS "cleargateway_payment_attempt";
  `)
}
