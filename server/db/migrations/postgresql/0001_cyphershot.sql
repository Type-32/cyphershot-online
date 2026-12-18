CREATE TABLE "account_credential" (
	"userId" text PRIMARY KEY NOT NULL,
	"digest" text NOT NULL,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "account_credential_digest_unique" UNIQUE("digest")
);
--> statement-breakpoint
CREATE TABLE "active_session" (
	"userId" text PRIMARY KEY NOT NULL,
	"id" uuid NOT NULL,
	"expiresAt" timestamp with time zone NOT NULL,
	"controllerId" uuid,
	"seenAt" timestamp with time zone,
	CONSTRAINT "active_session_id_unique" UNIQUE("id")
);
--> statement-breakpoint
CREATE TABLE "game" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"roomId" uuid NOT NULL,
	"mode" text NOT NULL,
	"status" text DEFAULT 'playing' NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	"state" jsonb NOT NULL,
	"startedAt" timestamp with time zone DEFAULT now() NOT NULL,
	"endedAt" timestamp with time zone,
	"outcome" text,
	"endReason" text
);
--> statement-breakpoint
CREATE TABLE "game_player" (
	"gameId" uuid NOT NULL,
	"userId" text NOT NULL,
	"seat" integer NOT NULL,
	CONSTRAINT "game_player_gameId_userId_pk" PRIMARY KEY("gameId","userId"),
	CONSTRAINT "game_player_gameId_seat_unique" UNIQUE("gameId","seat")
);
--> statement-breakpoint
CREATE TABLE "receipt" (
	"userId" text NOT NULL,
	"actionId" uuid NOT NULL,
	"roomId" uuid NOT NULL,
	"fingerprint" text NOT NULL,
	CONSTRAINT "receipt_userId_actionId_pk" PRIMARY KEY("userId","actionId")
);
--> statement-breakpoint
CREATE TABLE "room" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" text NOT NULL,
	"mode" text NOT NULL,
	"hostId" text,
	"status" text DEFAULT 'lobby' NOT NULL,
	"revision" integer DEFAULT 0 NOT NULL,
	"gameId" uuid,
	"expiresAt" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "room_member" (
	"roomId" uuid NOT NULL,
	"userId" text PRIMARY KEY NOT NULL,
	"seat" integer NOT NULL,
	"ready" boolean DEFAULT false NOT NULL,
	"joinedAt" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "room_member_roomId_seat_unique" UNIQUE("roomId","seat")
);
--> statement-breakpoint
ALTER TABLE "user" ALTER COLUMN "email" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "account_credential" ADD CONSTRAINT "account_credential_userId_user_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "active_session" ADD CONSTRAINT "active_session_userId_user_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "game" ADD CONSTRAINT "game_roomId_room_id_fk" FOREIGN KEY ("roomId") REFERENCES "public"."room"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "game_player" ADD CONSTRAINT "game_player_gameId_game_id_fk" FOREIGN KEY ("gameId") REFERENCES "public"."game"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "game_player" ADD CONSTRAINT "game_player_userId_user_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "receipt" ADD CONSTRAINT "receipt_userId_user_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "receipt" ADD CONSTRAINT "receipt_roomId_room_id_fk" FOREIGN KEY ("roomId") REFERENCES "public"."room"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "room" ADD CONSTRAINT "room_hostId_user_id_fk" FOREIGN KEY ("hostId") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "room_member" ADD CONSTRAINT "room_member_roomId_room_id_fk" FOREIGN KEY ("roomId") REFERENCES "public"."room"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "room_member" ADD CONSTRAINT "room_member_userId_user_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "unfinished_game" ON "game" USING btree ("roomId") WHERE "game"."endedAt" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "live_code" ON "room" USING btree ("code") WHERE "room"."status" <> 'expired';