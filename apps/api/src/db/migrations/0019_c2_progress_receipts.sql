CREATE TABLE `operation_logs` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`role_id` text NOT NULL,
	`batch_id` text NOT NULL,
	`run_id` text,
	`sequence` integer NOT NULL,
	`source` text NOT NULL,
	`action` text NOT NULL,
	`created_at` text NOT NULL,
	`receipt` text NOT NULL,
	FOREIGN KEY (`role_id`) REFERENCES `roles`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `operation_role_id` ON `operation_logs` (`role_id`,`id`);--> statement-breakpoint
CREATE INDEX `operation_role_batch` ON `operation_logs` (`role_id`,`batch_id`,`id`);--> statement-breakpoint
CREATE INDEX `operation_role_time` ON `operation_logs` (`role_id`,`created_at`);--> statement-breakpoint
ALTER TABLE `resource_logs` ADD `sample_id` text;--> statement-breakpoint
ALTER TABLE `daily_snapshots` ADD `verification` text;--> statement-breakpoint
ALTER TABLE `resource_samples` ADD `sample_id` text;--> statement-breakpoint
ALTER TABLE `resource_samples` ADD `sources` text;--> statement-breakpoint
ALTER TABLE `resource_samples` ADD `unavailable` text;