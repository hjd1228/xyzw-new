CREATE TABLE `daily_actions` (
	`role_id` text NOT NULL,
	`key` text NOT NULL,
	`day` text NOT NULL,
	PRIMARY KEY(`role_id`, `key`),
	FOREIGN KEY (`role_id`) REFERENCES `roles`(`id`) ON UPDATE no action ON DELETE cascade
);
