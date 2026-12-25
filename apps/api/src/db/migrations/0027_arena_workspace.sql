CREATE TABLE `arena_records` (
	`role_id` text NOT NULL,
	`id` text NOT NULL,
	`fought_at` text NOT NULL,
	`item` text NOT NULL,
	PRIMARY KEY(`role_id`, `id`),
	FOREIGN KEY (`role_id`) REFERENCES `arena_workspaces`(`role_id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `arena_history` ON `arena_records` (`role_id`,`fought_at`,`id`);--> statement-breakpoint
CREATE INDEX `arena_retention` ON `arena_records` (`fought_at`);--> statement-breakpoint
CREATE TABLE `arena_workspaces` (
	`role_id` text PRIMARY KEY NOT NULL,
	`preferences` text,
	`preferences_updated_at` text,
	`records_updated_at` text,
	FOREIGN KEY (`role_id`) REFERENCES `roles`(`id`) ON UPDATE no action ON DELETE cascade
);
