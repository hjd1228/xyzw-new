CREATE TABLE `scanned_roles` (
	`role_id` text PRIMARY KEY NOT NULL,
	`game_role_id` text NOT NULL,
	`server_id` integer NOT NULL,
	`account_digest` text,
	FOREIGN KEY (`role_id`) REFERENCES `roles`(`id`) ON UPDATE no action ON DELETE cascade
);
