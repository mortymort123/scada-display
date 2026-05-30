ALTER TABLE "scada_app"."tag_bindings" ADD COLUMN "max_age_minutes" integer CHECK ("max_age_minutes" IS NULL OR "max_age_minutes" >= 0);
