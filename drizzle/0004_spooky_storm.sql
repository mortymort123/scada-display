CREATE TABLE IF NOT EXISTS "scada_app"."data_sources" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" varchar(255) NOT NULL,
	"host" varchar(255) NOT NULL,
	"port" integer DEFAULT 5432 NOT NULL,
	"database" varchar(255) NOT NULL,
	"schema" varchar(255) DEFAULT 'public' NOT NULL,
	"username" varchar(255) NOT NULL,
	"password_enc" text NOT NULL,
	"ssl_mode" varchar(20) DEFAULT 'require' NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "scada_app"."tag_bindings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tag_id" uuid NOT NULL,
	"data_source_id" uuid NOT NULL,
	"query_builder" jsonb NOT NULL,
	"poll_interval" integer DEFAULT 5 NOT NULL,
	"transform" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "tag_bindings_tag_id_unique" UNIQUE("tag_id")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "scada_app"."tags" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"display_id" uuid NOT NULL,
	"label" varchar(255) NOT NULL,
	"x" real NOT NULL,
	"y" real NOT NULL,
	"unit" varchar(50),
	"decimal_places" integer DEFAULT 1 NOT NULL,
	"thresholds" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "scada_app"."data_sources" ADD CONSTRAINT "data_sources_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "scada_app"."users"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "scada_app"."tag_bindings" ADD CONSTRAINT "tag_bindings_tag_id_tags_id_fk" FOREIGN KEY ("tag_id") REFERENCES "scada_app"."tags"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "scada_app"."tag_bindings" ADD CONSTRAINT "tag_bindings_data_source_id_data_sources_id_fk" FOREIGN KEY ("data_source_id") REFERENCES "scada_app"."data_sources"("id") ON DELETE restrict ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "scada_app"."tags" ADD CONSTRAINT "tags_display_id_displays_id_fk" FOREIGN KEY ("display_id") REFERENCES "scada_app"."displays"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
