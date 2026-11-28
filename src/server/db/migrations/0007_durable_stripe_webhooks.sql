ALTER TABLE `webhook_events` ADD `object_id` text;
--> statement-breakpoint
ALTER TABLE `webhook_events` ADD `payload_json` text NOT NULL DEFAULT '{}';
--> statement-breakpoint
ALTER TABLE `webhook_events` ADD `status` text NOT NULL DEFAULT 'processed';
--> statement-breakpoint
ALTER TABLE `webhook_events` ADD `attempt_count` integer NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE `webhook_events` ADD `last_error` text;
--> statement-breakpoint
ALTER TABLE `webhook_events` ADD `processed_at` integer;
--> statement-breakpoint
ALTER TABLE `webhook_events` ADD `updated_at` integer NOT NULL DEFAULT 0;
--> statement-breakpoint
CREATE INDEX `webhook_events_status_created_at_idx` ON `webhook_events` (`status`, `created_at`);
--> statement-breakpoint
CREATE INDEX `webhook_events_object_type_idx` ON `webhook_events` (`object_id`, `type`);
--> statement-breakpoint
ALTER TABLE `credit_transactions` ADD `idempotency_key` text;
--> statement-breakpoint
ALTER TABLE `credit_transactions` ADD `is_applied` integer NOT NULL DEFAULT 1;
--> statement-breakpoint
CREATE UNIQUE INDEX `credit_transactions_idempotency_key_unique` ON `credit_transactions` (`idempotency_key`);
