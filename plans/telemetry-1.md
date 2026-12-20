# Telemetry 1: match data, feedback and the admin dashboard

Status: steps 1 to 3 are built (migrations `0004_telemetry` and `0005_settings`; the dashboard at `/admin`). Step 4 is not.

Goal: see how every match went and how players felt, and change the game's numbers from a dashboard instead of the code.

## 1. Decisions

| Topic | Decision |
| --- | --- |
| Where data lives | The game's own PostgreSQL. Umami is not used: it cannot hold a match's rounds joined to that match's feedback. |
| What is recorded | Everything the server sees. Nothing browser-only (skipped animations, device type) in this plan. |
| How | One timeline row per action, written in the same transaction as the move, so the record cannot drift from the game. |
| Feedback | Optional form on the end-of-match newspaper, one per player per match. A shorter form on an abandoned match. |
| "Similar games" question | Asked once per account, with the first feedback form. |
| Player notice | One line at signup and beside the form: "Match results are collected to improve the game." |
| Retention | Kept until deleted. The dashboard deletes matches in batches. |
| Dashboard | `/admin` in this app, built from Nuxt UI's dashboard components and its `Chart` component (needs the `@tanstack/charts` package). |
| Access | Admins see and change everything. Moderators can view but not change settings, delete data or manage access. Everyone else gets a 404. |
| First admin | Set once by hand in the database (`user.role = 'admin'`). The app can make moderators, never admins. |
| Settings | Versioned and bounded. A match keeps the version it started with. |
| Days | Counted in UTC. |

## 2. What is recorded

### Per match

Mode, players and seats, start and end time, outcome or abandon reason, and the settings version it ran on.

### Timeline (`game_event`: match, revision, index, time, match time, seat, type, details)

Every event carries the match time in milliseconds with pauses taken out, so any duration (round, clue, shot) is the difference between two events.

| Event | Details |
| --- | --- |
| Cards drawn, redrawn, accepted | The two scale cards; who redrew or accepted |
| Round started | Round number, where each flag is |
| Clue sent | Text, word count |
| Shot fired, shot resolved | `fired` when the guess is placed (its time; Co-op hides the first shot until both are in); `shot` when it resolves: guess, flag position, hit or miss, distance off in grid steps |
| Flag replaced | New position (Classic) |
| Missing, returned, paused, resumed | Who was missing and why (offline or inactive); how long the pause lasted |
| Vote, quit, abandoned, finished | Who, reason, final scores |

Everything else is a query over these: match and round duration, hit rate per card pair, per word count and per round, miss distance, common clue words, how often and when matches pause or break.

Matches played before this ships keep only clue, guess and hit or miss; they show without timings or miss distance.

### Activity (`user_day`: account, day)

One row per account per day, written the first time that account opens the game that day (`POST /start`, in the round trip it already makes). Daily active players come from this; new players per day come from account creation dates, which exist already.

## 3. Feedback

On the newspaper page, under the report. Skipping it costs nothing: "Back to lobby" stays where it is.

- Ratings, 1 to 5: fun, difficulty (too easy to too hard), giving clues, guessing, pace, effects and sound.
- Comment, free text.
- First time only: "Which similar games have you played?", multi-select: Wavelength, Codenames, crosswords, Wordle, other word or party games, none.
- Abandoned match: "What went wrong?" (connection, a player left, confusing, too slow, other) and a comment.

Stored per match and player (`feedback`); the similar-games answer on the account.

## 4. Dashboard

| Page | Shows | Who |
| --- | --- | --- |
| Overview | Players chart in the style of SteamDB: daily active players and new players per day, over 7 days, 30 days, 90 days or all time, with today's count, the 7-day average and the all-time peak. Below: matches per day, share finished, typical duration, hit rate, average ratings | Admin, moderator |
| Matches | Table with filters (mode, outcome, date, settings version). Select many and delete. A match opens as a round-by-round replay: cards, clue, flag and guess on a small grid, timings, pauses, and its feedback | Admin, moderator; delete admin only |
| Words and cards | Hit rate and miss distance per card pair and per clue word count; most used clue words | Admin, moderator |
| Feedback | Ratings over time, comments, similar-games breakdown, each linked to its match | Admin, moderator |
| Settings | The form (§5), with the history of versions: who changed what and when | Admin |
| Access | Only the accounts that can open the dashboard: admins and moderators. Grant a moderator by account ID, revoke one. No list of all players | Admin |

To grant access, the player copies their account ID from their account page (a new "Account ID" line with a copy button) and the admin pastes it.

Deleting a match removes its timeline, players and feedback with it. Only finished or abandoned matches can be deleted.

## 5. Settings

Each save creates a new version with its author and time. A match copies the version it starts with and plays on it to the end, so a change never alters a running match and the dashboard can compare versions. Every number has a minimum and maximum.

| Group | Settings (today's value) | Takes effect |
| --- | --- | --- |
| Timers | Inactivity limit (120 s), warning (90 s), reconnect window (120 s), delay before the pause screen (5 s) | Next match |
| Presence | Offline after (15 s), refresh interval in a match (2 s) and in the lobby (5 s) | At once |
| Rounds | Number of rounds (3), Classic tiebreak (on) | Next match |
| Clue | Maximum words (3), maximum length (80) | Next match |
| Cards | The scale word cards: add, edit, switch off. At least two stay on | Next match |
| Grid | Size (6×6), from 4×4 to 8×8 | Next match |
| Feel | Lengths of the sending, receiving and impact sequences; default volume | Next match; volume at once |

Players get their own volume slider in the sound menu, which today is only on or off. A player's choice overrides the default.

Grid size is the large item: 6×6 is assumed in the rules, the input checks, the board drawing, the A–F labels, the scope lens and the score display.

## 6. Steps

Each step ships on its own.

1. **Recording.** Timeline, activity days, feedback forms, player notice, account ID on the account page. First, because data cannot be back-filled.
2. **Dashboard.** Overview, Matches with replay and batch delete, Words and cards, Feedback, Access.
3. **Settings.** Versioned settings for timers, presence, rounds, clue, cards and feel; the Settings page; the players' volume slider.
4. **Grid size.**

## 7. Checks per step

All on a throwaway PostgreSQL, never the production database.

- Step 1: play one Co-op and one Classic match including a redraw, a pause and a quit; every action appears once in the timeline, in order, with the right flag positions and timings. A refused or retried command adds nothing. Feedback saves once per player per match; the similar-games question does not come back.
- Step 2: numbers on each page match hand counts from the test matches. A moderator can view and cannot delete, change settings or grant access. A signed-out visitor and a normal player get a 404 on every `/admin` page and its API.
- Step 3: a setting changed mid-match leaves that match alone and applies to the next. Out-of-range values are refused.
- Step 4: full matches at 4×4, 6×6 and 8×8, both modes.

## 8. Not included

- Browser-only behaviour: skipped animations, picks changed before firing, device type.
- A list of all players, and players online at this moment.
- Exporting data to files.
