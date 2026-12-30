CREATE TABLE `post_revisions` (
	`id` text PRIMARY KEY,
	`post_id` text NOT NULL,
	`reason` text NOT NULL,
	`label` text,
	`title` text NOT NULL,
	`excerpt` text DEFAULT '' NOT NULL,
	`content_json` text NOT NULL,
	`cover_media_id` text,
	`category_id` text,
	`tag_ids` text DEFAULT '[]' NOT NULL,
	`created_at` integer NOT NULL,
	CONSTRAINT `fk_post_revisions_post_id_posts_id_fk` FOREIGN KEY (`post_id`) REFERENCES `posts`(`id`) ON DELETE CASCADE,
	CONSTRAINT "post_revisions_reason" CHECK("reason" in ('publish','auto','manual','pre_restore'))
);
--> statement-breakpoint
CREATE INDEX `idx_post_revisions_timeline` ON `post_revisions` (`post_id`,"created_at" desc,"id" desc);--> statement-breakpoint
CREATE INDEX `idx_post_revisions_auto` ON `post_revisions` (`post_id`,"created_at" desc,"id" desc) WHERE "post_revisions"."reason" = 'auto';
--> statement-breakpoint
INSERT INTO `post_revisions` (`id`, `post_id`, `reason`, `label`, `title`, `excerpt`, `content_json`, `cover_media_id`, `category_id`, `tag_ids`, `created_at`)
SELECT
	p.`id`,
	p.`id`,
	'publish',
	NULL,
	p.`title`,
	p.`excerpt`,
	p.`content_json`,
	p.`cover_media_id`,
	p.`category_id`,
	COALESCE(
		(SELECT json_group_array(pt.`tag_id` ORDER BY pt.`tag_id` ASC) FROM `post_tags` pt WHERE pt.`post_id` = p.`id`),
		'[]'
	),
	CASE WHEN p.`published_at` IS NOT NULL AND p.`published_at` <= p.`updated_at` THEN p.`published_at` ELSE p.`updated_at` END
FROM `posts` p
WHERE p.`status` = 'published';
