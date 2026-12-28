ALTER TABLE "people" ADD COLUMN "share" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
-- Keeps what each person already chose. Anything not named here uses the starting choices in shared/sharing.ts.
UPDATE "people" SET "share" =
  CASE WHEN "share_diary" THEN '{}'::jsonb ELSE '{"foods":false,"points":false,"calories":false,"nutrients":false,"water":false,"plan":false,"goals":false}'::jsonb END
  || CASE WHEN "share_weight" THEN '{}'::jsonb ELSE '{"weight":false}'::jsonb END
  || CASE WHEN "share_notes" AND "share_diary" THEN '{}'::jsonb ELSE '{"notes":false}'::jsonb END;
