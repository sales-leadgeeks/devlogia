-- AlterTable
ALTER TABLE `EmailMessage` ADD COLUMN `isBulk` BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN `subscriberId` VARCHAR(191) NULL;

-- CreateTable
CREATE TABLE `Subscriber` (
    `id` VARCHAR(191) NOT NULL,
    `email` VARCHAR(191) NOT NULL,
    `status` ENUM('PENDING', 'ACTIVE', 'UNSUBSCRIBED') NOT NULL DEFAULT 'PENDING',
    `frequency` ENUM('EVERY_POST', 'WEEKLY') NOT NULL DEFAULT 'EVERY_POST',
    `locale` VARCHAR(10) NOT NULL DEFAULT 'en',
    `confirmationSentAt` DATETIME(3) NULL,
    `confirmedAt` DATETIME(3) NULL,
    `unsubscribedAt` DATETIME(3) NULL,
    `lastDigestAt` DATETIME(3) NULL,
    `syncedAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `Subscriber_email_key`(`email`),
    INDEX `Subscriber_status_frequency_id_idx`(`status`, `frequency`, `id`),
    INDEX `Subscriber_status_syncedAt_idx`(`status`, `syncedAt`),
    INDEX `Subscriber_createdAt_id_idx`(`createdAt`, `id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `Announcement` (
    `id` VARCHAR(191) NOT NULL,
    `postId` VARCHAR(191) NOT NULL,
    `lastSubscriberId` VARCHAR(191) NULL,
    `recipients` INTEGER NOT NULL DEFAULT 0,
    `sentAt` DATETIME(3) NULL,
    `canceledAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `Announcement_postId_key`(`postId`),
    INDEX `Announcement_sentAt_canceledAt_idx`(`sentAt`, `canceledAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `JobRun` (
    `name` VARCHAR(64) NOT NULL,
    `startedAt` DATETIME(3) NULL,
    `finishedAt` DATETIME(3) NULL,
    `lockedUntil` DATETIME(3) NULL,
    `status` VARCHAR(16) NULL,
    `error` VARCHAR(512) NULL,
    `failures` INTEGER NOT NULL DEFAULT 0,
    `summary` JSON NULL,
    `durationMs` INTEGER NULL,
    `updatedAt` DATETIME(3) NOT NULL,

    PRIMARY KEY (`name`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateIndex
CREATE INDEX `EmailMessage_status_isBulk_nextAttemptAt_idx` ON `EmailMessage`(`status`, `isBulk`, `nextAttemptAt`);

-- CreateIndex
CREATE INDEX `EmailMessage_subscriberId_idx` ON `EmailMessage`(`subscriberId`);

-- AddForeignKey
ALTER TABLE `EmailMessage` ADD CONSTRAINT `EmailMessage_subscriberId_fkey` FOREIGN KEY (`subscriberId`) REFERENCES `Subscriber`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Announcement` ADD CONSTRAINT `Announcement_postId_fkey` FOREIGN KEY (`postId`) REFERENCES `Post`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
