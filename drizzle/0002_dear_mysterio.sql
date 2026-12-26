CREATE TABLE "groceries" (
	"person_id" uuid NOT NULL,
	"key" text NOT NULL,
	"name" text,
	"got" boolean DEFAULT false NOT NULL,
	"plan_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "groceries_person_id_key_pk" PRIMARY KEY("person_id","key")
);
--> statement-breakpoint
CREATE TABLE "plans" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"person_id" uuid NOT NULL,
	"date" date NOT NULL,
	"meal" text NOT NULL,
	"name" text NOT NULL,
	"brand" text,
	"ref" text,
	"amount" jsonb NOT NULL,
	"food" jsonb NOT NULL,
	"zero" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "entries" ADD COLUMN "plan_id" uuid;--> statement-breakpoint
ALTER TABLE "groceries" ADD CONSTRAINT "groceries_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "plans" ADD CONSTRAINT "plans_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "plans_day" ON "plans" USING btree ("person_id","date");--> statement-breakpoint
CREATE INDEX "entries_plan" ON "entries" USING btree ("plan_id") WHERE plan_id is not null;