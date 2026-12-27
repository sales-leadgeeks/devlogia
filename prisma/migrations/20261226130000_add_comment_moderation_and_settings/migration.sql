-- AlterTable
ALTER TABLE `Comment` ADD COLUMN `flags` VARCHAR(255) NULL,
    ADD COLUMN `notifyReplies` BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN `replyNotifiedAt` DATETIME(3) NULL,
    ADD COLUMN `replyToId` VARCHAR(191) NULL,
    MODIFY `status` ENUM('APPROVED', 'PENDING', 'SPAM') NOT NULL DEFAULT 'PENDING';

-- CreateTable
CREATE TABLE `SiteSetting` (
    `key` VARCHAR(64) NOT NULL,
    `value` JSON NOT NULL,
    `updatedAt` DATETIME(3) NOT NULL,

    PRIMARY KEY (`key`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateIndex
CREATE INDEX `Comment_replyToId_idx` ON `Comment`(`replyToId`);

-- CreateIndex
CREATE INDEX `Comment_status_createdAt_idx` ON `Comment`(`status`, `createdAt`);

-- CreateIndex
CREATE INDEX `Comment_authorEmail_idx` ON `Comment`(`authorEmail`);

-- AddForeignKey
ALTER TABLE `Comment` ADD CONSTRAINT `Comment_replyToId_fkey` FOREIGN KEY (`replyToId`) REFERENCES `Comment`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
