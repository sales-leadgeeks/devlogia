-- AlterTable
ALTER TABLE `Media` ADD COLUMN `blurDataUrl` VARCHAR(2000) NULL,
    ADD COLUMN `height` INTEGER NULL,
    ADD COLUMN `width` INTEGER NULL;

-- AlterTable
ALTER TABLE `Post` ADD COLUMN `seriesId` VARCHAR(191) NULL,
    ADD COLUMN `seriesPosition` INTEGER NULL,
    ADD COLUMN `wordCount` INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE `User` ADD COLUMN `avatarUrl` VARCHAR(512) NULL,
    ADD COLUMN `bio` VARCHAR(500) NULL,
    ADD COLUMN `slug` VARCHAR(120) NULL,
    ADD COLUMN `websiteUrl` VARCHAR(512) NULL;

-- CreateTable
CREATE TABLE `Series` (
    `id` VARCHAR(191) NOT NULL,
    `slug` VARCHAR(191) NOT NULL,
    `title` VARCHAR(191) NOT NULL,
    `description` VARCHAR(500) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `Series_slug_key`(`slug`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateIndex
CREATE INDEX `AuditLog_createdAt_id_idx` ON `AuditLog`(`createdAt`, `id`);

-- CreateIndex
CREATE INDEX `AuditLog_targetId_action_createdAt_idx` ON `AuditLog`(`targetId`, `action`, `createdAt`);

-- CreateIndex
CREATE INDEX `AuditLog_userId_createdAt_idx` ON `AuditLog`(`userId`, `createdAt`);

-- CreateIndex
CREATE INDEX `Media_createdAt_id_idx` ON `Media`(`createdAt`, `id`);

-- CreateIndex
CREATE INDEX `Media_ownerId_createdAt_idx` ON `Media`(`ownerId`, `createdAt`);

-- CreateIndex
CREATE INDEX `Media_publicUrl_idx` ON `Media`(`publicUrl`(191));

-- CreateIndex
CREATE INDEX `Post_status_publishedAt_id_idx` ON `Post`(`status`, `publishedAt`, `id`);

-- CreateIndex
CREATE INDEX `Post_updatedAt_id_idx` ON `Post`(`updatedAt`, `id`);

-- CreateIndex
CREATE INDEX `Post_status_updatedAt_idx` ON `Post`(`status`, `updatedAt`);

-- CreateIndex
CREATE INDEX `Post_authorId_updatedAt_idx` ON `Post`(`authorId`, `updatedAt`);

-- CreateIndex
CREATE INDEX `Post_seriesId_seriesPosition_idx` ON `Post`(`seriesId`, `seriesPosition`);

-- CreateIndex
CREATE FULLTEXT INDEX `Post_title_idx` ON `Post`(`title`);

-- CreateIndex
CREATE FULLTEXT INDEX `Post_title_summary_contentMdx_idx` ON `Post`(`title`, `summary`, `contentMdx`);

-- CreateIndex
CREATE INDEX `PostTag_tagId_postId_idx` ON `PostTag`(`tagId`, `postId`);

-- CreateIndex
CREATE UNIQUE INDEX `User_slug_key` ON `User`(`slug`);

-- AddForeignKey
ALTER TABLE `Post` ADD CONSTRAINT `Post_seriesId_fkey` FOREIGN KEY (`seriesId`) REFERENCES `Series`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- DropIndex
-- Last, so that public queries always have an index: the new (status, publishedAt, id) covers it.
DROP INDEX `Post_status_publishedAt_idx` ON `Post`;

-- A close estimate for existing posts. Every save counts exactly.
UPDATE `Post` SET `wordCount` = LENGTH(TRIM(`contentMdx`)) - LENGTH(REPLACE(TRIM(`contentMdx`), ' ', '')) + 1 WHERE TRIM(`contentMdx`) <> '';
