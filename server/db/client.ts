import { db as hub, schema } from '@nuxthub/db'
import { drizzle } from 'drizzle-orm/postgres-js'
import type { Sql } from 'postgres'

// Drizzle sends parameterised queries as unnamed statements: each one waits a round trip for the
// server to describe its parameters, so queries issued together still run one after another.
// Named statements are described once per connection and then pipeline. Needs a direct connection
// or a session-mode pooler; a transaction-mode pooler (PgBouncer, Supavisor :6543) cannot keep them.
function prepared(sql: Sql): Sql {
	return new Proxy(sql, {
		get(target, key, receiver) {
			if (key === 'unsafe') return (query: string, params?: never[], options?: object) => target.unsafe(query, params, { ...options, prepare: true })
			if (key === 'begin') {
				return (...args: unknown[]) => {
					const run = args.pop() as (tx: Sql) => unknown
					return Reflect.apply(target.begin, target, [...args, (tx: Sql) => run(prepared(tx))])
				}
			}
			return Reflect.get(target, key, receiver)
		},
	})
}

const client: unknown = hub.$client
const postgresJs = typeof client === 'function' && 'unsafe' in client && 'begin' in client

// Local development without DATABASE_URL uses PGlite, which runs in-process and needs none of this.
export const db: typeof hub = postgresJs ? drizzle({ client: prepared(client as Sql), schema }) as unknown as typeof hub : hub
