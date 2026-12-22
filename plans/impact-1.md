# Impact 1: the shot reveal

Status: step 1 is built. Steps 2 to 6 are not.

Goal: make the moment a shot lands the high point of every round, for everyone watching it. The rules, the server and the scoring do not change, and there is no migration. This builds on `immersion-1.md`; its constraints still hold.

## 1. What is wrong today

Found by reading the code. The double crater and the label offsets were then reproduced; a reveal setting shorter than the strike caused the double crater even without skipping. The phone stutter could not be: desktop GPUs run `mediump` at full precision.

| Problem | Cause | Fixed in |
| --- | --- | --- |
| The result is given away early | A hit's shockwave is stronger (1.5 against 1 for the gun) and only a hit smokes, both at impact. Worse, `Match.vue` adds the clipboard row with its tick or cross, and the screen-reader text, when the reveal starts | Step 2 |
| The page around the board can give it away too | The "thinking" dots and the re-planting prompt in `Match.vue` read the latest state, not the one being presented, so in Classic a hit shows there first | Step 2 |
| Skipping a reveal can draw the shot twice | `skip()` ends the beat, but `strike()` in `Board.vue` keeps running and adds its mark after the real one arrived | Step 1 |
| A bomber's "Direct hit" note comes too late | It starts 2.23 s in; the reveal ends at 2.2 s, and Co-op then switches boards | Step 2 |
| The "Shot impact" setting cuts the strike off instead of shortening it | The strike's timings are fixed numbers | Step 2 |
| Flashes and shockwaves may jump on phones in long matches | The shader asks for `mediump` and is sent a clock that keeps growing. In 16 bits, that clock moves in steps of 0.25 s after 256 s | Step 1 |
| Row and column labels sit beside their lines on the aerial view | Lines and points go through the lens; the labels do not | Step 1 |
| Losing plays the victory jingle | `Newspaper.vue` plays `win` for every finished match | Step 1 |
| One shot bangs twice | Confirming plays a gunshot, and the cannon fires again at the reveal | Step 4 |
| In Co-op, a hit from your clue looks like a loss | The clue giver's map plays the defender's reveal: their own flag is knocked down | Step 5 |

## 2. Decisions

| Topic | Decision |
| --- | --- |
| Fairness | Until the smoke clears, a hit and a miss are identical: picture, sound, vibration, shake and length. Nothing else on the page may show the result first |
| Reveal length | The setting covers the whole reveal, from firing to the finished note, and every stage scales with it. The default goes from 2.2 s to 3.0 s. That adds about 5.5 s to a three-round Co-op match. Any reveal can still be skipped |
| Explosions | Drawn in the scope's shader, so they share the photograph's lens, grain and clouds. Grid, points and pencil notes stay in the page above, always readable |
| Background sound | Synthesised, so no new files or licences. If it sounds fake, a CC0 recording replaces it |
| Sound controls | The existing switch and volume slider cover everything. No separate switch for background sound |
| Radio calls | Text with a crackle, translated like all other text. No recorded voices |
| "Reduce effects" | The result fades in at once: no travel, blast, smoke, shake or darkening. Sounds stay, as today |
| Flashing light | At most three flashes in any second. A stick of bombs lights up as one swell, not four flashes |

## 3. The reveal

One timeline for every board that shows a shot. Times are for the 3.0 s default.

| Stage | From | To | On the aerial view |
| --- | --- | --- | --- |
| Travel | 0 ms | 750 ms | The gun fires or the bombs drop; the shell and its shadow close in on the point |
| Blast | 750 ms | 1350 ms | Flash, shockwave and dust; smoke covers the point |
| Hush | 1350 ms | 1800 ms | Background sound drops away; only smoke moves |
| Result | 1800 ms | 2100 ms | Smoke clears: a burning target or an empty crater. The mark, the hit or miss sound, the clipboard row and the screen-reader text all land here |
| Note | 2100 ms | 3000 ms | The yellow pencil finishes its ring and "Direct hit", or its cross |

- The stages come from one pure function, `revealStages(ms, decisive)` in `app/utils/reveal.ts`. The director, the board, the clipboard and the sounds all read it, so they cannot drift apart.
- **Skipping** goes straight to the end state: timers stop, the smoke is gone and the mark is there once. A mark the match history already holds is never added again.
- **The decisive reveal** gets a longer hush: 25 % of the reveal's length is added, 0.75 s at the default. It is the second shot of the final or tiebreak round, whatever happens next. Tying it to the end of the match instead would give away a coming tiebreak.

## 4. Steps

Each step ships on its own.

### Step 1. Fixes

- Reproduce the double crater on `/dev/beats`, which first needs an aerial and a recon map board, a weapon switch and a reveal length field.
- `Board.vue`: a skipped or replaced reveal stops its own timers.
- `Scope.vue`: `highp` where the device has it, and the shader receives the age of each impact and flash instead of absolute times.
- Labels go through the same lens as the lines they name.
- The final newspaper sounds like the viewer's result: won, lost or drawn in Classic, by share of targets found in Co-op.

### Step 2. One timeline, and suspense

- Add `revealStages` and move the director, board, clipboard row and announcement onto it.
- Hold the "thinking" dots and the re-planting prompt until the result while a reveal plays. Sending a move still uses the latest state.
- Make impacts identical for hits and misses. The existing smoke grows to cover the point, then clears.
- Default of `impactMs` in `shared/settings.ts` becomes 3000; the dashboard label becomes "Shot reveal, from firing to result".

### Step 3. Explosions in the shader

- **Ground.** The photograph and all craters are drawn once into an off-screen texture, and again only when a shot lands. The scope reads that texture instead of the photograph, so the cost per frame does not grow with the number of rounds. Craters get relief lit from the top left, a pale rim, thrown-up earth and scorched ground.
- **Blast.** Shell or bombs with their shadows, a flash, a dust ring and rolling smoke lit from inside by the fire. A burning hit shimmers with heat.
- **Afterwards.** The three latest hits keep a thin wisp of smoke in later rounds.
- The page's own shell, bombs, bursts and smoke are deleted. `Crater.vue` stays for browsers without WebGL, which show the plain photograph, craters, marks and sounds.

### Step 4. Sound

- **Mixing.** Effects and background each get their own level, then the player's volume, then a limiter so overlapping blasts do not distort.
- **Variety.** Recorded one-shots vary in pitch by up to 6 %, and shots are placed left or right by their column.
- **Background.** It follows the board in view:
  - the desk: faint radio hiss
  - the gun pit: wind and distant guns
  - the bomber: engine drone
- It fades for the hush and while the match is paused, stops when the tab is hidden, and starts only after the first press.
- **Confirming a shot** sounds like loading: a breech closing for the gun, arming switches for the bomber. Only the reveal fires.

### Step 5. The clue giver's payoff

For whoever wrote the clue: the Informant in Classic, the partner in Co-op. Same timeline, seen on the recon map.

- Travel: a pencil line runs from the edge of the map to the point. Blast: the map jolts and dust falls from its folds.
- Hush: the radio crackles. Result: a call types out under the map, "Target destroyed" or "No effect, shot fell at C4", with a red pencil ring or cross.
- In Co-op a hit now reads as success. The flag still moves to its new place afterwards.
- The Agent whose own flag is under fire in Classic keeps the defender's reveal, on the shared timeline.

### Step 6. Rising tension

- Two levels, from the match's own round count: final round, and tiebreak.
- A short card announces the level when the round starts, within the existing round beat.
- The page darkens at the edges, behind the content, so text keeps its contrast.
- A low pulse runs while someone still owes a move, slightly faster in a tiebreak. It stops for the hush.
- The decisive reveal uses its longer hush.

## 5. Risks

| Risk | Answer |
| --- | --- |
| The new shader is too slow on phones | Smoke is computed only near a blast. If a mid-range phone stays under 45 frames per second, the canvas resolution on touch screens drops before any effect does |
| 3.0 s feels long by round five | It is a dashboard setting, and every reveal can be skipped |
| Background sound annoys | It is mixed well below the effects. A separate switch is easy to add if players ask |
| A settings version is already saved | It keeps its saved 2.2 s until an admin changes it; the new default only fills in where nothing was saved |

## 6. Checks

All on a throwaway PostgreSQL, never the production database. The copy under test needs its own `node_modules`: NuxtHub writes the database address into `node_modules/@nuxthub/db`, so a shared folder can point a running test server at production. Check the server's connections before the first write.

- **Unit tests:** stages stay in order and the note ends inside the reveal at 600, 3000 and 6000 ms; the decisive rule for final rounds, tiebreaks and ties.
- **Fairness:** screenshots of a hit and a miss at the same point match in every stage before the result, apart from random grain. The clipboard, announcement, "thinking" dots and re-planting prompt change only at the result.
- **In the browser, each step:** one Co-op and one Classic match, both weapons, at 4×4 and 8×8; skipping in every stage, which must leave exactly one mark; "Reduce effects"; WebGL switched off.
- **Performance:** frame time during a blast with a full match of craters, on a desktop and at phone size.
- **By you:** how it sounds, and frame rate on a real phone. Neither can be judged from here.

## 7. Not included

- Dawn, rain or night conditions, more or sharper aerial photographs, a shader-drawn map or newspaper. These are the natural next plan.
- "Close!" effects for near misses: they would leak how far off a shot was, which the rules hide.
- A 3D scene, constant screen shake or heavier grain: they make the grid harder to read.
