CREATE TABLE `notifications` (
	`user_id` text NOT NULL,
	`release_id` text NOT NULL,
	`read_at` text,
	PRIMARY KEY(`user_id`, `release_id`),
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`release_id`) REFERENCES `changelogs`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `changelogs` (
	`id` text PRIMARY KEY NOT NULL,
	`version` text NOT NULL,
	`title` text NOT NULL,
	`summary` text NOT NULL,
	`highlights` text NOT NULL,
	`announce` integer NOT NULL,
	`published_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `changelog_time` ON `changelogs` (`published_at`);--> statement-breakpoint
CREATE TABLE `role_settings` (
	`role_id` text PRIMARY KEY NOT NULL,
	`settings` text NOT NULL,
	`paused_until` text,
	`group_label` text,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`role_id`) REFERENCES `roles`(`id`) ON UPDATE no action ON DELETE cascade
);
