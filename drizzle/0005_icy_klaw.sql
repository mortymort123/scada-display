ALTER TABLE "scada_app"."tag_bindings" ADD COLUMN "unit_config" jsonb;--> statement-breakpoint
ALTER TABLE "scada_app"."tag_bindings" ADD COLUMN "enum_map" jsonb;--> statement-breakpoint
ALTER TABLE "scada_app"."tags" DROP COLUMN IF EXISTS "unit";--> statement-breakpoint
ALTER TABLE "scada_app"."tags" DROP COLUMN IF EXISTS "decimal_places";