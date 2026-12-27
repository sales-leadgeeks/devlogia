-- AlterTable
ALTER TABLE `Post` ADD COLUMN `locale` VARCHAR(10) NOT NULL DEFAULT 'en';

-- CreateTable
CREATE TABLE `PostTranslation` (
    `id` VARCHAR(191) NOT NULL,
    `postId` VARCHAR(191) NOT NULL,
    `locale` VARCHAR(10) NOT NULL,
    `title` VARCHAR(191) NOT NULL,
    `summary` TEXT NULL,
    `contentMdx` LONGTEXT NOT NULL,
    `seoTitle` VARCHAR(255) NULL,
    `seoDescription` TEXT NULL,
    `wordCount` INTEGER NOT NULL DEFAULT 0,
    `status` ENUM('DRAFT', 'IN_REVIEW', 'PUBLISHED') NOT NULL DEFAULT 'DRAFT',
    `sourceHash` CHAR(43) NULL,
    `editorId` VARCHAR(191) NULL,
    `publishedAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `PostTranslation_locale_status_idx`(`locale`, `status`),
    UNIQUE INDEX `PostTranslation_postId_locale_key`(`postId`, `locale`),
    FULLTEXT INDEX `PostTranslation_title_idx`(`title`),
    FULLTEXT INDEX `PostTranslation_title_summary_contentMdx_idx`(`title`, `summary`, `contentMdx`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `PostTranslation` ADD CONSTRAINT `PostTranslation_postId_fkey` FOREIGN KEY (`postId`) REFERENCES `Post`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
