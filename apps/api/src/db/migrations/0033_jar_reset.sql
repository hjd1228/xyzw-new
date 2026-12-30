CREATE TABLE `jar_snapshots` (
 `role_id` text PRIMARY KEY NOT NULL REFERENCES `roles`(`id`) ON DELETE cascade,
 `server` text NOT NULL, `game_role_id` text NOT NULL,
 `helper_stop_time` integer NOT NULL, `sampled_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `jar_reset_operations` (
 `role_id` text NOT NULL REFERENCES `roles`(`id`) ON DELETE cascade,
 `operation_id` text NOT NULL, `run_id` text, `server` text NOT NULL, `game_role_id` text NOT NULL,
 `phase` text NOT NULL, `before_stop_time` integer, `after_stop_time` integer,
 `message` text NOT NULL, `updated_at` text NOT NULL,
 PRIMARY KEY (`role_id`, `operation_id`)
);
--> statement-breakpoint
CREATE INDEX `jar_operations_role_time` ON `jar_reset_operations` (`role_id`, `updated_at`);
