import {boolean, date, index, integer, jsonb, pgTable, primaryKey, smallint, text, timestamp, unique, uniqueIndex, uuid} from "drizzle-orm/pg-core";
import {relations, sql} from "drizzle-orm";
import type { Mode } from "../../shared/game";
import type { Match } from "../utils/game/match";
import type { EventType } from "../utils/game/telemetry";
import type { Settings } from "../../shared/settings";

const createdUpdatedAtColumns = {
	createdAt: timestamp({ withTimezone: true }).defaultNow().notNull(),
	updatedAt: timestamp({ withTimezone: true })
		.defaultNow()
		.$onUpdate(() => new Date())
		.notNull(),
}

// Tables

export const user = pgTable("user", {
	id: text().primaryKey().notNull(),
	username: text().notNull(),
	email: text().unique(),
	emailVerified: boolean().default(false).notNull(),
	avatarUrl: text(),
	role: text({ enum: ["user", "moderator", "admin"] })
		.default("user")
		.$defaultFn(() => "user")
		.notNull(),
	banned: boolean().notNull().default(false).$defaultFn(() => false),
	banReason: text(),
	banExpires: timestamp(),
	/** Answer to "which similar games have you played?", asked once; null until answered. */
	similarGames: text().array(),

	...createdUpdatedAtColumns
});

export const file = pgTable("file", {
	id: uuid().primaryKey().defaultRandom(),
	ownerId: text().references(() => user.id, { onDelete: "set null", onUpdate: "cascade" }),
	blobPath: text().notNull(),
	fileName: text(),

	...createdUpdatedAtColumns
});

export const accountCredential = pgTable("account_credential", {
	userId: text().primaryKey().references(() => user.id, { onDelete: "cascade" }),
	digest: text().notNull().unique(),
	...createdUpdatedAtColumns
})

export const activeSession = pgTable("active_session", {
	userId: text().primaryKey().references(() => user.id, { onDelete: "cascade" }),
	id: uuid().notNull().unique(),
	expiresAt: timestamp({ withTimezone: true }).notNull(),
	controllerId: uuid(),
	seenAt: timestamp({ withTimezone: true }),
})

export const room = pgTable("room", {
	id: uuid().primaryKey().defaultRandom(),
	code: text().notNull(),
	mode: text().$type<Mode>().notNull(),
	hostId: text().references(() => user.id),
	status: text({ enum: ["lobby", "playing", "expired"] }).notNull().default("lobby"),
	revision: integer().notNull().default(0),
	gameId: uuid(),
	expiresAt: timestamp({ withTimezone: true }),
}, t => [uniqueIndex("live_code").on(t.code).where(sql`${t.status} <> 'expired'`)])

export const roomMember = pgTable("room_member", {
	roomId: uuid().notNull().references(() => room.id),
	userId: text().primaryKey().references(() => user.id),
	seat: integer().notNull(),
	ready: boolean().notNull().default(false),
	joinedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
}, t => [unique().on(t.roomId, t.seat)])

export const game = pgTable("game", {
	id: uuid().primaryKey().defaultRandom(),
	roomId: uuid().notNull().references(() => room.id),
	mode: text().$type<Mode>().notNull(),
	status: text({ enum: ["playing", "finished", "abandoned"] }).notNull().default("playing"),
	revision: integer().notNull().default(1),
	state: jsonb().$type<Match>().notNull(),
	startedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
	endedAt: timestamp({ withTimezone: true }),
	outcome: text(),
	endReason: text(),
	/** The settings version the match started on; null before settings existed or while none were saved. */
	settingsVersion: integer(),
}, t => [uniqueIndex("unfinished_game").on(t.roomId).where(sql`${t.endedAt} is null`)])

export const gamePlayer = pgTable("game_player", {
	gameId: uuid().notNull().references(() => game.id),
	userId: text().notNull().references(() => user.id),
	seat: integer().notNull(),
}, t => [primaryKey({ columns: [t.gameId, t.userId] }), unique().on(t.gameId, t.seat)])

export const receipt = pgTable("receipt", {
	userId: text().notNull().references(() => user.id),
	actionId: uuid().notNull(),
	roomId: uuid().notNull().references(() => room.id),
	fingerprint: text().notNull(),
}, t => [primaryKey({ columns: [t.userId, t.actionId] })])

/** Game settings, one row per saved version; the highest version is current. */
export const settings = pgTable("settings", {
	version: integer().primaryKey().generatedAlwaysAsIdentity(),
	values: jsonb().$type<Settings>().notNull(),
	authorId: text().references(() => user.id, { onDelete: "set null" }),
	createdAt: timestamp({ withTimezone: true }).defaultNow().notNull(),
})

// Telemetry

/** A match's timeline: one row per thing that happened, keyed by the game revision that recorded it. */
export const gameEvent = pgTable("game_event", {
	gameId: uuid().notNull().references(() => game.id, { onDelete: "cascade" }),
	revision: integer().notNull(),
	index: smallint().notNull(),
	at: timestamp({ withTimezone: true }).notNull(),
	/** Match time in ms at this event, pauses excluded; durations are differences. Null for matches started before it was tracked. */
	active: integer(),
	seat: smallint(),
	type: text().$type<EventType>().notNull(),
	data: jsonb().$type<Record<string, unknown>>().notNull(),
}, t => [primaryKey({ columns: [t.gameId, t.revision, t.index] }), index("game_event_type").on(t.type, t.at)])

/** The days (UTC) on which an account opened the game: daily active players. */
export const userDay = pgTable("user_day", {
	userId: text().notNull().references(() => user.id, { onDelete: "cascade" }),
	day: date({ mode: "string" }).notNull(),
}, t => [primaryKey({ columns: [t.userId, t.day] }), index("user_day_day").on(t.day)])

/** End-of-match feedback, one per player per match. Ratings 1–5, all optional. */
export const feedback = pgTable("feedback", {
	gameId: uuid().notNull().references(() => game.id, { onDelete: "cascade" }),
	userId: text().notNull().references(() => user.id, { onDelete: "cascade" }),
	fun: smallint(),
	difficulty: smallint(),
	clues: smallint(),
	guessing: smallint(),
	pace: smallint(),
	effects: smallint(),
	/** Abandoned matches: what went wrong. */
	problems: text().array(),
	comment: text(),
	...createdUpdatedAtColumns,
}, t => [primaryKey({ columns: [t.gameId, t.userId] })])

// Relations

export const userRelations = relations(user, ({ many }) => ({
	files: many(file),
}))

export const fileRelations = relations(file, ({ one }) => ({
	owner: one(user, {
		fields: [file.ownerId],
		references: [user.id],
	})
}))
