DROP INDEX "PrizePayout_tournamentId_entryId_key";
CREATE INDEX "PrizePayout_tournamentId_entryId_idx" ON "PrizePayout"("tournamentId", "entryId");
