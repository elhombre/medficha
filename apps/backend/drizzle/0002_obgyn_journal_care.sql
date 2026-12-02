CREATE TYPE "obgyn"."twin_type" AS ENUM('dcda', 'mcda', 'mcma');--> statement-breakpoint
DROP INDEX "case_finding_code_key";--> statement-breakpoint
ALTER TABLE "case_finding" ADD COLUMN "fetus_number" integer;--> statement-breakpoint
ALTER TABLE "obgyn"."pregnancy_case" ADD COLUMN "twin_type" "obgyn"."twin_type";--> statement-breakpoint
ALTER TABLE "obgyn"."pregnancy_case" ADD COLUMN "conjoined_twins" boolean DEFAULT false NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "case_finding_code_key" ON "case_finding" USING btree ("case_id","code",coalesce("fetus_number", 0)) WHERE "case_finding"."kind" <> 'note';--> statement-breakpoint
ALTER TABLE "case_finding" ADD CONSTRAINT "case_finding_fetus_number" CHECK ("case_finding"."fetus_number" > 0);--> statement-breakpoint
ALTER TABLE "obgyn"."pregnancy_case" ADD CONSTRAINT "pregnancy_case_twin_type" CHECK ("obgyn"."pregnancy_case"."twin_type" is null or ("obgyn"."pregnancy_case"."fetus_count" = 2 and "obgyn"."pregnancy_case"."chorion_count" is not distinct from case when "obgyn"."pregnancy_case"."twin_type" = 'dcda' then 2 else 1 end));--> statement-breakpoint
ALTER TABLE "obgyn"."pregnancy_case" ADD CONSTRAINT "pregnancy_case_conjoined_twins" CHECK (not "obgyn"."pregnancy_case"."conjoined_twins" or ("obgyn"."pregnancy_case"."fetus_count" = 2 and "obgyn"."pregnancy_case"."twin_type" is not distinct from 'mcma'));--> statement-breakpoint
WITH updated_pregnancies AS (
  UPDATE obgyn.pregnancy_case
  SET high_risk = true, tmk_planned_date = calculated_lmp_date + 34 * 7
  WHERE status = 'active' AND fetus_count >= 2
  RETURNING case_id, tmk_planned_date
)
INSERT INTO case_event (case_id, event_type, source, status, target_start_date)
SELECT case_id, 'tmk', 'system', 'target', tmk_planned_date
FROM updated_pregnancies
WHERE tmk_planned_date IS NOT NULL
ON CONFLICT (case_id, event_type) WHERE source = 'system' DO UPDATE
SET target_start_date = excluded.target_start_date, target_end_date = NULL;--> statement-breakpoint
UPDATE reference_entry
SET definition = '{"param":"text","paramLabel":{"en":"Type of oncologic condition","ru":"Тип онкопатологии"}}'
WHERE catalog = 'diagnosis' AND code = 'oncology' AND (definition IS NULL OR definition->>'param' = 'none');--> statement-breakpoint
UPDATE reference_entry AS entry
SET definition = jsonb_set(entry.definition, '{options}', (entry.definition->'options') || (
  SELECT coalesce(jsonb_agg(jsonb_build_object('value', choice, 'labels', jsonb_build_object('en', choice, 'ru', choice))), '[]'::jsonb)
  FROM unnest(ARRAY['NILM', 'ASC-H', 'AGC', 'AIS']) AS added(choice)
  WHERE NOT EXISTS (
    SELECT 1 FROM jsonb_array_elements(entry.definition->'options') AS option
    WHERE option->>'value' = choice
  )
))
WHERE catalog = 'diagnosis' AND code = 'oncocytology' AND definition->>'param' = 'enum';
