CREATE TABLE `daily_snapshots` (
	`role_id` text NOT NULL,
	`day` text NOT NULL,
	`progress` text NOT NULL,
	`updated_at` text NOT NULL,
	PRIMARY KEY(`role_id`, `day`),
	FOREIGN KEY (`role_id`) REFERENCES `roles`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
DROP INDEX `owner_server_name`;--> statement-breakpoint
ALTER TABLE `roles` ADD `power` integer;--> statement-breakpoint
ALTER TABLE `roles` ADD `sort_order` integer;--> statement-breakpoint
ALTER TABLE `roles` ADD `order_updated_at` text;--> statement-breakpoint
ALTER TABLE `roles` ADD `deleted_at` text;--> statement-breakpoint
CREATE UNIQUE INDEX `owner_server_name` ON `roles` (`user_id`,`server`,`name`) WHERE "roles"."deleted_at" is null;--> statement-breakpoint
ALTER TABLE `bin_files` ADD `file_server_id` integer;--> statement-breakpoint
ALTER TABLE `bin_files` ADD `declared_role_id` text;--> statement-breakpoint
ALTER TABLE `bin_files` ADD `file_account` text;