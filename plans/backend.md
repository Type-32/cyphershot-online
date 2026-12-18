# CypherShot backend implementation plan

**Scope:** private online matches, one player per device, four-player Classic and two-player Co-op. Players create an account without email or a password and can resume a match on another device using their account string.

**Agreed interruption policy:** a confirmed quit ends the match immediately without a winner. An unexpected disconnect reserves the seat for up to **120 seconds**. The remaining connected players can unanimously end the match early. In either case, keep the remaining players together in the lobby. Never award a forfeit win or count an abandoned game as completed.

Classic follows *Mindreading Social Game – Cypher Shot*. Co-op is a proposed adaptation for playtesting. A draw after a tied fourth round, inactivity thresholds and hosting choices below are proposed defaults, not tabletop rules.

## 1. Architecture and ownership

Use the existing Nuxt 4 application, Nitro routes, Zod, `nuxt-auth-utils`, NuxtHub PostgreSQL and Drizzle. Start with one persistent Nitro instance that supports WebSockets. Confirm that the deployment target supports upgrades, server timers and database transactions before committing to it. HTTP polling must work without WebSockets.

| Boundary | Responsibility |
| --- | --- |
| `shared/` | Static deck, coordinate conversion, public view types, command schemas and error codes. |
| `server/utils/core/` | Credentials, sessions, authorization and public profile fields. |
| `server/utils/game/` | Framework-independent TypeScript rules, shot resolution, transitions and per-player views. Keep complete game state types server-only. |
| `server/api/v1/` | Authenticate, validate, apply commands transactionally and return only authorized data. |
| `server/routes/ws.ts` | Authenticated presence and revision notifications, not game commands or private state. |
| `server/db/` | Schema, constraints and migrations. PostgreSQL is authoritative across refreshes and restarts. |

Do not introduce bots, matchmaking, spectators, rankings or a separate game service. Presence and revocation are shared through PostgreSQL, so several instances (for example serverless functions) can answer for one room. Update delivery over the WebSocket is per instance: where no instance holds the sockets, clients fall back to polling.

## 2. Account strings and device handoff

1. **Sign up.** Generate 24 uniformly random Crockford Base32 characters (120 bits) with a cryptographic RNG. Display six groups of four separated by hyphens. Create an internal ID, editable display name, credential and active session in one transaction. Show the string once in a `Cache-Control: no-store` response and prompt the player to save it.
2. **Sign in.** Accept the string in a POST body over HTTPS. Ignore spaces and hyphens, uppercase, then validate the alphabet and length. Look up an indexed HMAC-SHA-256 digest using a dedicated server secret. Rate-limit signup and login; return the same invalid-credential error for malformed and unknown strings.
3. **Transfer control.** Replace the account's single active session atomically. Issue a fresh, sealed HttpOnly, Secure, SameSite cookie with a renewable 30-day lifetime. Revoke the old connection and reject its subsequent reads and commands. Restore membership by internal account ID, not by device or socket ID. A handoff is not a quit.
4. **Log out or rotate.** Logout revokes only the calling session and clears its cookie. During play, treat logout as a disconnect unless the player confirmed a quit. Rotation requires an active session and explicit confirmation; replace the digest and session, invalidate the old string and show the new one once. Without the string or an active session there is no self-service recovery.

Keep credentials separate from `user`. Never put strings or digests in profile responses, URLs, logs, analytics, game data or client persistence. Protect cookie-authenticated mutations against CSRF and check the WebSocket origin. Check the current session and ban status on every protected request, including reconnects. Only one connection controls a seat; a new controller supersedes the previous one. Reject commands from stale controllers and ignore late disconnect events from them.

### Repository cutover

- Replace `server/api/v1/auth/logto.get.ts` and the OAuth onboarding in `app/pages/signin.vue`. Remove unused OAuth settings. Preserve existing internal user IDs, roles, bans and file ownership. Allow absent email; do not invent placeholder addresses.
- Update `shared/types/auth.d.ts`, `shared/utils/roles.ts`, `server/utils/core/useServerAuth.ts` and `server/plugins/authorization-resolver.ts` to use the same revocation-aware session check. A valid sealed cookie alone is insufficient. Do not require email verification for string accounts.
- Update `app/composables/core/useAuthSession.ts`, `useMe.ts`, middleware and profile endpoints. Use explicit profile field allowlists and Zod schemas rather than accepting database insert types. Players cannot edit credentials, roles or bans via profile updates.
- Before disabling Logto, check for existing accounts. If any exist, provide an authenticated, one-time credential enrollment path for those users before cutover. Never link a new string to an old account by display name.

## 3. Persistence and room lifecycle

Extend `server/db/schema.ts` and generate reviewed PostgreSQL migrations. Automatic migrations are disabled in `nuxt.config.ts`; apply migrations explicitly before deploying code that requires them.

| Record | Data and invariants |
| --- | --- |
| `user` | Existing internal ID, display name, optional email, role and moderation fields. |
| `account_credential` | One row per user, unique credential digest, creation and rotation timestamps. |
| `active_session` | User ID primary key, unique random session ID, expiry and current controller identity. |
| `room` | ID, unique active invite code, host, mode, status, revision and expiry. |
| `room_member` | Current room, user, seat, ready flag and join time. Unique user across active memberships; unique seat per room. |
| `game` | ID, room, mode, status, revision, private JSONB state, start/end times, outcome and end reason. At most one unfinished game per room. |
| `game_player` | Immutable participant and seat assignments for each match, independent of later lobby changes. |

Keep the small match snapshot together: axes, round, current targets and marks, pending clues and guesses, shot history, scores, accepted action IDs, interruption state, deadlines and votes. Retain the interrupted phase separately from paused status. Never serialize the database row directly to clients.

### Lobby

- Create a private room with a random six-character invite code. Retry code collisions under a unique constraint. Joining requires authentication; the invite is not an account credential. Rate-limit join attempts.
- Support joining by code or link, selecting or randomizing seats, marking ready and leaving. A repeat join restores existing membership. Changing seats clears affected readiness. Only the host can start, and only with all required seats filled and ready.
- Lock mode and seats at start. No substitutes or spectators. The host manages the lobby but gets no extra game visibility. If the host leaves the lobby, transfer ownership to the longest-standing remaining member. Expire empty lobbies after 30 minutes.
- A rematch creates a new game with fresh axes, flags, marks and scores. Keep the room code and remaining members; reset readiness. Never reopen a terminal game.

## 4. Rules engine

Use ordinary TypeScript functions that accept state and validated commands. Pass in time and random draws so tests can reproduce a match. The server derives identity, team, role, legal actions, hit results, scores and progression. Clients never supply these as facts.

### Shared setup and shots

Use the 18 cards from *Cypher Shot Cards A4* as an immutable deck. Each pair runs from left to right or bottom to top, never reversed.

| Pair | Pair | Pair |
| --- | --- | --- |
| Cold → Hot | Sticky → Slippery | Soft → Hard |
| Sweet → Bitter | Dry → Wet | Dark → Bright |
| Light → Heavy | Matte → Shiny | Rough → Smooth |
| Quiet → Loud | Calm → Chaotic | Boring → Exciting |
| Playful → Serious | Simple → Complex | Cheap → Expensive |
| Common → Rare | Natural → Artificial | Safe → Dangerous |

- Draw two distinct cards on the server. Assign horizontal and vertical axes. Any participant can request a redraw during setup; reset prior acceptances and reject acceptance for an obsolete draw. Lock both axes for the match once everyone accepts.
- Use a 6 × 6 grid of intersections. Internally `x` and `y` are integers from 0 through 5. Columns 1–6 run left to right; rows A–F run bottom to top. `A6` is `(5, 0)`, the bottom-right corner. Generate initial targets with independent uniform draws on both axes.
- Accept one clue per attempt, naming one thing in one to three words. Bound input length, trim and normalize before validation. Reject empty clues, active endpoint words regardless of case or punctuation, standalone grid letters, numbers and coordinate tokens. Whether a clue names one thing remains a social rule.
- Resolve one guess per attempt against the current target. Keep a permanent record of round, clue, guess and hit/miss. A miss retains the target and its marks. A hit earns one point; clear only that target's marks when replacing it. Do not place a replacement if play has ended.

### Four-player Classic

| Seat | Private coordinate visible | Allowed role actions |
| --- | --- | --- |
| Red Informant | Blue flag | Give Red's clue. |
| Red Agent | Red flag | Guess Blue's flag; replace Red's flag after a hit. |
| Blue Informant | Red flag | Give Blue's clue. |
| Blue Agent | Blue flag | Guess Red's flag; replace Blue's flag after a hit. |

Run two independent attempts per round. Each goes from awaiting clue to awaiting guess to resolved. Either team may act first; neither waits for the other to submit a clue or guess. A hit on an Agent's flag does not cancel that Agent's outgoing shot.

After both attempts resolve, check the score. Play three rounds, then one extra round on a tie. Proposed default: a second tie is a draw. If play continues, require only the Agents whose flags were hit to choose replacement positions before the next round's clues. A new round alone never permits moving a flag.

### Two-player Co-op

Each player sees one target to describe and guesses the other player's target. Targets are independent, not two views of a single flag. Keep the same clue giver for a surviving target so a miss never turns a former clue giver into a guesser who knows the answer.

1. Both players submit and lock their clues. Reveal neither to the recipient until both are committed.
2. Each player guesses the target described by the other. Do not reveal the first guess or its result before the second commits.
3. Resolve both shots, adding one shared point per hit. The server replaces hit targets and retains missed targets if play continues.
4. Finish after three rounds with a shared score out of six. There is no opposing team or tiebreaker.

### Private views

Build `PlayerGameView` from an allowlist for the authenticated seat. Include public axes, roster, score, round, allowed actions and relevant history. Include only authorized targets, marks and clues. Never return surviving hidden coordinates, unreleased submissions or complete snapshots through HTTP, WebSockets, SSR payloads, errors, logs or history. Reapply the same projection on reconnect and retries. Do not cache personalized responses in shared caches.

## 5. HTTP and live synchronization

All paths below are relative to `/api/v1`. Use HTTP for commands and personalized reads. Validate bodies and parameters with Zod. Use the existing user routes for profile operations, restricting self-service updates to public profile fields.

| Method | Path | Action |
| --- | --- | --- |
| POST | `/auth/signup`, `/auth/login`, `/auth/logout`, `/auth/rotate` | Manage account credentials and sessions. |
| GET | `/users/me` | Return the current profile. |
| PATCH | `/users/:userId` | Update permitted profile fields. |
| POST | `/rooms`, `/rooms/join` | Create or join a room. |
| GET | `/rooms/current`, `/rooms/:id` | Recover membership or read the authorized lobby. |
| POST | `/rooms/:id/{leave,seat,ready,start,rematch}` | Issue a lobby command. Reject a lobby leave during a match; require explicit quit. |
| GET | `/games/:id` | Fetch the current seat-specific view and revision. |
| POST | `/games/:id/{redraw,accept,flag,clue,guess}` | Issue a setup or gameplay command. |
| POST | `/games/:id/{quit,abandon-vote,return}` | Confirm departure, set or withdraw a vote, or return from inactivity. |

### Connecting a client

- Set `NUXT_APP_SECRET` and `NUXT_CREDENTIAL_SECRET` to different random secrets of at least 32 characters. Keep them stable; losing the credential secret makes stored account strings unusable. Set `NUXT_PUBLIC_SITE_URL` to the browser origin behind a reverse proxy. Run `bunx nuxt db migrate` before starting the server.
- Send same-origin JSON mutations. Signup takes `{ username }`, login takes `{ accountString }`, rotation and quit require `{ confirm: true }`. Signup and rotation return `{ accountString }`. Existing Logto accounts can enroll once via `/api/v1/auth/logto` while the old provider is configured.
- After sign-in or explicit control transfer, `POST /start`: it returns `controllerId` and the current room (with its match) in one round trip. Use `controllerId` as `X-Controller-ID` for room/game HTTP requests and as the WebSocket subprotocol for `/ws`. Poll the authorized view every two seconds during a match and every five in the lobby; polls and commands are the heartbeat. Presence expires after 15 seconds without one. The socket only announces changes; its `ping` keeps the connection checked and is not a heartbeat. On revocation stop reconnecting until the user explicitly reclaims control.
- All lobby and game commands include a UUID `actionId`; the final path segment selects the action. Use `mode: "classic" | "coop"` to create, `code` to join, `seat` (zero-based or `"random"`) to move, `ready` (boolean) for readiness, `drawId` for accept/redraw, `round` plus `clue` or `point: { x, y }` for play. Vote and return require `pauseId` from `pause.id`; vote also takes `vote: boolean`.
- Room reads include `gameId` for the current or latest match. Game reads return the private `board`, roster, server time, revision and pause information, or only terminal metadata and roster for abandonment. An accepted retry returns the latest authorized view. Fetch fresh views on `room.updated`, `game.updated` and `presence`.

### Command integrity

1. Authenticate and validate the command, including a client-generated `actionId` and the relevant game, draw, round or attempt ID.
2. In a transaction, lock affected rows in a consistent order. Recheck session, control, membership and deadlines under the lock. Serialize competing joins, starts, quits, timeouts and submissions.
3. Recognize accepted retries by game, actor and action ID. Return the accepted result without repeating side effects. Reject reuse with different input. Reject a different action for an already-filled attempt slot.
4. Check role, phase and target generation. Apply the transition, persist the updated snapshot and receipt, increment the revision and commit. Do not require an exact global revision for independent team submissions.
5. Only after commit, send notifications and return authorized results. A failed notification cannot undo a committed move. A lost acknowledgement is safe to retry with the same action ID.

### Delivery and presence

Use an authenticated WebSocket for `room.updated`, `game.updated`, presence changes, pause/resume, vote changes, abandonment and session revocation. Send identifiers and revisions, not private board data. On notification, reconnect or a revision gap, fetch the current authorized view. Ignore older responses.

Track controller identity and heartbeat freshness. Authenticated short polling from the active controller maintains presence and fetches updates at all times, because a socket only hears about commands that its own server instance ran; socket notices make updates arrive sooner. Size rate limits for normal polling traffic. Neither heartbeats nor polling count as player actions for AFK detection.

## 6. Quits, disconnects and recovery

Apply the same interruption policy in setup and play for both modes. The server owns the clock and stores absolute deadlines. Never interpret a browser close, refresh or transport error as explicit consent to quit.

| Event | Server behavior |
| --- | --- |
| Confirmed quit | End immediately as abandoned. Do not wait for a vote. |
| Connection lost | Reserve the seat and freeze gameplay. Allow five seconds before displaying a pause screen. The 120-second deadline starts at detected loss, not after the grace period. |
| Refresh or device handoff | Reattach the same seat, invalidate the stale controller and restore its private view. Never count a stale socket close against the new controller. |
| Additional disconnect | Track each missing player's deadline. Do not extend an existing deadline. Clear votes on any change to eligible voters. |
| Everyone returns in time | Clear votes and interruption state; resume the exact pending phase, submissions, scores and remaining gameplay timers. |
| Any outstanding deadline expires | Abandon once, even if no player is online. A late reconnect cannot revive the game. |
| Account banned during play | Revoke access, remove the banned player and abandon without a winner. |
| Host leaves during play | Apply the same quit/disconnect rules as for any other seat. Transfer lobby ownership after abandonment if necessary. |

### Early abandonment vote

While paused for a missing player, each remaining connected, active participant may cast or withdraw one vote. Require unanimity of the current eligible set, not a majority of the original roster. Three remaining players need three votes; one remaining player, including in Co-op, can end the match alone. **Zero voters never constitute consent.** Reset votes when the eligible set changes so a departure cannot silently turn partial agreement into unanimity. Cancel voting when everyone returns.

### Inactivity defaults for playtesting

Only run an inactivity timer while a player owes a legal action. Warn after 90 seconds; at 120 seconds mark that player inactive and pause. Give them another 120 seconds to explicitly return. Treat inactive seats as missing for voting. Do not penalize an Agent waiting for a clue or a player who has already submitted. Suspend unrelated gameplay timers while paused.

### Terminal cleanup

Atomically record the reason, responsible seat if applicable and end time. Reasons include `player_quit`, `reconnect_timeout`, `inactivity_timeout`, `unanimous_vote` and `player_banned`. Reject pending commands. Preserve the record for diagnosis but do not publish a winner, final Co-op score or completed-game statistics. Release departed seats, retain remaining players in the lobby, transfer host if needed, reset readiness and keep the invite code. Invite replacements only for a new match.

### Infrastructure failures

- **Server restart or service-wide outage:** reload unfinished games, distinguish server recovery from player absence, clear stale presence and votes, and grant a fresh 120-second recovery window for affected games. Do not revive terminal games. Schedule deadline processing on startup and during normal operation, and check deadlines under lock on every relevant request. No client request should be necessary to settle an empty game.
- **Database unavailable:** fail mutations with 503, preserve unsent input and do not announce uncommitted results. After recovery, refetch state before retrying with the original action ID. Do not charge players for a server-wide inability to reconnect.
- **Concurrent terminal events:** the first valid terminal transition under lock wins. A quit cannot erase an already completed result; a late shot cannot score after abandonment.

## 7. Error contract

Return a stable machine code under `data.code` and a `data.retryable` flag alongside the HTTP status. Use localized client messages. Never return internal exceptions, SQL, session secrets or unauthorized state. Log a correlation ID and safe operation metadata instead of request bodies.

| HTTP | Representative codes | Client response |
| --- | --- | --- |
| 401 | `INVALID_CREDENTIAL`, `SESSION_EXPIRED`, `SESSION_REVOKED` | Prompt for sign-in; stop stale connections. |
| 403 | `ACCOUNT_BANNED`, `NOT_ROOM_MEMBER`, `NOT_HOST`, `INVALID_ROLE` | Stop the action. Do not retry automatically. |
| 404 | `ROOM_NOT_FOUND` | Ask for another invite code. |
| 409 | `ROOM_FULL`, `ALREADY_IN_ROOM`, `SEAT_TAKEN`, `PLAYERS_NOT_READY`, `GAME_IN_PROGRESS` | Refresh the lobby and offer available actions. |
| 409 | `GAME_PAUSED`, `GAME_FINISHED`, `GAME_ABANDONED`, `INVALID_PHASE`, `ALREADY_SUBMITTED`, `STALE_ACTION`, `FLAG_PLACEMENT_DENIED` | Fetch the current private view; do not replay a stale command. |
| 422 | `INVALID_COORDINATE`, `INVALID_CLUE` | Preserve editable input and explain the constraint. |
| 429 | `RATE_LIMITED` | Respect `Retry-After`. |
| 500/503/504 | `INTERNAL_ERROR`, `SERVICE_UNAVAILABLE`, `REQUEST_TIMEOUT` | Reconcile uncertain writes before retrying; never generate a second action ID for the same submission. |

## 8. Delivery and acceptance checks

Use Bun Test for deterministic rule tests, a disposable PostgreSQL database for transactional tests and independent browser sessions for multiplayer checks. Add focused tests to CI alongside `bun run typecheck`. The current CI workflow calls `bun run lint` without a corresponding package script; reconcile this when updating CI.

1. **Identity.** Test signup, normalized login, invalid credentials, rate limiting, rotation, logout, ban enforcement and device handoff. Verify old cookies, controllers and sockets cannot act or read private data. Check profile outputs for credential leakage.
2. **Rooms and presence.** Test simultaneous joins for the last seat, duplicate membership, readiness, host transfer, start races and reconnects. Connect four independent clients, then two. Disable WebSockets and verify polling preserves presence.
3. **Shared rules and privacy.** Check all 18 cards, distinct draws, redraw acceptance resets, coordinate bounds and the original “Ice cube” → `A6` example. Test clue restrictions and inspect every seat's initial, updated, retried and restored payloads for hidden coordinates.
4. **Classic.** Play both team orderings and simultaneous guesses. Test misses, replacement after hits, retained shot records, no early flag moves, three-round wins, tiebreaks and a tied fourth round. A double submission must score once.
5. **Co-op.** Verify both submission barriers, two independent targets, retained misses, replacement on hits and shared scores from zero to six. Check that no player learns the answer they still need to guess.
6. **Interruption and failure drills.** Exercise confirmed quits by either role and the host, refresh during clue submission, dropped guess acknowledgements, one/several/all disconnects, and reconnects just before, at and after the deadline. Test vote withdrawal, changing voter sets, one voter, zero voters, AFK while waiting versus owing an action, and a reconnect racing a vote. Restart the server and interrupt a database transaction. Confirm each terminal outcome happens once and abandoned games never award wins or losses.
