ALTER TABLE "person"."education_record" ADD COLUMN "enrollment" text;--> statement-breakpoint
ALTER TABLE "person"."education_record" ADD COLUMN "level" text;--> statement-breakpoint
ALTER TABLE "person"."health_record" ADD COLUMN "afcars_condition" text;--> statement-breakpoint
ALTER TABLE "person"."person" ADD COLUMN "prior_adoption" text;--> statement-breakpoint
ALTER TABLE "person"."person" ADD COLUMN "prior_adoption_on" date;--> statement-breakpoint
ALTER TABLE "person"."person" ADD COLUMN "prior_adoption_intercountry" boolean;--> statement-breakpoint
ALTER TABLE "person"."person" ADD COLUMN "prior_guardianship" text;--> statement-breakpoint
ALTER TABLE "person"."person" ADD COLUMN "prior_guardianship_on" date;