-- AlterTable
ALTER TABLE `User` ADD COLUMN `aiMonthlyTokens` INTEGER NULL;

-- CreateIndex
CREATE INDEX `AIUsage_createdAt_idx` ON `AIUsage`(`createdAt`);
