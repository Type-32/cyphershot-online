# CypherShot frontend implementation plan

**Scope:** the player-facing app for the backend in [backend.md](backend.md): account-string onboarding, private rooms, four-player Classic, two-player Co-op, and the interruption flows. Built with the existing Nuxt 4 app, Nuxt UI 4, VueUse and `motion-v`.

**Agreed direction:** spy dossier look (dark "ops room" board, paper-and-stamp details, Red and Blue team accents, monospace cipher type). Desktop first, playable on a phone. Short sound effects with a mute toggle, and vibration on phones that support it.

**Principle:** every click or action gets a response. Nothing the player does may land in silence, and nothing the server decides may appear without a transition. The table in section 6 is the contract: a screen is not done until each of its rows is implemented.

## 1. Starting point and cleanup

The app is still the starter template. Fix these while building, not afterwards:

- `app/pages/index.vue` is an empty template guarded by `signin-if-session-invalid`, yet `nuxt.config.ts` prerenders `/`. Make `/` a public landing page and keep it prerendered.
- `app/components/Layout/Header.vue` is not mounted anywhere, links to `/about` and `/dashboard` (neither exists) and reads `user.image` (the column is `avatarUrl`). There is no `app/layouts/` folder.
- `font-brand` is used in `Header.vue` and `error.vue` but never defined. `Logo.vue` points at `/logo.png`, which is not in `public/`.
- `@nuxtjs/i18n` is registered with no locales. `app.vue` still carries the starter title, description and social image.
- `node_modules` is absent, so the `motion-v` 2.x API has not been checked against the installed package. This plan uses only APIs in the current Motion for Vue docs. After `bun install`, confirm `pathLength` on SVG paths and `dragSnapToOrigin` before relying on them.
- `nuxt-security` sends a Content Security Policy. If Motion's generated style blocks are refused, pass the request nonce to `MotionConfig`.

## 2. Routes and layouts

| Route | Rendering | Purpose |
| --- | --- | --- |
| `/` | Prerendered, public | Pitch, **Create account**, link to sign in. After signup, an in-page step reveals the account string. |
| `/signin` | Public | Enter an account string. Redirects to `/play` when a session exists. |
| `/play` | Client only, signed in | Create a room, join by code, resume banner when `/rooms/current` returns a room. |
| `/room/[code]` | Client only, signed in | The whole match: lobby, card setup, play, pause overlay, results, rematch. Also the invite link. |
| `/account` | Client only, signed in | Display name, rotate account string, feedback settings, sign out. |

Keep the lobby and the match on one route. Seat cards can then fly into their match positions with shared layout animations, and a rematch returns to the lobby without a navigation. Personalised routes are client-rendered (`ssr: false` route rules) so no private view is ever written into a server payload or a shared cache.

Add two layouts: `default` (header, centred content) and `game` (full viewport, no header, HUD only).

```mermaid
flowchart LR
    Landing["/"] -->|Create account| Reveal[Account string reveal]
    Landing --> SignIn["/signin"]
    Reveal --> Play["/play"]
    SignIn --> Play
    Play -->|Create or join| Room["/room/CODE"]
    Play -->|Resume| Room
    Room --> Lobby --> Setup --> Match --> Results
    Results -->|Rematch| Lobby
    Match -->|Quit, timeout or vote| Lobby
```

### Account string handling

- Signup is a client `$fetch`. Hold the returned string in a component `ref` only. Never put it in `useState`, storage, the URL, logs or analytics.
- Show it in a read-only field with `autocomplete="new-password"` so password managers offer to save it. **Continue** stays disabled until the player has copied the string or ticked "I saved it". State plainly that there is no recovery.
- The sign-in field uses `autocomplete="current-password"` with a reveal toggle. Format as the player types: uppercase, groups of four, hyphens inserted, pasted spaces and hyphens ignored. One `UInput`, not 24 pin cells.
- The six-character room code is a good fit for `UPinInput`.

## 3. Data flow and the presentation queue

The server sends snapshots, not events. Animation needs events ("a shot resolved"), so the client derives them.

```mermaid
flowchart LR
    Cmd[Player action] -->|POST with actionId| API
    API -->|response view| Store[Latest view]
    WS[WebSocket or polling] -->|revision changed| Fetch[GET view] --> Store
    Store --> Diff[diffViews] --> Queue[Beat queue]
    Queue --> Director --> Presented[Presented view]
    Presented --> UI[Board, HUD, log]
    Director --> Feedback[Sound and vibration]
```

| Piece | File | Responsibility |
| --- | --- | --- |
| `useLive` | `app/composables/game/useLive.ts` | VueUse `useWebSocket` with auto-reconnect and heartbeat. Falls back to `useIntervalFn` polling. Carries identifiers and revisions only. |
| `useRoom`, `useGame` | `app/composables/game/` | Fetch the authorised room view and `PlayerGameView`. Drop any response older than the revision already held. |
| `useCommand` | `app/composables/game/useCommand.ts` | Creates one `actionId` per submission with `crypto.randomUUID()`, retries with the same ID, maps `data.code` to a localised message. |
| `diffViews` | `app/utils/beats.ts` | Pure function: previous view and next view in, ordered list of beats out. Unit tested. |
| `useDirector` | `app/composables/game/useDirector.ts` | Plays beats one at a time and advances the presented view after each. |
| `useFeedback` | `app/composables/useFeedback.ts` | One call per named event plays its sound and vibration. |

Beats are small presentation events: `clueArrived`, `shotFired`, `shotResolved` (hit or miss), `flagReplaced`, `roundAdvanced`, `paused`, `resumed`, `voteChanged`, `abandoned`, `finished`.

Rules for the director:

1. **The board renders from the presented view**, which trails the latest view while beats play. When the queue drains they are equal.
2. A player's own command and everyone else's notification go through the same path, so the shooter and the defender see the same resolution from the same code.
3. Snap straight to the latest view, with no replay, when the tab was hidden, after a reconnect, when a revision was skipped, or when more than three beats are waiting.
4. Any beat longer than half a second can be skipped with a click or a key.
5. Controls come from the latest view's allowed actions. They are disabled only while a beat affecting them is playing.

The client never shows a hit, a miss, a score or a round change before the server has said so. Countdowns come from the server's absolute deadlines corrected for clock offset.

### What the frontend needs from the backend

- A stable ID on every history entry and attempt, so views can be diffed.
- The public phase of each team's attempt (waiting for clue, aiming, resolved) with no content, to show the race.
- Server time in responses, to correct countdowns.

## 4. Visual system

### Tokens

Keep colour semantic, so light mode ("paper dossier") keeps working. Dark is the default.

| Token | Value | Use |
| --- | --- | --- |
| `primary` | `amber` | Stamp ink and highlighter: main buttons, hit marks, focus. |
| `neutral` | `stone` | Warm paper and ops-room surfaces. |
| `crimson` | `red` | Red team. Registered as an extra semantic colour. |
| `cobalt` | `blue` | Blue team. Registered as an extra semantic colour. |
| `--font-sans` | Geist (existing) | Body text. |
| `--font-mono` | Geist Mono (existing) | Coordinates, room codes, account strings, timers. |
| `--font-brand` | Special Elite | Clues, stamps, headings. Fixes the undefined class. Loaded by `@nuxt/fonts`. |
| `--ui-radius` | `0.125rem` | Sharp paper corners. |

Register `crimson` and `cobalt` in `ui.theme.colors` in `nuxt.config.ts` and map them in `app/app.config.ts`. Set `data-team` on a team's surfaces and expose one `--team` CSS variable, so chips, marks and glows inherit the right colour without per-component props.

**On the board, red and blue mean teams and nothing else.** A hit is amber, a miss is neutral marker grey. Every team mark also differs by shape (Red a pennant, Blue a square flag) and carries a text label, so colour is never the only signal.

Texture is CSS only: a faint dot grid on the page and a paper grain on cards. No image assets.

### Nuxt UI customisation

Set these once in `app/app.config.ts` rather than per instance. Read the generated files in `.nuxt/ui/` for slot names before overriding.

| Component | Change |
| --- | --- |
| `UButton` | Uppercase mono label with wide tracking. Press response comes from the shared press wrapper (section 5). |
| `UCard`, `UPageCard` | Paper edge: thin ring, grain, corner fold on dossier cards. |
| `UModal`, `UDrawer` | Dossier cover header. `UDrawer` replaces the side rail on phones. |
| `UToast` | Left stamp icon, team-coloured edge when the message is about a team. |
| `UBadge`, `UChip` | Presence dot and status labels on seat chips. |
| `UPinInput` | Large mono cells for the room code. Existing `subtle` input defaults stay. |
| `UProgress`, `USkeleton` | Loading states that fit the paper theme. |

Bespoke components exist only where Nuxt UI has nothing: the board, flag, crosshair, stamp, clue slip and countdown ring.

### Layout

Desktop is the primary target: the board in the centre, both rails visible, keyboard shortcuts shown with `UKbd`.

```text
+--------------------+---------------------------+----------------------+
| RED 1   |  BLUE 0  |            HOT            | RECORD               |
| Round 2 of 3       |             ^             | 1 "ice cube"  A6  ✓  |
|--------------------|   F  +  +  +  +  +  +     | 2 "lava"      F2  ×  |
| Red Informant  ●   |   E  +  +  +  +  +  +     |----------------------|
| Red Agent      ●   |   D  +  +  +  +  +  +     | CLUE                 |
| Blue Informant ●   |   C  +  +  +  +  +  +     | [ up to 3 words    ] |
| Blue Agent     ○   |   B  +  +  +  +  +  +     | [ SEND ]             |
|                    |   A  +  +  +  +  +  +     |                      |
| [Sound] [Quit]     |      1  2  3  4  5  6     |                      |
|                    | STICKY  -------> SLIPPERY |                      |
+--------------------+---------------------------+----------------------+
```

- **Classic Agent:** two boards, *Attack* (blank apart from their own misses on the current enemy flag) and *Defence* (their own flag and incoming marks). Side by side on desktop.
- **Classic Informant:** one *Intel* board showing the enemy flag, plus their Agent's guesses as they land.
- **Co-op:** *Clue* board on the left (the target you describe), *Guess* board on the right.
- **Phone:** one board at a time with a tab switch whose indicator slides between tabs. The record moves into a `UDrawer`.

### Components

| Component | Notes |
| --- | --- |
| `Game/Board.vue` | SVG grid lines under 36 HTML buttons placed on the **intersections**, as on the printed sheet. `A6` is bottom right. Marks are HTML so they can animate with transforms. |
| `Game/Flag.vue`, `Crosshair.vue`, `Mark.vue` | Flag, aiming reticle, and the ○ ✓ × marks drawn as SVG strokes. |
| `Game/AxisCard.vue` | A word-pair card. Flips, then its words travel to the board edges. |
| `Game/ClueSlip.vue`, `ClueComposer.vue` | The paper slip and the input with a live word counter. |
| `Game/RecordLog.vue` | Clue, guess and result rows. Never cleared. |
| `Game/SeatCard.vue`, `Hud.vue`, `ScorePips.vue` | Roster, presence, score, round. |
| `Game/PauseOverlay.vue`, `CountdownRing.vue` | Disconnect and inactivity flows. |
| `Fx/Stamp.vue`, `Scramble.vue`, `Press.vue` | Shared effects used across screens. |

## 5. Motion system

### Setup

- Wrap the app in `<MotionConfig reduced-motion="user">` in `app/app.vue`. Under reduced motion Motion drops transform and layout animation and keeps opacity and colour.
- Import `motion` explicitly from `motion-v` in each component. The Nuxt module auto-imports `AnimatePresence`, `LayoutGroup` and `MotionConfig`, but not `motion`.
- Keep every spring and duration in `app/utils/motion.ts`. Components never invent their own numbers. These values are starting points to tune by feel:

```ts
export const spring = {
	snap: { type: 'spring', stiffness: 520, damping: 32 }, // hover, selection
	pop: { type: 'spring', stiffness: 420, damping: 16 }, // arrivals with overshoot
	slam: { type: 'spring', stiffness: 700, damping: 22, mass: 1.4 }, // stamps
	drift: { type: 'spring', stiffness: 120, damping: 20 }, // ambient, slow moves
} as const
```

### Three tiers of response

| Tier | Triggered by | Length | Rule |
| --- | --- | --- | --- |
| **Touch** | Hover, press, focus, typing | Under 150 ms | Local and instant. Never waits for the network, never blocks input. |
| **Commit** | Anything sent to the server | 300 to 600 ms, then a loop | Shows the action leaving, then an honest "in flight" state until the server answers. |
| **Moment** | A server outcome that matters | 0.8 to 1.8 s | Plays through the director. Skippable. Leaves a permanent mark behind. |

Every action has a Touch response. Every command adds a Commit response. Outcomes get a Moment. A rejected command always plays the reverse: the element returns to where it was, shakes once, and the reason appears next to it.

### Techniques

| Technique | Motion API | Used for |
| --- | --- | --- |
| Press and hover | `whileHover`, `whilePress`, `whileFocus` | `Fx/Press.vue` wraps every button: sinks 2 px and scales to 0.97 on press. Press gestures are keyboard accessible. |
| Shared element | `layoutId` inside `LayoutGroup` | Seat chip to seat, seat card to HUD, axis words to board edges, clue slip to record row, tab indicator. |
| Enter and exit | `AnimatePresence` with `mode="wait"` or `"popLayout"` | Phase changes, toasts, log rows, overlays. |
| Stamp | `initial`, `animate`, `spring.slam` | Scale 2.4 to 1 with a fixed tilt, for READY, HIT, COPIED and the rest. |
| Marker stroke | `pathLength` on `motion.path` | Grid lines, the ○ ✓ × marks, the countdown ring. |
| Sequences | `useAnimate` | Multi-step moments such as a hit, where order and overlap matter. |
| Drag | `drag`, `dragConstraints`, `whileDrag` | Planting a flag. |
| Staggered children | `variants` | Board intersections, roster, results. |

Animate transforms and opacity only. Do not put `layout` on the 36 intersections. Layout animation does not work on SVG, so animate SVG attributes directly.

## 6. Interaction catalogue

Stamp labels and wording are placeholders for the copy pass.

### Onboarding and lobby

| Action | Instant response | When the server answers | If it fails |
| --- | --- | --- | --- |
| Create account | Button presses in, label becomes a cipher scramble. | The account string **decrypts**: each group of four cycles through random characters and settles left to right. | Button springs back, toast. |
| Copy the string | Groups flash in sequence. | COPIED stamp slams over the field. **Continue** unlocks with a pop. | Field selects its text for manual copy. |
| Type or paste a string | Characters snap into groups of four; each complete group ticks. | The dossier cover lifts and the page opens to `/play`. | `INVALID_CREDENTIAL`: the field shakes and an ACCESS DENIED stamp fades out. `RATE_LIMITED`: the button shows a draining countdown. |
| Create a room | Card lifts. | The room code is typed out one character at a time. Copy-link gives a stamp. | Toast. |
| Enter a room code | Each cell pops as it fills; the row submits itself on the sixth. | Cells turn amber left to right, then the lobby slides in. | `ROOM_NOT_FOUND`, `ROOM_FULL`: cells shake and clear. |
| Take a seat | Seat card tilts toward the pointer and lifts on press. | Your chip flies from the roster into the seat (`layoutId`). | `SEAT_TAKEN`: your chip bounces off; the other player's chip lands there. |
| Ready | Button presses in. | CLEARED stamp slams onto your seat card. When all are ready, **Start** begins to pulse. | Stamp does not appear; toast. |
| Someone joins or leaves | n/a | Their card is dealt in from the deck, or slides out and the row closes up. | n/a |
| Start | Button charges for a beat. | Seat cards fly to their HUD positions and the board draws itself line by line. | `PLAYERS_NOT_READY`: the unready seats wobble. |

### Setup

| Action | Instant response | When the server answers | If it fails |
| --- | --- | --- | --- |
| Cards are drawn | n/a | Two cards are dealt and flip in 3D. Their words slide out to the four board edges. | n/a |
| Request a redraw | Button presses in. | Both cards are flicked off the table and two new ones are dealt. Everyone's acceptance ticks clear. | Toast. |
| Accept the axes | Button presses in. | A tick is drawn on your seat chip. On the last acceptance the cards tuck under the board. | Stale draw: cards re-deal and the button resets. |
| First flag is placed | n/a | A crosshair hops across intersections, slows and lands on the server's coordinate. This replaces the dice roll and is cosmetic; the server has already chosen. | n/a |

### Play

| Action | Instant response | When the server answers | If it fails |
| --- | --- | --- | --- |
| Type a clue | Typewriter key sound per character; word counter ticks 1, 2, 3. A fourth word turns the counter red and nudges the field. | n/a | n/a |
| Send a clue | The text folds into a paper slip. | The slip flies to your Agent's chip. Your composer becomes a SENT slip. | `INVALID_CLUE`: the slip unfolds back, the offending word is struck through, and if it was a scale word that axis label flashes. |
| Clue arrives (Agent) | n/a | The slip slides in from your Informant's chip and its text decrypts. The Attack board wakes up. | n/a |
| Hover an intersection | The crosshair springs to the nearest point. Guide lines run out to both axes and the row and column labels light up. Arrow keys do the same. | n/a | n/a |
| Select an intersection | A pin drops with a small bounce. **Fire** arms. | n/a | n/a |
| Fire | The crosshair contracts and locks. A pulse loops on the point until the answer comes, for at least 600 ms. | **Hit** or **Miss**, below. | `ALREADY_SUBMITTED`, `STALE_ACTION`: the pin lifts off, the board flickers and refetches. |
| Hit (attacker) | n/a | An 80 ms freeze, then a shockwave ring, the board jolts, a HIT stamp slams down, the score digit rolls and a pip fills. | n/a |
| Miss (attacker) | n/a | A dull thud. The × is drawn stroke by stroke like a marker and stays on the board. The crosshair droops. | n/a |
| Incoming shot (defender) | n/a | A tracer arcs in to the guessed point. On a miss the flag wobbles. On a hit the flag is knocked off and a tissue wipe clears the old marks from left to right. | n/a |
| Plant a new flag | Drag the flag: it lifts, tilts with velocity and snaps to the nearest intersection. Click or keyboard also works. | The flag is pushed in and a ○ is drawn around it. | `FLAG_PLACEMENT_DENIED`: the flag springs back to the tray. |
| New record row | n/a | The clue slip lands as a new row; the result mark is stamped at the end. | n/a |
| Waiting on someone | Their chip shows a "thinking" loop. The other team's chip shows its public phase (writing, aiming, done) with no content. The board breathes slowly. | n/a | n/a |
| Round changes | n/a | A dossier tab turns to **ROUND 2**. A tied third round shows **TIEBREAK**. | n/a |
| Match ends | n/a | Scores count up. The winning team's colour floods out from its score and paper scraps fall. A draw splits the screen. | n/a |
| Rematch | Button presses in. | Results fold away and the seat cards fly back to the lobby. | Toast. |

### Co-op differences

- Both clue slips sit face down once sent. When the second is locked they flip together.
- Neither guess result shows until both have fired. Then the two reveals play one after the other, yours first, and a shared six-pip meter fills.
- The final screen stamps a rank on the shared score, from 0 of 6 to 6 of 6.

### Interruptions and errors

These follow the policy in [backend.md](backend.md): a five-second grace period, a 120-second deadline from the moment of loss, a unanimous vote to end early, and no winner on abandonment.

| Event | Response |
| --- | --- |
| Connection wobble under five seconds | The player's chip dims and its presence dot blinks. Nothing else changes. |
| Match paused | Colour drains from the board, a SIGNAL LOST banner drops, and a countdown ring empties toward the server's deadline. The missing seat flickers. Controls lock visibly. |
| Vote to end | Each vote is stamped as a tally, "2 of 3". Withdrawing peels the stamp off. A change in who is connected wipes the tallies. |
| Player returns | The ring snaps full and disappears, a BACK ONLINE stamp lands on their seat, and colour returns to the board. |
| Your own connection drops | A thin "Reconnecting" bar with a looping signal icon. Unsent input is kept. If the WebSocket fails the bar switches to polling without telling the player. |
| Quit match | `UModal` with the consequence stated. The confirm button is the only destructive control. |
| Match abandoned | The dossier closes and a MISSION ABORTED stamp gives the reason. Remaining players land in the lobby with seats intact. |
| Inactivity warning at 90 seconds | The pending control starts to pulse and a small timer appears beside it. Any real action clears it. |
| Marked inactive | Full-width "Still there?" card with one **I'm back** button. |
| `SESSION_REVOKED` | Full-screen lock: "Signed in on another device". One button to sign in again. No retry loop. |
| `SERVICE_UNAVAILABLE`, `REQUEST_TIMEOUT` | The control stays in its "in flight" state and retries with the same action ID. After the third attempt it offers a manual retry. |
| `ACCOUNT_BANNED` | Plain page with the reason. No animation. |

## 7. Sound and vibration

- One `useFeedback(name)` composable, about thirty lines, with preloaded `HTMLAudioElement` objects. No audio library.
- Roughly a dozen short clips in `public/sfx/`: tick, press, typewriter key, paper slide, stamp, lock, shot, hit, miss, round, win, alert. They must be licensed for redistribution; sourcing them is a task in phase 3.
- Browsers block audio until the first click, so start the audio on the first press anywhere.
- Vibration uses VueUse `useVibrate`. It does nothing on desktop or on iPhone, which is acceptable.
- Two switches, Sound and Vibration, live in a popover on the HUD and on `/account`. Store the preference with `useLocalStorage`; it holds nothing secret.
- Sound and vibration always accompany a visual response. They never carry information alone.

## 8. Accessibility and performance

- **Reduced motion:** every Moment must still read correctly with only opacity and colour. Screen jolts, drifting and particles are off. Long beats collapse to a quick fade. Add a manual "Reduce effects" switch for players who want it without changing their system setting.
- **Keyboard:** the board is a grid with one tab stop. Arrow keys move, Enter selects, Enter again fires, Escape cancels. Focus moves to the next required control after each phase change.
- **Screen readers:** each intersection is labelled with its coordinate. A polite live region announces arriving clues, shot results, round changes and pauses with the time left.
- **Safety:** nothing flashes more than three times a second. The board jolt moves at most six pixels.
- **Cost:** at most 24 particles on screen. Ambient loops stop when the tab is hidden (`useDocumentVisibility`). Animations stay interruptible, so a new state never waits for an old animation.
- **Text:** all strings, including one message per backend error code, go in an English locale file for `@nuxtjs/i18n`. The 18 card words stay in English for now because clue validation depends on them.

## 9. Delivery

Each phase lines up with the backend phase of the same number and ships with its rows from section 6. There is no separate polish phase.

1. **Shell and identity.** Layouts, theme tokens, fonts, `Fx/Press`, `Fx/Stamp`, `Fx/Scramble`, landing, account reveal, sign-in, `/account`. Remove the Logto button and the dead header links.
2. **Rooms.** `/play`, lobby on `/room/[code]`, `useLive` with polling fallback, seat and ready interactions, presence.
3. **Board and setup.** `Board`, marks, crosshair, axis cards, `diffViews`, `useDirector`, `useFeedback` and the sound clips. Add a development-only gallery page that fires each beat with fake data, so every Moment can be tuned without four browsers.
4. **Classic.** Role views, clue and guess flow, hit and miss, flag planting, record, rounds, results.
5. **Co-op.** Two-board layout, the two reveal barriers, shared score.
6. **Interruptions.** Pause overlay, vote, quit, inactivity, session revoked, error states, reduced-motion pass, phone layout pass.

### Checks

- `bun run typecheck` on every phase.
- Bun tests for `diffViews`: one shot, two simultaneous shots, hit followed by replacement, a skipped revision, a paused game, and a view that has not changed.
- In a browser, with four sessions for Classic and two for Co-op: walk every row of section 6 and confirm an instant response, a server response and a failure response. Repeat the walk with reduced motion on, with keyboard only, and at phone width.
- Throttle the network to confirm the "in flight" states hold and no result appears early. Kill the WebSocket to confirm polling takes over.
- Inspect network responses on each seat to confirm no hidden coordinate reaches the wrong client; the frontend must not rely on hiding anything.

### Deliberately left out

Chat and emotes, avatars, spectators, a theme picker, a volume slider, extra languages, a particle or sound library, and Lottie or Rive files.
