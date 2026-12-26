CREATE TABLE `system_access_settings` (
	`id` text PRIMARY KEY NOT NULL,
	`invite_code_required` integer DEFAULT true NOT NULL,
	`activation_required` integer DEFAULT true NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
ALTER TABLE `roles` ADD `vip_until` text;