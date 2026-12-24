CREATE TABLE `meals` (
	`household_id` text NOT NULL,
	`day` text NOT NULL,
	`slot` text NOT NULL,
	`title` text NOT NULL,
	PRIMARY KEY(`household_id`, `day`, `slot`),
	FOREIGN KEY (`household_id`) REFERENCES `households`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `proposals` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`title` text NOT NULL,
	`due` text,
	`notes` text DEFAULT '' NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `proposals_project` ON `proposals` (`project_id`);--> statement-breakpoint
CREATE TABLE `snoozes` (
	`user_id` text NOT NULL,
	`key` text NOT NULL,
	`until` integer NOT NULL,
	PRIMARY KEY(`user_id`, `key`),
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
ALTER TABLE `projects` ADD `source` text;--> statement-breakpoint
ALTER TABLE `requests` ADD `project_id` text REFERENCES projects(id);--> statement-breakpoint
ALTER TABLE `requests` ADD `auto` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `users` ADD `chat_url` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `users` ADD `rhythm` text;--> statement-breakpoint
ALTER TABLE `users` ADD `proactive` integer DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE `users` ADD `checkup_at` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `users` ADD `checkup_keys` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `wishes` ADD `project_id` text REFERENCES projects(id);