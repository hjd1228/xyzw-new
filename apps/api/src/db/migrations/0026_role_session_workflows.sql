CREATE TABLE `duel_series` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`role_id` text NOT NULL,
	`request_id` text NOT NULL,
	`active` integer NOT NULL,
	`snapshot` text NOT NULL,
	FOREIGN KEY (`role_id`) REFERENCES `roles`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `duel_series_request` ON `duel_series` (`role_id`,`request_id`);--> statement-breakpoint
CREATE INDEX `duel_series_role` ON `duel_series` (`role_id`,`id`);--> statement-breakpoint
CREATE TABLE `lineup_restores` (
	`role_id` text NOT NULL,
	`request_id` text NOT NULL,
	`signature` text NOT NULL,
	`active` integer NOT NULL,
	`receipt` text NOT NULL,
	PRIMARY KEY(`role_id`, `request_id`),
	FOREIGN KEY (`role_id`) REFERENCES `roles`(`id`) ON UPDATE no action ON DELETE cascade
);
