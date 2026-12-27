-- CreateTable
CREATE TABLE `PluginSubmission` (
    `id` VARCHAR(191) NOT NULL,
    `ownerId` VARCHAR(191) NOT NULL,
    `repoUrl` VARCHAR(512) NOT NULL,
    `version` VARCHAR(32) NOT NULL,
    `manifest` MEDIUMTEXT NOT NULL,
    `scopes` JSON NOT NULL,
    `badges` JSON NOT NULL,
    `status` ENUM('IN_REVIEW', 'DRAFT', 'APPROVED', 'REJECTED') NOT NULL DEFAULT 'IN_REVIEW',
    `notes` TEXT NULL,
    `reviewerId` VARCHAR(191) NULL,
    `decidedAt` DATETIME(3) NULL,
    `pluginId` VARCHAR(191) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `PluginSubmission_ownerId_createdAt_idx`(`ownerId`, `createdAt`),
    INDEX `PluginSubmission_status_createdAt_idx`(`status`, `createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `PluginSubmission` ADD CONSTRAINT `PluginSubmission_ownerId_fkey` FOREIGN KEY (`ownerId`) REFERENCES `User`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
