CREATE TABLE `game_bindings` (
	`role_id` text PRIMARY KEY NOT NULL,
	`encrypted` text NOT NULL,
	FOREIGN KEY (`role_id`) REFERENCES `roles`(`id`) ON UPDATE no action ON DELETE cascade
);
