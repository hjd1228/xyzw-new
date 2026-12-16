CREATE TABLE `resource_batches` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`role_id` text NOT NULL,
	`batch_id` text NOT NULL,
	`request_id` text NOT NULL,
	`active` integer NOT NULL,
	`snapshot` text NOT NULL,
	FOREIGN KEY (`role_id`) REFERENCES `roles`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `resource_batches_batch_id_unique` ON `resource_batches` (`batch_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `resource_batch_request` ON `resource_batches` (`role_id`,`request_id`);--> statement-breakpoint
CREATE INDEX `resource_batch_latest` ON `resource_batches` (`role_id`,`id`);--> statement-breakpoint
CREATE INDEX `resource_batch_active` ON `resource_batches` (`active`);