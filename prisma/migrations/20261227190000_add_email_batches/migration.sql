-- AlterTable
ALTER TABLE `EmailMessage` ADD COLUMN `batchId` VARCHAR(36) NULL;

-- CreateIndex
CREATE INDEX `EmailMessage_batchId_idx` ON `EmailMessage`(`batchId`);
