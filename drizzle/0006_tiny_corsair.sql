ALTER TABLE "scada_app"."displays" ADD COLUMN "refresh_interval" integer NOT NULL DEFAULT 10;--> statement-breakpoint
ALTER TABLE "scada_app"."tag_bindings" ADD COLUMN "query_mode" varchar(20) NOT NULL DEFAULT 'builder';--> statement-breakpoint
ALTER TABLE "scada_app"."tag_bindings" ADD COLUMN "query_text" text;--> statement-breakpoint
ALTER TABLE "scada_app"."tag_bindings" DROP COLUMN IF EXISTS "poll_interval";
