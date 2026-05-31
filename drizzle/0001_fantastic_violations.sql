CREATE TABLE IF NOT EXISTS "scada_app"."display_layers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"display_id" uuid NOT NULL,
	"name" varchar(255) NOT NULL,
	"diagram_url" text NOT NULL,
	"diagram_format" varchar(20) DEFAULT 'svg' NOT NULL,
	"layer_order" integer DEFAULT 0 NOT NULL,
	"is_base" boolean DEFAULT false NOT NULL,
	"visible_default" boolean DEFAULT true NOT NULL,
	"opacity" real DEFAULT 1 NOT NULL,
	"color_tint" varchar(7),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "scada_app"."displays" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" varchar(255) NOT NULL,
	"slug" varchar(255) NOT NULL,
	"description" text,
	"diagram_url" text,
	"diagram_width" integer,
	"diagram_height" integer,
	"canvas_config" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"parent_id" uuid,
	"display_group" varchar(255),
	"sort_order" integer DEFAULT 0 NOT NULL,
	"nav_links" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"status" varchar(20) DEFAULT 'draft' NOT NULL,
	"published_snapshot" jsonb,
	"published_at" timestamp with time zone,
	"published_by" uuid,
	"created_by" uuid,
	"updated_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "displays_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "scada_app"."display_layers" ADD CONSTRAINT "display_layers_display_id_displays_id_fk" FOREIGN KEY ("display_id") REFERENCES "scada_app"."displays"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "scada_app"."displays" ADD CONSTRAINT "displays_published_by_users_id_fk" FOREIGN KEY ("published_by") REFERENCES "scada_app"."users"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "scada_app"."displays" ADD CONSTRAINT "displays_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "scada_app"."users"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "scada_app"."displays" ADD CONSTRAINT "displays_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "scada_app"."users"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
