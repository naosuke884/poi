-- アプリの表 (板・タグ)。Better Auth の表は worker/auth/schema.ts から drizzle-kit export で足す (.reylo.yaml)

CREATE TABLE `tag_icon` (
	`name` text PRIMARY KEY NOT NULL,
	`icon` text NOT NULL
);

CREATE TABLE `board` (
	`user_id` text PRIMARY KEY NOT NULL,
	`revision` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);

CREATE TABLE `memo` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`content` text NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`expires_at` integer NOT NULL, `position` integer DEFAULT 0 NOT NULL, `tag_id` text,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);

CREATE TABLE `tag` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`name` text NOT NULL,
	`icon` text DEFAULT 'other' NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);

CREATE INDEX `memo_expiresAt_idx` ON `memo` (`expires_at`);

CREATE INDEX `memo_userId_expiresAt_idx` ON `memo` (`user_id`,`expires_at`);

CREATE UNIQUE INDEX `tag_userId_name_idx` ON `tag` (`user_id`,`name`);
