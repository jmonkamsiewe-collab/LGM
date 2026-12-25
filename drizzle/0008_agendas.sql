CREATE TABLE `calendars` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`name` text NOT NULL,
	`url` text NOT NULL,
	`scope` text NOT NULL,
	`hidden` text DEFAULT '[]' NOT NULL,
	`tried_at` integer DEFAULT 0 NOT NULL,
	`synced_at` integer,
	`error` text DEFAULT '' NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `calendars_user` ON `calendars` (`user_id`);--> statement-breakpoint
ALTER TABLE `events` ADD `feed_id` text REFERENCES calendars(id);--> statement-breakpoint
ALTER TABLE `events` ADD `feed_key` text;--> statement-breakpoint
ALTER TABLE `events` ADD `feed_exdates` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX `events_feed` ON `events` (`feed_id`,`feed_key`);