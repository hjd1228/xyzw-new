CREATE TABLE `game_operations` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`role_id` text NOT NULL,
	`request_id` text NOT NULL,
	`pending` integer NOT NULL,
	`binding` text NOT NULL,
	`scope` text NOT NULL,
	`receipt` text NOT NULL,
	FOREIGN KEY (`role_id`) REFERENCES `roles`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `game_operations_request_id_unique` ON `game_operations` (`request_id`);--> statement-breakpoint
CREATE INDEX `game_operation_role` ON `game_operations` (`role_id`,`id`);--> statement-breakpoint
CREATE INDEX `game_operation_pending` ON `game_operations` (`pending`);