CREATE TABLE `event_checks` (
	`event_id` text NOT NULL,
	`day` text NOT NULL,
	PRIMARY KEY(`event_id`, `day`),
	FOREIGN KEY (`event_id`) REFERENCES `events`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
ALTER TABLE `tasks` ADD `planned_on` text;--> statement-breakpoint
ALTER TABLE `tasks` ADD `planned_at` text;--> statement-breakpoint
ALTER TABLE `tasks` ADD `minutes` integer;--> statement-breakpoint
ALTER TABLE `tasks` ADD `priority` integer DEFAULT false NOT NULL;