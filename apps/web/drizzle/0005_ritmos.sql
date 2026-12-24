CREATE TABLE "rhythm_mixes" (
	"id" text PRIMARY KEY NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"seq" bigint DEFAULT nextval('sync_seq') NOT NULL,
	"deleted" boolean DEFAULT false NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by_device" text DEFAULT '' NOT NULL,
	"user_id" text NOT NULL,
	"group_id" text,
	"style_id" text NOT NULL,
	"style_name" text NOT NULL,
	"name" text NOT NULL,
	"channels" jsonb DEFAULT '{}'::jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "song_rhythms" (
	"id" text PRIMARY KEY NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"seq" bigint DEFAULT nextval('sync_seq') NOT NULL,
	"deleted" boolean DEFAULT false NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by_device" text DEFAULT '' NOT NULL,
	"song_id" text NOT NULL,
	"user_id" text NOT NULL,
	"scope" text NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"style_id" text NOT NULL,
	"style_name" text NOT NULL,
	"mix_id" text,
	"mix" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"part" text DEFAULT 'A' NOT NULL,
	"auto_fill" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
ALTER TABLE "rhythm_mixes" ADD CONSTRAINT "rhythm_mixes_group_id_groups_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."groups"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "song_rhythms" ADD CONSTRAINT "song_rhythms_song_id_songs_id_fk" FOREIGN KEY ("song_id") REFERENCES "public"."songs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "rhythm_mixes_user_seq_idx" ON "rhythm_mixes" USING btree ("user_id","seq");--> statement-breakpoint
CREATE INDEX "rhythm_mixes_group_seq_idx" ON "rhythm_mixes" USING btree ("group_id","seq");--> statement-breakpoint
CREATE INDEX "song_rhythms_song_seq_idx" ON "song_rhythms" USING btree ("song_id","seq");--> statement-breakpoint
CREATE INDEX "song_rhythms_user_seq_idx" ON "song_rhythms" USING btree ("user_id","seq");--> statement-breakpoint
CREATE TRIGGER song_rhythms_bump_seq BEFORE UPDATE ON "song_rhythms" FOR EACH ROW EXECUTE FUNCTION cifrasync_bump_seq();--> statement-breakpoint
CREATE TRIGGER rhythm_mixes_bump_seq BEFORE UPDATE ON "rhythm_mixes" FOR EACH ROW EXECUTE FUNCTION cifrasync_bump_seq();
