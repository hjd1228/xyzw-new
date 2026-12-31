CREATE TABLE `task_observations` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`role_id` text NOT NULL,
	`key` text NOT NULL,
	`batch` text NOT NULL,
	`status` text NOT NULL,
	`server` text NOT NULL,
	`game_role_id` text,
	`observed_at` text NOT NULL,
	`current` integer,
	`target` integer,
	`detail` text,
	FOREIGN KEY (`role_id`) REFERENCES `roles`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `task_observation_role_time` ON `task_observations` (`role_id`,`observed_at`);--> statement-breakpoint
CREATE INDEX `task_observation_time` ON `task_observations` (`observed_at`);