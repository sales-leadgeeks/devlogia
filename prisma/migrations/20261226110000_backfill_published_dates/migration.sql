-- Public queries now compare the publish date with the clock. Content that was published without a
-- date used to be visible, so it gets the closest known date and stays visible.
UPDATE `Post` SET `publishedAt` = `createdAt` WHERE `status` = 'PUBLISHED' AND `publishedAt` IS NULL;
UPDATE `Page` SET `publishedAt` = `createdAt` WHERE `status` = 'PUBLISHED' AND `publishedAt` IS NULL;
