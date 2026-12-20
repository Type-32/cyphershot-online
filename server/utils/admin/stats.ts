import { sql } from 'drizzle-orm'
import type { RequestEvent } from 'nuxt/server'
import type { Overview, WordStats, FeedbackStats } from '../../../shared/admin'
import { ratings } from '../../../shared/feedback'
import { db } from '../../db/client'
import { rangeStart, readRange, staff, today } from './staff'

const words = (clue: string) => clue.toLowerCase().match(/\p{L}[\p{L}\p{M}]*/gu) ?? []

/** Players (active and new per day, SteamDB-style), matches per day, and the range's headline numbers. */
export async function overview(event: RequestEvent): Promise<Overview> {
	await staff(event)
	const from = rangeStart(readRange(event))
	const since = sql`(${from})::timestamp at time zone 'utc'`
	const [days, [summary], [peak]] = await Promise.all([
		db.execute<Overview['days'][number]>(sql`
			with days as (select generate_series(${from}, ${today}, interval '1 day')::date as day),
			active as (select day, count(*)::int as n from user_day where day >= ${from} group by day),
			joined as (select ("createdAt" at time zone 'utc')::date as day, count(*)::int as n from "user" group by 1),
			played as (
				select ("startedAt" at time zone 'utc')::date as day,
					count(*) filter (where status = 'finished')::int as finished,
					count(*) filter (where status = 'abandoned')::int as abandoned
				from game group by 1
			)
			select days.day::text as day, coalesce(active.n, 0) as active, coalesce(joined.n, 0) as "new",
				coalesce(played.finished, 0) as finished, coalesce(played.abandoned, 0) as abandoned
			from days left join active using (day) left join joined using (day) left join played using (day)
			order by days.day`),
		db.execute<Omit<Overview, 'days' | 'peak'>>(sql`
			select
				(select count(*)::int from "user") as players,
				(select percentile_cont(0.5) within group (order by active)::float from game_event where type = 'finished' and at >= ${since}) as "medianMs",
				(select avg((data->>'hit')::boolean::int)::float from game_event where type = 'shot' and at >= ${since}) as "hitRate",
				(select count(*)::int from feedback where "createdAt" >= ${since}) as letters,
				(select json_build_object(${sql.join(ratings.map(name => sql`${name}::text, avg(${sql.identifier(name)})::float`), sql`, `)})
					from feedback where "createdAt" >= ${since}) as ratings`),
		db.execute<NonNullable<Overview['peak']>>(sql`select day::text as day, count(*)::int as active from user_day group by day order by active desc, day desc limit 1`),
	])
	return { ...summary!, days: [...days], peak: peak ?? null }
}

/** Hit rate and miss distance per card pair and per clue length; the most used clue words. */
export async function wordStats(event: RequestEvent): Promise<WordStats> {
	await staff(event)
	const from = rangeStart(readRange(event))
	const since = sql`(${from})::timestamp at time zone 'utc'`
	const shots = await db.execute<{ clue: string | null, hit: boolean, off: number | null, x: [string, string], y: [string, string] }>(sql`
		select e.data->>'clue' as clue, (e.data->>'hit')::boolean as hit, (e.data->>'off')::int as off, a.axes->'x' as x, a.axes->'y' as y
		from game_event e
		cross join lateral (
			select s.data->'axes' as axes from game_event s
			where s."gameId" = e."gameId" and s.type in ('started', 'redrawn') order by s.revision desc, s.index desc limit 1
		) a
		where e.type = 'shot' and e.at >= ${since}`)
	type Tally = { shots: number, hits: number, off: number }
	const tally = <K>(map: Map<K, Tally>, key: K, hit: boolean, off: number | null) => {
		const t = map.get(key) ?? { shots: 0, hits: 0, off: 0 }
		t.shots++
		if (hit) t.hits++
		t.off += off ?? 0
		map.set(key, t)
	}
	const pairs = new Map<string, Tally>()
	const lengths = new Map<number, Tally>()
	const vocabulary = new Map<string, Tally>()
	for (const shot of shots) {
		tally(pairs, `${shot.x.join('–')} × ${shot.y.join('–')}`, shot.hit, shot.off)
		const list = shot.clue ? words(shot.clue) : []
		tally(lengths, list.length, shot.hit, shot.off)
		for (const word of new Set(list)) tally(vocabulary, word, shot.hit, shot.off)
	}
	const rows = <K>(map: Map<K, Tally>) => [...map].map(([key, t]) => ({ key, shots: t.shots, hitRate: t.hits / t.shots, avgOff: t.off / t.shots }))
	return {
		shots: shots.length,
		pairs: rows(pairs).sort((a, b) => b.shots - a.shots),
		lengths: rows(lengths).sort((a, b) => a.key - b.key),
		words: rows(vocabulary).sort((a, b) => b.shots - a.shots).slice(0, 40),
	}
}

/** Ratings (averages and spread), what went wrong, similar games, and the latest comments. */
export async function feedbackStats(event: RequestEvent): Promise<FeedbackStats> {
	await staff(event)
	const from = rangeStart(readRange(event))
	const since = sql`(${from})::timestamp at time zone 'utc'`
	const [spread, problems, similar, comments] = await Promise.all([
		db.execute<{ name: string, value: number, count: number }>(sql`
			select name, value, count(*)::int as count
			from feedback, lateral (values ${sql.join(ratings.map(name => sql`(${name}::text, ${sql.identifier(name)})`), sql`, `)}) as r(name, value)
			where value is not null and "createdAt" >= ${since} group by name, value`),
		db.execute<{ key: string, count: number }>(sql`select unnest(problems) as key, count(*)::int as count from feedback where "createdAt" >= ${since} group by 1 order by 2 desc`),
		db.execute<{ key: string, count: number }>(sql`select unnest("similarGames") as key, count(*)::int as count from "user" group by 1 order by 2 desc`),
		db.execute<FeedbackStats['comments'][number]>(sql`
			select f."gameId", u.username, g.mode, g.status, f.fun, f.comment, f."createdAt"
			from feedback f join "user" u on u.id = f."userId" join game g on g.id = f."gameId"
			where f.comment is not null and f."createdAt" >= ${since} order by f."createdAt" desc limit 100`),
	])
	const [answered] = await db.execute<{ count: number }>(sql`select count(*)::int as count from "user" where "similarGames" is not null`)
	return {
		ratings: ratings.map((name) => {
			const counts = [1, 2, 3, 4, 5].map(value => spread.find(row => row.name === name && row.value === value)?.count ?? 0)
			const total = counts.reduce((sum, n) => sum + n, 0)
			return { name, counts, total, average: total ? counts.reduce((sum, n, i) => sum + n * (i + 1), 0) / total : null }
		}),
		problems: [...problems],
		similar: [...similar],
		answered: answered?.count ?? 0,
		comments: [...comments],
	}
}
