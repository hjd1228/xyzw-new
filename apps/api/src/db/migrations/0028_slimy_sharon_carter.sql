CREATE TABLE `system_schedules` (
	`module_key` text PRIMARY KEY NOT NULL,
	`enabled` integer NOT NULL,
	`cron_expression` text NOT NULL,
	`updated_at` text NOT NULL
);
