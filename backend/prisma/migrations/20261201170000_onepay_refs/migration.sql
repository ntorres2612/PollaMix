ALTER TABLE "WalletTopUp" ADD COLUMN "providerRef" TEXT;
ALTER TABLE "WalletTopUp" ADD COLUMN "checkoutQr" TEXT;
ALTER TABLE "WalletWithdrawal" ADD COLUMN "providerRef" TEXT;
