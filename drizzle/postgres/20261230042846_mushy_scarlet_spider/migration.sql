CREATE TABLE "post_revisions" (
	"id" text PRIMARY KEY,
	"post_id" text NOT NULL,
	"reason" text NOT NULL,
	"label" text,
	"title" text NOT NULL,
	"excerpt" text DEFAULT '' NOT NULL,
	"content_json" jsonb NOT NULL,
	"cover_media_id" text,
	"category_id" text,
	"tag_ids" jsonb DEFAULT '[]' NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "post_revisions_reason" CHECK ("reason" in ('publish','auto','manual','pre_restore'))
);
--> statement-breakpoint
CREATE INDEX "idx_post_revisions_timeline" ON "post_revisions" ("post_id","created_at" desc,"id" desc);--> statement-breakpoint
CREATE INDEX "idx_post_revisions_auto" ON "post_revisions" ("post_id","created_at" desc,"id" desc) WHERE "reason" = 'auto';--> statement-breakpoint
ALTER TABLE "post_revisions" ADD CONSTRAINT "post_revisions_post_id_posts_id_fkey" FOREIGN KEY ("post_id") REFERENCES "posts"("id") ON DELETE CASCADE;
--> statement-breakpoint
INSERT INTO "post_revisions" ("id", "post_id", "reason", "label", "title", "excerpt", "content_json", "cover_media_id", "category_id", "tag_ids", "created_at")
SELECT
	p."id",
	p."id",
	'publish',
	NULL,
	p."title",
	p."excerpt",
	p."content_json",
	p."cover_media_id",
	p."category_id",
	COALESCE(
		(SELECT jsonb_agg(pt."tag_id" ORDER BY pt."tag_id" ASC) FROM "post_tags" pt WHERE pt."post_id" = p."id"),
		'[]'::jsonb
	),
	CASE WHEN p."published_at" IS NOT NULL AND p."published_at" <= p."updated_at" THEN p."published_at" ELSE p."updated_at" END
FROM "posts" p
WHERE p."status" = 'published';
