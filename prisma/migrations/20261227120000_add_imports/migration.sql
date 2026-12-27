-- AlterTable
ALTER TABLE `Page` ADD COLUMN `importKey` VARCHAR(191) NULL;

-- AlterTable
ALTER TABLE `Post` ADD COLUMN `importKey` VARCHAR(191) NULL;

-- CreateTable
CREATE TABLE `ImportJob` (
    `id` VARCHAR(191) NOT NULL,
    `source` ENUM('WORDPRESS', 'GHOST', 'MARKDOWN') NOT NULL,
    `fileName` VARCHAR(255) NOT NULL,
    `siteUrl` VARCHAR(512) NULL,
    `status` ENUM('UPLOADING', 'READY', 'RUNNING', 'DONE', 'CANCELED') NOT NULL DEFAULT 'UPLOADING',
    `notes` TEXT NULL,
    `options` JSON NULL,
    `userId` VARCHAR(191) NULL,
    `lockedUntil` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,
    `finishedAt` DATETIME(3) NULL,

    INDEX `ImportJob_status_updatedAt_idx`(`status`, `updatedAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `ImportItem` (
    `id` VARCHAR(191) NOT NULL,
    `jobId` VARCHAR(191) NOT NULL,
    `position` INTEGER NOT NULL,
    `kind` ENUM('POST', 'PAGE') NOT NULL,
    `importKey` VARCHAR(191) NOT NULL,
    `title` VARCHAR(191) NOT NULL,
    `data` LONGTEXT NULL,
    `status` ENUM('PENDING', 'DONE', 'SKIPPED', 'FAILED') NOT NULL DEFAULT 'PENDING',
    `notes` TEXT NULL,
    `targetId` VARCHAR(191) NULL,

    INDEX `ImportItem_jobId_status_position_idx`(`jobId`, `status`, `position`),
    UNIQUE INDEX `ImportItem_jobId_position_key`(`jobId`, `position`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `ImportFile` (
    `id` VARCHAR(191) NOT NULL,
    `jobId` VARCHAR(191) NOT NULL,
    `key` CHAR(64) NOT NULL,
    `bytes` LONGBLOB NULL,
    `publicUrl` VARCHAR(2048) NULL,

    UNIQUE INDEX `ImportFile_jobId_key_key`(`jobId`, `key`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateIndex
CREATE UNIQUE INDEX `Page_importKey_key` ON `Page`(`importKey`);

-- CreateIndex
CREATE UNIQUE INDEX `Post_importKey_key` ON `Post`(`importKey`);

-- AddForeignKey
ALTER TABLE `ImportItem` ADD CONSTRAINT `ImportItem_jobId_fkey` FOREIGN KEY (`jobId`) REFERENCES `ImportJob`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ImportFile` ADD CONSTRAINT `ImportFile_jobId_fkey` FOREIGN KEY (`jobId`) REFERENCES `ImportJob`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
