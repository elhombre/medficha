CREATE TYPE "public"."clinical_finding_kind" AS ENUM('diagnosis', 'risk', 'result', 'history', 'finding', 'note');--> statement-breakpoint
CREATE TYPE "public"."clinical_rh_factor" AS ENUM('positive', 'negative');--> statement-breakpoint
CREATE TABLE "case_finding" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"case_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"code" text NOT NULL,
	"kind" "clinical_finding_kind" NOT NULL,
	"note" text,
	CONSTRAINT "case_finding_position_key" UNIQUE("case_id","position")
);
--> statement-breakpoint
CREATE TABLE "case_finding_detail" (
	"finding_id" uuid PRIMARY KEY NOT NULL,
	"value" text,
	"denominator" bigint,
	"text" text
);
--> statement-breakpoint
CREATE TABLE "clinical_data_transfer" (
	"name" text PRIMARY KEY NOT NULL,
	"transferred_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "person_clinical" (
	"person_id" uuid PRIMARY KEY NOT NULL,
	"rh_factor" "clinical_rh_factor"
);
--> statement-breakpoint
CREATE TABLE "person_clinical_change" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"person_id" uuid NOT NULL,
	"author_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"previous_rh_factor" "clinical_rh_factor",
	"rh_factor" "clinical_rh_factor"
);
--> statement-breakpoint
CREATE TABLE "reference_entry_specialty" (
	"reference_id" uuid NOT NULL,
	"specialty" text NOT NULL,
	"options" jsonb,
	CONSTRAINT "reference_entry_specialty_reference_id_specialty_pk" PRIMARY KEY("reference_id","specialty")
);
--> statement-breakpoint
DROP INDEX "case_event_school_lesson_key";--> statement-breakpoint
ALTER TABLE "case_event" ADD COLUMN "unique_key" text;--> statement-breakpoint
ALTER TABLE "reference_entry" ADD COLUMN "finding_kind" "clinical_finding_kind";--> statement-breakpoint
ALTER TABLE "case_finding" ADD CONSTRAINT "case_finding_case_id_patient_case_id_fk" FOREIGN KEY ("case_id") REFERENCES "public"."patient_case"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "case_finding_detail" ADD CONSTRAINT "case_finding_detail_finding_id_case_finding_id_fk" FOREIGN KEY ("finding_id") REFERENCES "public"."case_finding"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "person_clinical" ADD CONSTRAINT "person_clinical_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."person"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "person_clinical_change" ADD CONSTRAINT "person_clinical_change_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."person"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "person_clinical_change" ADD CONSTRAINT "person_clinical_change_author_id_user_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reference_entry_specialty" ADD CONSTRAINT "reference_entry_specialty_reference_id_reference_entry_id_fk" FOREIGN KEY ("reference_id") REFERENCES "public"."reference_entry"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "case_finding_code_key" ON "case_finding" USING btree ("case_id","code") WHERE "case_finding"."kind" <> 'note';--> statement-breakpoint
CREATE INDEX "person_clinical_change_person_idx" ON "person_clinical_change" USING btree ("person_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "case_event_unique_key" ON "case_event" USING btree ("case_id","unique_key");
