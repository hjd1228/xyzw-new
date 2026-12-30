CREATE TABLE `daily_chest_steps` (
  `role_id` text NOT NULL REFERENCES `roles`(`id`) ON DELETE cascade,
  `day` text NOT NULL,
  `step` text NOT NULL,
  `item_id` integer NOT NULL,
  `number` integer NOT NULL,
  `status` text NOT NULL,
  `before_diamond` integer NOT NULL,
  `before_wood` integer NOT NULL,
  `before_remaining` integer NOT NULL,
  `updated_at` text NOT NULL,
  PRIMARY KEY (`role_id`, `day`, `step`),
  CHECK (`item_id` IN (2001, 2005)),
  CHECK ((`item_id` = 2005 AND `number` = 1) OR (`item_id` = 2001 AND `number` = 10)),
  CHECK (`status` IN ('in_flight', 'unknown', 'rejected', 'confirmed')),
  CHECK (`before_diamond` >= 0 AND `before_wood` >= 0 AND `before_remaining` BETWEEN 0 AND 3)
);
