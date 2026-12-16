CREATE TABLE `resource_logs` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`role_id` text NOT NULL,
	`key` text NOT NULL,
	`value` integer NOT NULL,
	`delta` integer NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`role_id`) REFERENCES `roles`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `resource_role_time` ON `resource_logs` (`role_id`,`id`);--> statement-breakpoint
CREATE TABLE `lineups` (
	`role_id` text NOT NULL,
	`id` text PRIMARY KEY NOT NULL,
	`preset` text NOT NULL,
	FOREIGN KEY (`role_id`) REFERENCES `roles`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `lineup_role` ON `lineups` (`role_id`);--> statement-breakpoint
CREATE TABLE `h5_presets` (
	`role_id` text PRIMARY KEY NOT NULL,
	`enabled` text NOT NULL,
	FOREIGN KEY (`role_id`) REFERENCES `roles`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `battle_reports` (
	`role_id` text NOT NULL,
	`id` text PRIMARY KEY NOT NULL,
	`report` text NOT NULL,
	`fought_at` text NOT NULL,
	FOREIGN KEY (`role_id`) REFERENCES `roles`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `battle_role_time` ON `battle_reports` (`role_id`,`fought_at`);--> statement-breakpoint
CREATE TABLE `resource_samples` (
	`role_id` text PRIMARY KEY NOT NULL,
	`day` text NOT NULL,
	`baseline` text NOT NULL,
	`latest` text NOT NULL,
	FOREIGN KEY (`role_id`) REFERENCES `roles`(`id`) ON UPDATE no action ON DELETE cascade
);
