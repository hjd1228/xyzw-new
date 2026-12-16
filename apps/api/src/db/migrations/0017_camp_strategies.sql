CREATE TABLE `camp_strategies` (
	`role_id` text PRIMARY KEY NOT NULL,
	`strategy` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`role_id`) REFERENCES `roles`(`id`) ON UPDATE no action ON DELETE cascade
);
