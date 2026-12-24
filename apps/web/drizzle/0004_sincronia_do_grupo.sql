CREATE TABLE "song_syncs" (
	"id" text PRIMARY KEY NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"seq" bigint DEFAULT nextval('sync_seq') NOT NULL,
	"deleted" boolean DEFAULT false NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by_device" text DEFAULT '' NOT NULL,
	"song_id" text NOT NULL,
	"user_id" text NOT NULL,
	"file_name" text DEFAULT '' NOT NULL,
	"file_hash" text DEFAULT '' NOT NULL,
	"points" jsonb NOT NULL,
	"bpm" double precision
);
--> statement-breakpoint
ALTER TABLE "song_syncs" ADD CONSTRAINT "song_syncs_song_id_songs_id_fk" FOREIGN KEY ("song_id") REFERENCES "public"."songs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "song_syncs_song_seq_idx" ON "song_syncs" USING btree ("song_id","seq");--> statement-breakpoint
CREATE TRIGGER song_syncs_bump_seq BEFORE UPDATE ON "song_syncs" FOR EACH ROW EXECUTE FUNCTION cifrasync_bump_seq();
