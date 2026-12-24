CREATE TABLE `items` (
	`id` text PRIMARY KEY NOT NULL,
	`task_id` text NOT NULL,
	`title` text NOT NULL,
	`done` integer DEFAULT false NOT NULL,
	`position` integer NOT NULL,
	FOREIGN KEY (`task_id`) REFERENCES `tasks`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `items_task` ON `items` (`task_id`);--> statement-breakpoint
ALTER TABLE `proposals` ADD `items` text DEFAULT '[]' NOT NULL;