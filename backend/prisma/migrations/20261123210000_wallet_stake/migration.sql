CREATE TABLE "WalletStake" (
    "id" SERIAL NOT NULL,
    "userId" INTEGER NOT NULL,
    "paymentId" INTEGER NOT NULL,
    "entryId" INTEGER NOT NULL,
    "tournamentId" INTEGER NOT NULL,
    "amount" DOUBLE PRECISION NOT NULL,
    "status" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WalletStake_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "WalletStake_userId_status_idx" ON "WalletStake"("userId", "status");
CREATE INDEX "WalletStake_status_idx" ON "WalletStake"("status");
CREATE INDEX "WalletStake_paymentId_idx" ON "WalletStake"("paymentId");

ALTER TABLE "WalletStake" ADD CONSTRAINT "WalletStake_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
