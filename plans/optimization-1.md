# Optimization 1: latency to a distant database

**Problem:** the app server talks to PostgreSQL in Tokyo. One query takes 210–280 ms and a new connection about 1.4 s. Clicks, refreshes and the sign-in page are slow, and a fresh session sometimes seems lost after signing up.

**Goal:** make every player action cost as few database round trips as possible, never make one player's requests wait for each other, and make the cheap lobby and setup clicks feel instant.

## 1. Measurements

Simulated with a TCP proxy that adds 110 ms each way in front of a local PostgreSQL (222 ms per query, the same as Tokyo from here).

| Operation | Before | Cause |
| --- | --- | --- |
| Accept the cards | ~13 sequential queries | Session lock, presence write, receipt lookup, room lookup, lock, roster, game, players, write, receipt, commit, each awaited |
| Room or match read (every poll and live update) | ~10 sequential queries, inside a transaction with locks | Reads take the same locks as writes |
| Page refresh | ~35 queries | Profile, controller claim, current room, room again, match, socket handshake, each with its own transaction |
| `/signin` with a cookie | 3.6 s | Server-side profile check: a locked transaction for a read |
| Signup | 2.5 s | Unchanged by this plan (rare, one transaction) |

Two problems beyond query count:

- **Per-player serialisation.** Every request locks the player's session row (`FOR UPDATE`) and user row. A profile check, a poll and a click from the same player queue behind each other, so one slow request stalls the others. This is the "stuck on a button" and the slow sign-in page.
- **The clock.** Every 2 s it locks every room with a running match, for about 2 s at this latency, so clicks queue behind it too.
- **Stray session cookies.** A request without a session cookie gets an empty session cookie in its response. If such a response lands after a sign-in response, it can replace the new session, so a fresh signup appears logged out after a refresh.

## 2. Changes

### Hosting (no code)

Run the app server next to the database: in production, host Nitro in the same region as PostgreSQL (Tokyo). For development on another continent, use a local PostgreSQL. Nothing below replaces this; it only makes the remaining distance cheap.

### Server

0. **Prepared statements.** Drizzle sends each parameterised query as an unnamed statement, which costs a describe round trip and blocks the queries behind it, so "pipelined" queries still ran one after another (measured: three parameterised queries in a transaction took 1.34 s instead of 0.67 s). `server/db/client.ts` wraps the connection so every query is a named statement: described once per connection, then pipelined. This needs a direct connection or a session-mode pooler; a transaction-mode pooler (PgBouncer, Supavisor port 6543) cannot keep prepared statements.
1. **Lock-free session check.** One query reads the session and the account's ban state together, without row locks. Credential, rotation and moderation operations keep their locking transaction. A logout or rotation that commits while a game command runs takes effect on the next request, which is the same outcome as the command arriving a moment earlier.
2. **No session cookie on anonymous requests.** Read the session only when the session cookie exists; otherwise answer `SESSION_EXPIRED` without writing a cookie.
3. **Presence write off the critical path.** `active_session.seenAt` stays in PostgreSQL, because the deployment (Vercel) answers one room from several server instances. The write is one statement sent together with the session check, so it adds no round trip and holds no lock across the request. The player making a request counts as present in that request. A server instance that starts while another one is serving (a heartbeat in the last 15 s) skips the outage recovery, so a cold start no longer pauses every match. *(Presence was first moved into server memory; with several instances each one only knew the players it had answered itself, and the other side kept appearing disconnected. Migration 0002 dropped the column, 0003 restores it.)*
4. **Pipelined reads.** A room or match read sends its queries together (room and match, roster, players, session) and waits once. It takes no locks. If the read finds a deadline due or presence that changes the match, it falls back to the locked path.
5. **Pipelined commands.** A command checks the session while its transaction begins, then in one pipelined group locks the room (with its match), loads the roster, players and the duplicate-action receipt, and in a second group writes the match, the receipt and re-reads the roster. About 4 round trips instead of 13.
6. **One read for everything.** Room reads include the current or latest match, so a client never needs a second request after a room update.
7. **Start-up in one request.** `POST /start` claims control (one statement) and returns the current room with its match, both in one round trip. It replaces `POST /controller`.
8. **Quiet clock.** The clock simulates each running match in memory and locks only rooms where something is actually due (a deadline, a presence change, a ban).

### Client

9. **Pinia Colada for room state.** One cached query per account (`['room']`, a player is in one room at most) shared by `/play` and `/room/CODE`. Live notices and polling refetch it; Colada collapses bursts into one request. Responses older than the cached revision are dropped.
10. **Optimistic clicks.** Ready, taking a seat, accepting the cards and voting update the screen immediately and undo themselves if the server refuses, then refetch. Shots, clues, scores and round changes still wait for the server.
11. **No profile check on every navigation.** The middleware checks the session once per page load. A revoked session is still caught by the next API request and the lock screen.

## 3. Targets at 222 ms per query

| Operation | Before | Target |
| --- | --- | --- |
| Ready, accept, seat, vote (on screen) | ~3 s | Instant, confirmed in ~1 s |
| Fire, clue, plant (confirmed) | ~3 s | ~1 s |
| Room or match read | ~2.2 s | ~0.25 s |
| Refresh of `/room/CODE` | ~8 s | ~1 s |
| `/signin` with a cookie | 3.6 s | ~0.3 s |

### Measured after the change (same proxy, warm connections)

| Operation | After |
| --- | --- |
| Room or match read, `users/me`, `/start` | 225 ms (one round trip) |
| Accept, clue, fire, quit, start match | ~0.9 s (four round trips) |
| Accept and ready on screen (optimistic) | ~30 ms |
| `/signin` with a cookie (server-rendered) | 0.31 s |
| Refresh of `/room/CODE` mid-match, to board on screen | 0.93 s |
| Four players pressing Ready at the same moment | last one ~2–4 s: commands on one room queue on its lock; each sees its own instantly |

The first use of each query on a new connection still pays one extra round trip.

## 4. Checks

- Existing rules, match and room tests; room tests extended for pipelined reads and the locked fallback.
- The latency proxy: time each operation in the table after the change.
- Two browser sessions through the proxy: signup, refresh stays signed in, Co-op round, Classic accept and fire, pause and resume.
