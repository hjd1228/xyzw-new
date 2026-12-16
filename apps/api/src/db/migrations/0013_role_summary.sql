ALTER TABLE `resource_samples` ADD `sampled_at` text;--> statement-breakpoint
-- Older samples only recorded the Shanghai calendar day.
UPDATE `resource_samples`
SET `sampled_at` = strftime('%Y-%m-%dT%H:%M:%fZ', `day` || 'T00:00:00+08:00');
--> statement-breakpoint
ALTER TABLE `roles` ADD `game_role_id` text;--> statement-breakpoint
ALTER TABLE `roles` ADD `avatar_url` text;
