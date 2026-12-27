CREATE TABLE "trainings" (
	"id" text PRIMARY KEY NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"seq" bigint DEFAULT nextval('sync_seq') NOT NULL,
	"deleted" boolean DEFAULT false NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by_device" text DEFAULT '' NOT NULL,
	"user_id" text NOT NULL,
	"kind" text NOT NULL,
	"data" jsonb DEFAULT '{}'::jsonb NOT NULL
);
--> statement-breakpoint
ALTER TABLE "group_members" ADD COLUMN "home_tone" integer;--> statement-breakpoint
ALTER TABLE "trainings" ADD CONSTRAINT "trainings_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "trainings_user_seq_idx" ON "trainings" USING btree ("user_id","seq");--> statement-breakpoint
CREATE TRIGGER trainings_bump_seq BEFORE UPDATE ON "trainings" FOR EACH ROW EXECUTE FUNCTION cifrasync_bump_seq();