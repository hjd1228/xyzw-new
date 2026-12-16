CREATE TABLE `daily_outcomes` (
	`role_id` text NOT NULL,
	`day` text NOT NULL,
	`key` text NOT NULL,
	`status` text NOT NULL,
	`detail` text NOT NULL,
	`updated_at` text NOT NULL,
	PRIMARY KEY(`role_id`, `day`, `key`),
	FOREIGN KEY (`role_id`) REFERENCES `roles`(`id`) ON UPDATE no action ON DELETE cascade
);
