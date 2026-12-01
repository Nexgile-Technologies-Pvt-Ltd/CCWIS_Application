ALTER TABLE "person"."education_record" ADD COLUMN "school_code" text;--> statement-breakpoint
ALTER TABLE "person"."education_record" ADD COLUMN "enrolled_on" date;--> statement-breakpoint
ALTER TABLE "person"."education_record" ADD COLUMN "enrollment_delay" text;--> statement-breakpoint
ALTER TABLE "person"."education_record" ADD COLUMN "education_program" text;--> statement-breakpoint
ALTER TABLE "person"."education_record" ADD COLUMN "school_setting" text;--> statement-breakpoint
ALTER TABLE "person"."education_record" ADD COLUMN "transportation" text;--> statement-breakpoint
ALTER TABLE "person"."education_record" ADD COLUMN "exit_reason" text;--> statement-breakpoint
ALTER TABLE "person"."education_record" ADD COLUMN "sasid" text;--> statement-breakpoint
ALTER TABLE "person"."education_record" ADD COLUMN "no_new_enrollment" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "person"."education_record" ADD COLUMN "contact_name" text;--> statement-breakpoint
ALTER TABLE "person"."education_record" ADD COLUMN "office_phone" text;--> statement-breakpoint
ALTER TABLE "person"."education_record" ADD COLUMN "office_phone_ext" text;--> statement-breakpoint
ALTER TABLE "person"."education_record" ADD COLUMN "school_schedule" text;--> statement-breakpoint
ALTER TABLE "person"."education_record" ADD COLUMN "school_adjustment" text;--> statement-breakpoint
ALTER TABLE "person"."education_record" ADD COLUMN "days_absent" integer;--> statement-breakpoint
ALTER TABLE "person"."education_record" ADD COLUMN "absence_status" text;--> statement-breakpoint
ALTER TABLE "person"."education_record" ADD COLUMN "extracurricular" text;--> statement-breakpoint
ALTER TABLE "person"."education_record" ADD COLUMN "disciplinary_action" text;--> statement-breakpoint
ALTER TABLE "person"."education_record" ADD COLUMN "summer_school" text;--> statement-breakpoint
ALTER TABLE "person"."education_record" ADD COLUMN "current_grade" text;--> statement-breakpoint
ALTER TABLE "person"."education_record" ADD COLUMN "special_education" text;--> statement-breakpoint
ALTER TABLE "person"."education_record" ADD COLUMN "iep_start_on" date;--> statement-breakpoint
ALTER TABLE "person"."education_record" ADD COLUMN "ifsp_start_on" date;--> statement-breakpoint
ALTER TABLE "person"."education_record" ADD COLUMN "address_line1" text;--> statement-breakpoint
ALTER TABLE "person"."education_record" ADD COLUMN "address_line2" text;--> statement-breakpoint
ALTER TABLE "person"."education_record" ADD COLUMN "city" text;--> statement-breakpoint
ALTER TABLE "person"."education_record" ADD COLUMN "state" text;--> statement-breakpoint
ALTER TABLE "person"."education_record" ADD COLUMN "county" text;--> statement-breakpoint
ALTER TABLE "person"."education_record" ADD COLUMN "postal_code" text;--> statement-breakpoint
ALTER TABLE "person"."education_record" ADD COLUMN "attendance_history" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "person"."education_record" ADD COLUMN "best_interest" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "person"."education_record" ADD COLUMN "alerts" jsonb DEFAULT '[]'::jsonb NOT NULL;