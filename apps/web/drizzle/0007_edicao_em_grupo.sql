ALTER TABLE "group_setlists" ADD COLUMN "open_edit" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "setlist_items" ADD COLUMN "added_by" text;