CREATE SCHEMA "obgyn";
--> statement-breakpoint
CREATE TYPE "public"."event_source" AS ENUM('manual', 'system');--> statement-breakpoint
CREATE TYPE "public"."event_status" AS ENUM('target', 'scheduled', 'completed', 'no_show', 'canceled');--> statement-breakpoint
CREATE TYPE "public"."general_status" AS ENUM('monitoring', 'no_followup');--> statement-breakpoint
CREATE TYPE "public"."note_visibility" AS ENUM('clinical', 'private');--> statement-breakpoint
CREATE TYPE "public"."user_role" AS ENUM('doctor', 'assistant');--> statement-breakpoint
CREATE TYPE "obgyn"."delivery_method" AS ENUM('vaginal', 'planned_cs', 'emergency_cs', 'cesarean');--> statement-breakpoint
CREATE TYPE "obgyn"."pregnancy_status" AS ENUM('active', 'delivered', 'transferred', 'dropped', 'terminated');--> statement-breakpoint
CREATE TYPE "obgyn"."rh_factor" AS ENUM('positive', 'negative');--> statement-breakpoint
CREATE TABLE "account" (
	"id" text PRIMARY KEY NOT NULL,
	"provider_id" text NOT NULL,
	"account_id" text NOT NULL,
	"user_id" text NOT NULL,
	"access_token" text,
	"refresh_token" text,
	"id_token" text,
	"access_token_expires_at" timestamp with time zone,
	"refresh_token_expires_at" timestamp with time zone,
	"scope" text,
	"password" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "account_provider_account_key" UNIQUE("provider_id","account_id")
);
--> statement-breakpoint
CREATE TABLE "assistant_workspace" (
	"user_id" text PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL
);
--> statement-breakpoint
CREATE TABLE "attachment" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"note_id" uuid NOT NULL,
	"storage_key" uuid NOT NULL,
	"file_name" text NOT NULL,
	"media_type" text NOT NULL,
	"byte_size" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "attachment_storage_key_unique" UNIQUE("storage_key")
);
--> statement-breakpoint
CREATE TABLE "attachment_cleanup" (
	"storage_key" uuid PRIMARY KEY NOT NULL,
	"after" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "case_event" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"case_id" uuid NOT NULL,
	"event_type" text NOT NULL,
	"source" "event_source" DEFAULT 'manual' NOT NULL,
	"status" "event_status",
	"reference_date" date,
	"referral_date" date,
	"target_start_date" date,
	"target_end_date" date,
	"scheduled_date" date,
	"scheduled_time" time,
	"actual_start_date" date,
	"actual_end_date" date,
	"notes" text,
	"result" text,
	"specialist" text,
	CONSTRAINT "case_event_system_target" CHECK ("case_event"."source" <> 'system' or (
      "case_event"."status" is not distinct from 'target' and "case_event"."target_start_date" is not null and
      "case_event"."reference_date" is null and "case_event"."referral_date" is null and
      "case_event"."scheduled_date" is null and "case_event"."scheduled_time" is null and
      "case_event"."actual_start_date" is null and "case_event"."actual_end_date" is null
    )),
	CONSTRAINT "case_event_target_dates" CHECK ("case_event"."target_end_date" >= "case_event"."target_start_date"),
	CONSTRAINT "case_event_actual_dates" CHECK ("case_event"."actual_end_date" >= "case_event"."actual_start_date")
);
--> statement-breakpoint
CREATE TABLE "clinic" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"archived" boolean DEFAULT false NOT NULL,
	CONSTRAINT "clinic_name_key" UNIQUE("name")
);
--> statement-breakpoint
CREATE TABLE "note" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"card_id" uuid NOT NULL,
	"author_id" text NOT NULL,
	"visibility" "note_visibility" NOT NULL,
	"text" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "patient_card" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"person_id" uuid NOT NULL,
	"local_record_number" text,
	"custom_fields" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"deleted_at" timestamp with time zone,
	"tags" text[] DEFAULT '{}' NOT NULL,
	CONSTRAINT "patient_card_workspace_person_key" UNIQUE("workspace_id","person_id"),
	CONSTRAINT "patient_card_custom_fields_limit" CHECK (case when jsonb_typeof("patient_card"."custom_fields") = 'array'
      then jsonb_array_length("patient_card"."custom_fields") <= 5 else false end)
);
--> statement-breakpoint
CREATE TABLE "patient_case" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"patient_card_id" uuid NOT NULL,
	"case_type" text NOT NULL,
	"general_status" "general_status",
	"reason" text,
	"tags" text[] DEFAULT '{}' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "patient_case_id_type_key" UNIQUE("id","case_type"),
	CONSTRAINT "patient_case_general_status" CHECK (("patient_case"."case_type" = 'general') = ("patient_case"."general_status" is not null))
);
--> statement-breakpoint
CREATE TABLE "person" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"last_name" text,
	"first_name" text,
	"patronymic" text,
	"surname_history" text[] DEFAULT '{}' NOT NULL,
	"birth_date" date,
	"contact_phone" text,
	"created_by_user_id" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "person_change" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"person_id" uuid NOT NULL,
	"author_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"before" jsonb NOT NULL,
	"after" jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "reference_entry" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"catalog" text NOT NULL,
	"specialty" text,
	"code" text NOT NULL,
	"labels" jsonb NOT NULL,
	"definition" jsonb,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"is_system" boolean DEFAULT false NOT NULL,
	"archived" boolean DEFAULT false NOT NULL,
	CONSTRAINT "reference_entry_catalog_code_key" UNIQUE("catalog","code"),
	CONSTRAINT "reference_entry_catalog_check" CHECK ("reference_entry"."catalog" in ('diagnosis', 'event_type', 'delivery_facility', 'specialist'))
);
--> statement-breakpoint
CREATE TABLE "session" (
	"id" text PRIMARY KEY NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"token" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ip_address" text,
	"user_agent" text,
	"user_id" text NOT NULL,
	CONSTRAINT "session_token_unique" UNIQUE("token")
);
--> statement-breakpoint
CREATE TABLE "user" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"email" text NOT NULL,
	"email_verified" boolean DEFAULT false NOT NULL,
	"image" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"role" "user_role" NOT NULL,
	"is_registry_admin" boolean DEFAULT false NOT NULL,
	CONSTRAINT "user_email_unique" UNIQUE("email"),
	CONSTRAINT "registry_admin_is_doctor" CHECK (not "user"."is_registry_admin" or "user"."role" = 'doctor')
);
--> statement-breakpoint
CREATE TABLE "verification" (
	"id" text PRIMARY KEY NOT NULL,
	"identifier" text NOT NULL,
	"value" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "workspace" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" text NOT NULL,
	"name" text NOT NULL,
	"clinic_id" uuid,
	"minimum_patient_age" integer DEFAULT 0 NOT NULL,
	"specialty" text NOT NULL,
	"default_case_type" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workspace_minimum_patient_age" CHECK ("workspace"."minimum_patient_age" >= 0)
);
--> statement-breakpoint
CREATE TABLE "workspace_seed_import" (
	"workspace_id" uuid NOT NULL,
	"digest" text NOT NULL,
	"card_count" integer NOT NULL,
	"case_count" integer NOT NULL,
	CONSTRAINT "workspace_seed_import_workspace_id_digest_pk" PRIMARY KEY("workspace_id","digest")
);
--> statement-breakpoint
CREATE TABLE "workspace_selection" (
	"user_id" text PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL
);
--> statement-breakpoint
CREATE TABLE "obgyn"."delivery_outcome" (
	"case_id" uuid PRIMARY KEY NOT NULL,
	"delivery_date" date,
	"gestation_weeks" smallint,
	"gestation_days" smallint,
	"facility" text,
	"method" "obgyn"."delivery_method",
	"newborns" jsonb,
	"complications" text,
	"comment" text,
	CONSTRAINT "delivery_gestation_weeks" CHECK ("obgyn"."delivery_outcome"."gestation_weeks" between 0 and 45),
	CONSTRAINT "delivery_gestation_days" CHECK ("obgyn"."delivery_outcome"."gestation_days" is null or ("obgyn"."delivery_outcome"."gestation_weeks" is not null and "obgyn"."delivery_outcome"."gestation_days" between 0 and 6))
);
--> statement-breakpoint
CREATE TABLE "obgyn"."card_details" (
	"card_id" uuid PRIMARY KEY NOT NULL,
	"rh_factor" "obgyn"."rh_factor" NOT NULL
);
--> statement-breakpoint
CREATE TABLE "obgyn"."case_diagnoses" (
	"case_id" uuid PRIMARY KEY NOT NULL,
	"diagnoses" jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "obgyn"."pregnancy_case" (
	"case_id" uuid PRIMARY KEY NOT NULL,
	"case_type" text DEFAULT 'pregnancy' NOT NULL,
	"status" "obgyn"."pregnancy_status" NOT NULL,
	"high_risk" boolean DEFAULT false NOT NULL,
	"previous_cs_count" smallint,
	"reg_date" date,
	"reg_weeks" smallint,
	"reg_days" smallint,
	"fetus_count" integer DEFAULT 1 NOT NULL,
	"chorion_count" integer,
	"reference_gestation" jsonb,
	"outcome_date" date,
	"calculated_lmp_date" date,
	"leave_start" date,
	"leave_end" date,
	"edd" date,
	"tmk_planned_date" date,
	CONSTRAINT "pregnancy_case_type" CHECK ("obgyn"."pregnancy_case"."case_type" = 'pregnancy'),
	CONSTRAINT "pregnancy_case_registration_weeks" CHECK ("obgyn"."pregnancy_case"."reg_weeks" between 0 and 45),
	CONSTRAINT "pregnancy_case_registration_days" CHECK ("obgyn"."pregnancy_case"."reg_days" between 0 and 6),
	CONSTRAINT "pregnancy_case_previous_cs_count" CHECK ("obgyn"."pregnancy_case"."previous_cs_count" >= 0),
	CONSTRAINT "pregnancy_case_fetus_count" CHECK ("obgyn"."pregnancy_case"."fetus_count" >= 1),
	CONSTRAINT "pregnancy_case_chorion_count" CHECK ("obgyn"."pregnancy_case"."chorion_count" between 1 and "obgyn"."pregnancy_case"."fetus_count")
);
--> statement-breakpoint
ALTER TABLE "account" ADD CONSTRAINT "account_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assistant_workspace" ADD CONSTRAINT "assistant_workspace_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assistant_workspace" ADD CONSTRAINT "assistant_workspace_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attachment" ADD CONSTRAINT "attachment_note_id_note_id_fk" FOREIGN KEY ("note_id") REFERENCES "public"."note"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "case_event" ADD CONSTRAINT "case_event_case_id_patient_case_id_fk" FOREIGN KEY ("case_id") REFERENCES "public"."patient_case"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "note" ADD CONSTRAINT "note_card_id_patient_card_id_fk" FOREIGN KEY ("card_id") REFERENCES "public"."patient_card"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "note" ADD CONSTRAINT "note_author_id_user_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "patient_card" ADD CONSTRAINT "patient_card_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "patient_card" ADD CONSTRAINT "patient_card_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "patient_case" ADD CONSTRAINT "patient_case_patient_card_id_patient_card_id_fk" FOREIGN KEY ("patient_card_id") REFERENCES "public"."patient_card"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "person" ADD CONSTRAINT "person_created_by_user_id_user_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "person_change" ADD CONSTRAINT "person_change_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."person"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "person_change" ADD CONSTRAINT "person_change_author_id_user_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "session" ADD CONSTRAINT "session_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workspace" ADD CONSTRAINT "workspace_owner_id_user_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workspace" ADD CONSTRAINT "workspace_clinic_id_clinic_id_fk" FOREIGN KEY ("clinic_id") REFERENCES "public"."clinic"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workspace_seed_import" ADD CONSTRAINT "workspace_seed_import_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workspace_selection" ADD CONSTRAINT "workspace_selection_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workspace_selection" ADD CONSTRAINT "workspace_selection_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "obgyn"."delivery_outcome" ADD CONSTRAINT "delivery_outcome_case_id_pregnancy_case_case_id_fk" FOREIGN KEY ("case_id") REFERENCES "obgyn"."pregnancy_case"("case_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "obgyn"."card_details" ADD CONSTRAINT "card_details_card_id_patient_card_id_fk" FOREIGN KEY ("card_id") REFERENCES "public"."patient_card"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "obgyn"."case_diagnoses" ADD CONSTRAINT "case_diagnoses_case_id_patient_case_id_fk" FOREIGN KEY ("case_id") REFERENCES "public"."patient_case"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "obgyn"."pregnancy_case" ADD CONSTRAINT "pregnancy_case_case_id_case_type_patient_case_id_case_type_fk" FOREIGN KEY ("case_id","case_type") REFERENCES "public"."patient_case"("id","case_type") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "account_user_idx" ON "account" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "assistant_workspace_workspace_idx" ON "assistant_workspace" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "attachment_note_idx" ON "attachment" USING btree ("note_id");--> statement-breakpoint
CREATE INDEX "case_event_case_idx" ON "case_event" USING btree ("case_id");--> statement-breakpoint
CREATE UNIQUE INDEX "case_event_system_type_key" ON "case_event" USING btree ("case_id","event_type") WHERE "case_event"."source" = 'system';--> statement-breakpoint
CREATE UNIQUE INDEX "case_event_school_lesson_key" ON "case_event" USING btree ("case_id","event_type") WHERE "case_event"."event_type" in ('school_lesson_1', 'school_lesson_2', 'school_lesson_3', 'school_lesson_4', 'school_lesson_5');--> statement-breakpoint
CREATE INDEX "note_card_idx" ON "note" USING btree ("card_id");--> statement-breakpoint
CREATE INDEX "patient_card_person_idx" ON "patient_card" USING btree ("person_id");--> statement-breakpoint
CREATE INDEX "patient_case_card_idx" ON "patient_case" USING btree ("patient_card_id");--> statement-breakpoint
CREATE INDEX "person_birth_date_idx" ON "person" USING btree ("birth_date");--> statement-breakpoint
CREATE INDEX "person_change_person_idx" ON "person_change" USING btree ("person_id","created_at");--> statement-breakpoint
CREATE INDEX "reference_entry_catalog_idx" ON "reference_entry" USING btree ("catalog","sort_order");--> statement-breakpoint
CREATE INDEX "session_user_idx" ON "session" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "one_registry_admin" ON "user" USING btree ("is_registry_admin") WHERE "user"."is_registry_admin";--> statement-breakpoint
CREATE INDEX "verification_identifier_idx" ON "verification" USING btree ("identifier");--> statement-breakpoint
CREATE INDEX "workspace_owner_idx" ON "workspace" USING btree ("owner_id");--> statement-breakpoint
CREATE INDEX "workspace_selection_workspace_idx" ON "workspace_selection" USING btree ("workspace_id");--> statement-breakpoint
CREATE FUNCTION "queue_attachment_cleanup"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' OR OLD.storage_key IS DISTINCT FROM NEW.storage_key THEN
    INSERT INTO attachment_cleanup (storage_key) VALUES (OLD.storage_key)
    ON CONFLICT (storage_key) DO UPDATE SET "after" = now();
  END IF;
  RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER "attachment_queue_cleanup" AFTER DELETE OR UPDATE OF "storage_key" ON "attachment"
  FOR EACH ROW EXECUTE FUNCTION "queue_attachment_cleanup"();
