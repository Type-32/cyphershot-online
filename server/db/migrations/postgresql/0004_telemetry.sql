CREATE TABLE "feedback" (
	"gameId" uuid NOT NULL,
	"userId" text NOT NULL,
	"fun" smallint,
	"difficulty" smallint,
	"clues" smallint,
	"guessing" smallint,
	"pace" smallint,
	"effects" smallint,
	"problems" text[],
	"comment" text,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "feedback_gameId_userId_pk" PRIMARY KEY("gameId","userId")
);
--> statement-breakpoint
CREATE TABLE "game_event" (
	"gameId" uuid NOT NULL,
	"revision" integer NOT NULL,
	"index" smallint NOT NULL,
	"at" timestamp with time zone NOT NULL,
	"active" integer,
	"seat" smallint,
	"type" text NOT NULL,
	"data" jsonb NOT NULL,
	CONSTRAINT "game_event_gameId_revision_index_pk" PRIMARY KEY("gameId","revision","index")
);
--> statement-breakpoint
CREATE TABLE "user_day" (
	"userId" text NOT NULL,
	"day" date NOT NULL,
	CONSTRAINT "user_day_userId_day_pk" PRIMARY KEY("userId","day")
);
--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "similarGames" text[];--> statement-breakpoint
ALTER TABLE "feedback" ADD CONSTRAINT "feedback_gameId_game_id_fk" FOREIGN KEY ("gameId") REFERENCES "public"."game"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "feedback" ADD CONSTRAINT "feedback_userId_user_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "game_event" ADD CONSTRAINT "game_event_gameId_game_id_fk" FOREIGN KEY ("gameId") REFERENCES "public"."game"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_day" ADD CONSTRAINT "user_day_userId_user_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "game_event_type" ON "game_event" USING btree ("type","at");--> statement-breakpoint
CREATE INDEX "user_day_day" ON "user_day" USING btree ("day");