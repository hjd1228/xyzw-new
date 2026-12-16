CREATE TABLE `push_lineups` (
	`role_id` text PRIMARY KEY NOT NULL,
	`lineups` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`role_id`) REFERENCES `roles`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
ALTER TABLE `task_logs` ADD `push_category` text;--> statement-breakpoint
ALTER TABLE `task_logs` ADD `push_stage` integer;
--> statement-breakpoint
UPDATE `task_logs` SET `push_category` = CASE
  WHEN `message` LIKE '通过第 % 关' OR `message` LIKE '第 % 关挑战未通过' THEN 'result'
  WHEN `message` IN ('已完成 fight_startlevel','已完成 fight_calcleveltime','已完成 fight_level') THEN 'detail'
  ELSE 'progress' END
WHERE `run_id` IN (SELECT `id` FROM `task_runs` WHERE `has_push` = 1)
  AND (`message` IN ('推图开始','已完成 fight_startlevel','已完成 fight_calcleveltime','已完成 fight_level')
    OR `message` LIKE '挑战第 % 关，等待 % 秒' OR `message` LIKE '通过第 % 关' OR `message` LIKE '第 % 关挑战未通过');
