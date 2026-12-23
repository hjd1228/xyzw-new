CREATE TABLE `automation_approvals` (
	`role_id` text PRIMARY KEY NOT NULL,
	`scope` text NOT NULL,
	`settings_updated_at` text NOT NULL,
	`grants` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`role_id`) REFERENCES `roles`(`id`) ON UPDATE no action ON DELETE cascade
);
