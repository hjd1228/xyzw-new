ALTER TABLE `task_runs` ADD `has_push` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `task_runs` ADD `push_level` integer;
--> statement-breakpoint
UPDATE `task_runs` SET `has_push` = 1 WHERE `id` IN (SELECT `run_id` FROM `task_logs` WHERE `message` = '推图开始');
