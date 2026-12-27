-- AlterTable
ALTER TABLE "flowers" ADD COLUMN     "bill_to_honorific" VARCHAR(10) NOT NULL DEFAULT '様',
ADD COLUMN     "unit" VARCHAR(10) NOT NULL DEFAULT '基';
