-- CreateTable
CREATE TABLE `PageView` (
    `id` VARCHAR(36) NOT NULL,
    `path` VARCHAR(191) NOT NULL,
    `postId` VARCHAR(191) NULL,
    `visitor` CHAR(22) NOT NULL,
    `referrer` VARCHAR(120) NULL,
    `depth` INTEGER NOT NULL DEFAULT 0,
    `seconds` INTEGER NOT NULL DEFAULT 0,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `PageView_createdAt_idx`(`createdAt`),
    INDEX `PageView_postId_createdAt_idx`(`postId`, `createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `PageStat` (
    `day` DATE NOT NULL,
    `path` VARCHAR(191) NOT NULL,
    `postId` VARCHAR(191) NULL,
    `views` INTEGER NOT NULL,
    `visitors` INTEGER NOT NULL,
    `finished` INTEGER NOT NULL,
    `seconds` INTEGER NOT NULL,

    INDEX `PageStat_path_day_idx`(`path`, `day`),
    INDEX `PageStat_postId_day_idx`(`postId`, `day`),
    PRIMARY KEY (`day`, `path`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `ReferrerStat` (
    `day` DATE NOT NULL,
    `referrer` VARCHAR(120) NOT NULL,
    `views` INTEGER NOT NULL,

    PRIMARY KEY (`day`, `referrer`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `ReaderFeedback` (
    `id` VARCHAR(191) NOT NULL,
    `postId` VARCHAR(191) NOT NULL,
    `message` TEXT NOT NULL,
    `locale` VARCHAR(10) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `ReaderFeedback_createdAt_id_idx`(`createdAt`, `id`),
    INDEX `ReaderFeedback_postId_createdAt_idx`(`postId`, `createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `PageView` ADD CONSTRAINT `PageView_postId_fkey` FOREIGN KEY (`postId`) REFERENCES `Post`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ReaderFeedback` ADD CONSTRAINT `ReaderFeedback_postId_fkey` FOREIGN KEY (`postId`) REFERENCES `Post`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
