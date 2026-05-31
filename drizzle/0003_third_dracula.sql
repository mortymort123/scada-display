CREATE TABLE IF NOT EXISTS "scada_app"."display_uploads" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"display_id" uuid NOT NULL,
	"file_id" varchar(255) NOT NULL,
	"format" varchar(10) NOT NULL,
	"width" integer,
	"height" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "scada_app"."display_elements" ADD COLUMN "upload_id" uuid;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "scada_app"."display_uploads" ADD CONSTRAINT "display_uploads_display_id_displays_id_fk" FOREIGN KEY ("display_id") REFERENCES "scada_app"."displays"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "scada_app"."display_elements" ADD CONSTRAINT "display_elements_upload_id_display_uploads_id_fk" FOREIGN KEY ("upload_id") REFERENCES "scada_app"."display_uploads"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
