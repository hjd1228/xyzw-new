CREATE TABLE `lineup_applications` (
	`role_id` text NOT NULL,
	`request_id` text NOT NULL,
	`input_signature` text NOT NULL,
	`pending` integer NOT NULL,
	`receipt` text NOT NULL,
	PRIMARY KEY(`role_id`, `request_id`),
	FOREIGN KEY (`role_id`) REFERENCES `roles`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `lineup_application_pending` ON `lineup_applications` (`pending`);