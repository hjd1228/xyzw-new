CREATE TABLE `reward_claim_checkpoints` (
	`role_id` text NOT NULL,
	`kind` text NOT NULL,
	`day` text NOT NULL,
	`before_timer` integer NOT NULL,
	`before_count` integer,
	`stamp` integer,
	`confirmed_timer` integer,
	PRIMARY KEY(`role_id`, `kind`),
	FOREIGN KEY (`role_id`) REFERENCES `roles`(`id`) ON UPDATE no action ON DELETE cascade
);
