# Sync 1: false disconnects, lost input and the record card

Status: steps 0 to 2 and 4 are built, checked on two local server instances (§3), and merged into `main`; migration 0003 is applied. Step 3 is a Vercel project setting.

## 1. Causes

Evidence is from the code and from probes of the deployed site. Nothing was run against the production database.

| # | Symptom | Cause | Evidence |
| --- | --- | --- | --- |
| A | The other player keeps "disconnecting"; the match pauses and resumes by itself | Production still runs the build that keeps presence in server memory. Vercel answers one room from several instances, and each one only knows the players it served itself | `origin/main` is `ea891fe`, the merge of `450c1f0`; the site answers `POST /api/v1/start` and 404s `/controller`. Reproduced on two local instances: partner shown offline in 4 of 24 polls, match paused in 4 of 24 |
| B | Every so often a match pauses for everyone | Each new instance treats its own start as an outage and marks every seat in every running match as missing | `ensureRecovered` in `server/utils/game/clock.ts` at `450c1f0` |
| C | A selected target un-selects; a clue has to be sent again | A command that arrives while the match is (falsely) paused is refused with `GAME_PAUSED`, and the client throws the input away | `submit` in `server/utils/game/match.ts`; `useCommand` drops the action for non-retryable codes; `settle` in `Game/Match.vue` calls `reject()` on the board; `Game/Board.vue` clears the pick whenever `interactive` changes, which a pause causes because `matchView` replaces `board.actions` |
| D | Nothing says why the action was refused | The pause banner waits five seconds (`showAt`), and a `GAME_PAUSED` refusal does not refetch | `pause` computed and `settle` in `Game/Match.vue` |
| E | A sent clue does not show up on the other side | Live notices only reach sockets held by the instance that ran the command, and a tab with an open socket does not poll. If the partner's command ran on another instance, nothing tells this tab | `publish` in `server/utils/live.ts`; the poll in `useRoom.ts` runs only when the socket is not `OPEN`. Sockets do open on Vercel: the upgrade request reaches our handler (403 without a cookie, against 426 for a plain GET) |
| F | A reconnect can mark a present player offline | A socket closing on one instance writes "offline" even when the same tab already reconnected through another instance | `close` in `server/routes/ws.ts` (working tree). This hole is in the uncommitted fix for A |
| G | Everything is slow, which widens every race above | Functions run in `iad1` (US East); the database is in Japan | `x-vercel-id: iad1::…` |
| H | The record card does not say whose guess a row is | One flat list; in Co-op every row has the same colour and no name | `Game/RecordLog.vue` |

Not a cause: the request rate limit is 300 per minute per address (`nuxt.config.ts`), far above polling traffic.

Not verified: that the two players' sockets did land on different instances in production (E), and how often Vercel closes sockets (F). Both need the function logs.

## 2. Changes

### Step 0. Ship the shared presence fix

Presence back in `active_session.seenAt`, written together with the session check; a new instance skips outage recovery while another one is serving. Fixes A and B. Ships together with step 1, which closes F.

Order on release: `bunx nuxt db migrate` first (0003 only adds a column, which the old build ignores), then deploy.

### Step 1. Polling is the baseline, the socket only makes it faster (E, F)

1. `useRoom.ts`: poll always, every 2 s during a match and every 5 s in the lobby, whether or not the socket is open. A read is one lock-free round trip. Socket notices still trigger an immediate refetch.
2. `server/routes/ws.ts`: the socket no longer writes presence. Remove the write on `ping` and the "offline" write on `close`. Presence is then exactly "heard from in the last 15 s" through polls and commands, so a closing or recycled socket can never mark a present player offline. A closed tab is noticed after 15 s instead of at once.

Skipped: pushing notices across instances (PostgreSQL `LISTEN/NOTIFY`). Add it only if a two-second delay on the partner's moves still feels slow.

### Step 2. A pause never costs the player's input (C, D)

1. `matchView` (`server/utils/game/match.ts`): during a pause keep the board's real `actions` and add the pause action (`return` or `abandon-vote`) instead of replacing them. The client already disables controls from `pause`, so the board keeps its selection and the clue box keeps its text. Drop the `paused && myClue?.phase === 'clue'` special case in `Game/Match.vue`.
2. `useCommand` (`useApi.ts`): a `GAME_PAUSED` refusal keeps the action (same `actionId`) instead of dropping it.
3. `Game/Match.vue`: on `GAME_PAUSED` do not bounce the selection; refetch so the pause shows; show "Paused. This will be sent when the match resumes" beside the control at once, without the five-second wait. When the pause ends, resend the held guess, flag or clue once. The server's action receipts already make a repeat harmless.
4. Same handling for the Accept and Redraw buttons (`Game/Action.vue`), through `useCommand`.

The server keeps refusing commands while paused, as the backend plan requires (§6, "freeze gameplay").

### Step 3. Run the functions next to the database (G)

Set the Vercel function region to Tokyo (`hnd1`) in the project settings. No code. Confirm with the `x-vercel-id` response header.

### Step 4. Record card by guesser (H)

`Game/RecordLog.vue` takes the viewer's seat and the players and renders one card per guesser instead of one flat list:

- Co-op: "Your guesses" (clues by the partner) and "<partner>'s guesses" (your clues).
- Classic: one card per team, named by team and its Agent, with "your team" marked.

Rows keep round, clue, coordinate and hit or miss. The heading carries the meaning, not colour alone. Both cards also go in the phone drawer. New labels in `i18n/locales/en/game.json`.

## 3. Checks

All on a throwaway PostgreSQL, never the production database.

- Unit: a paused view keeps the real actions plus the pause action; a held command resent with the same `actionId` after the pause applies once.
- Two server instances, one socket per player on different instances, 60 s of play: the partner is never shown offline, the match never pauses, a clue sent through one instance shows on the other player's screen within about 2 s.
- Close one player's socket from the server side: that player stays online.
- Real drop: one player silent for 15 s pauses the match; the other picks a target and fires during the pause; when the first returns the shot applies without another click.
- Browser, Co-op round: two record cards, each named.
- After deploy: `x-vercel-id` shows `hnd1`; one two-device match.
