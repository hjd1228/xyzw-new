CREATE TABLE `task_shares` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`code_digest` text NOT NULL,
	`values` text NOT NULL,
	`created_at` text NOT NULL,
	`expires_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `task_shares_code_digest_unique` ON `task_shares` (`code_digest`);--> statement-breakpoint
CREATE INDEX `task_shares_owner_expiry` ON `task_shares` (`user_id`,`expires_at`);--> statement-breakpoint
CREATE INDEX `task_shares_expiry` ON `task_shares` (`expires_at`);--> statement-breakpoint
ALTER TABLE `notifications` ADD `confirmed_at` text;--> statement-breakpoint
CREATE INDEX `notification_release_user` ON `notifications` (`release_id`,`user_id`);--> statement-breakpoint
ALTER TABLE `changelogs` ADD `updated_at` text;--> statement-breakpoint
ALTER TABLE `changelogs` ADD `withdrawn_at` text;--> statement-breakpoint
ALTER TABLE `changelogs` ADD `pinned` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `changelogs` ADD `confirmation_required` integer DEFAULT false NOT NULL;