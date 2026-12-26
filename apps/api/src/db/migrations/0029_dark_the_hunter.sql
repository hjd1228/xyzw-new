CREATE TABLE `system_task_schedules` (
	`task_key` text PRIMARY KEY NOT NULL,
	`enabled` integer NOT NULL,
	`cron_expression` text NOT NULL,
	`updated_at` text NOT NULL
);
