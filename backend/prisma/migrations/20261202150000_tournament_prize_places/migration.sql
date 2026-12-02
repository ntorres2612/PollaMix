ALTER TABLE "Tournament" ADD COLUMN "prizePlaces" INTEGER;

WITH ordered AS (
  SELECT id, ROW_NUMBER() OVER (ORDER BY "startsAt" ASC, id ASC) AS jornada
  FROM "Tournament"
)
UPDATE "Tournament" AS tournament
SET "prizePlaces" = CASE WHEN ordered.jornada >= 4 THEN 2 ELSE 3 END
FROM ordered
WHERE tournament.id = ordered.id;
