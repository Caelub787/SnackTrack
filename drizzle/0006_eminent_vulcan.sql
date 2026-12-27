CREATE TABLE "health_links" (
	"person_id" uuid PRIMARY KEY NOT NULL,
	"refresh_token" text NOT NULL,
	"scopes" jsonb NOT NULL,
	"ended" boolean DEFAULT false NOT NULL,
	"connected_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "health_links" ADD CONSTRAINT "health_links_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;