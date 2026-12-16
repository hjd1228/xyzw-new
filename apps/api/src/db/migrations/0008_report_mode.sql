ALTER TABLE `battle_reports` ADD `mode` text;
--> statement-breakpoint
UPDATE `battle_reports` SET `mode` = json_extract(`report`, '$.mode') WHERE `mode` IS NULL;
