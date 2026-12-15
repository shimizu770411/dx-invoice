-- CreateEnum
CREATE TYPE "FlowerPaymentMethod" AS ENUM ('VENUE', 'TRANSFER', 'FAMILY_HOLD', 'KIYORAKA');

-- AlterTable
ALTER TABLE "flowers" ADD COLUMN     "payment_method" "FlowerPaymentMethod" NOT NULL DEFAULT 'TRANSFER',
ALTER COLUMN "label_name" SET DATA TYPE VARCHAR(255),
ALTER COLUMN "bill_to_name" DROP NOT NULL,
ALTER COLUMN "bill_to_address" DROP NOT NULL;
