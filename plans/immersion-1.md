# Immersion 1: the war room

The game plays as a 1940s signals operation. Informants are Allied spies behind enemy lines; Agents are the crews who act on what they send. The rules, the server and the scoring do not change. This is presentation only.

## 1. Decisions

| Topic | Decision |
| --- | --- |
| Informant station | A spy's desk: typewriter, recon map (the grid with the flag), newspapers, telegraph key. The same in every match. |
| Agent station | A gun pit or a bomber, chosen at random per match. The two lanes of a match never get the same one, so Red and Blue (or the two Co-op partners) always differ. |
| How the tool is chosen | Derived from the match id (`(first byte of the id + lane) % 2`), so every client agrees without a server change. |
| Typing a clue | A real text field (any language, any keyboard) dressed as an Enigma-style machine: keys and lamps light as letters are typed, typewriter sounds play. |
| Ceremony | Plays in full every round. A click, Space or Escape skips it. "Reduce effects" collapses it to a short fade. |
| Aiming | Always through the weapon's optics, drawn by a WebGL shader under the grid: periscope (round aperture, lens distortion, crosshair) or bombsight (glass, drifting clouds). The clue stays in the receiver above. Without WebGL the plain photograph shows. |
| Confirming a target | Pick a point to mark it; pick the marked point again to confirm. No separate button. |
| Phones | Portrait and landscape both work. The grid is sized from the shorter side of the screen. |
| Sound and art | Sourced samples and illustrations, free licences first (CC0, then CC BY). A paid asset is only bought after the price is agreed. Every file is listed with its source and licence in `public/media/CREDITS.md`. Sound respects the existing mute switch and starts only after the first interaction. |

## 2. Slices

Each slice is playable on its own.

### Slice 1. One grid at a time, confirm by picking twice, clipboard record (built)

- Co-op shows a single board: the player's own target until their clue (or a new flag) is sent, then the board they guess on. A reveal switches to the board it plays on. The partner's clue is announced but stays unread until the player's own clue is sent.
- The Fire and Plant buttons are gone. The first pick marks a point and can be moved; the second pick of the same point confirms.
- The record sheets per guesser (built by sync-1) get the clipboard look: clip, ruled paper, handwriting.

### Slice 2. The informant's desk (built)

- Desk scene around the existing clue field: typewriter with a lampboard, the recon map, a folded newspaper, the telegraph key.
- Typing: key and lamp light per letter, typewriter key and carriage sounds.
- Sending: the sheet tears off, the text scrambles into cipher letters, then turns into Morse dots and dashes that leave through the telegraph key with its tone.

### Slice 3. The agent's station, the periscope and the impact (built)

- Waiting: the station (receiver, clipboard, the tool's controls) with no grid.
- Receiving: the printer taps out Morse, which resolves into cipher text and then into the clue.
- Aiming: the sight is always the periscope (gun) or bombsight (bomber) over the aerial photograph, rendered by `Game/Scope.vue` (a fragment shader with grain, flicker, muzzle flash and impact shockwaves). Craters, marks and the grid sit above it in the page.
- Reveal, when every shot is in: the gun fires, loudly, and leaves one large crater; the bomber's stick of bombs falls away and drifts onto the target, leaving several small ones. A hit and a miss look and sound different.

### Slice 4. The newspaper (built)

- The last round ends on a front page: headline for the result, the score, the round-by-round record as the report, and an illustration per outcome.
- An abandoned match gets a short "operation called off" notice instead.

## 3. Constraints

- Server-confirmed state stays the source of truth: nothing in a ceremony may show a result before the server sent it.
- Every scene keeps a keyboard path and screen-reader text; the ceremony is decoration over the existing live announcements.
- The inactivity timer keeps running during a ceremony, so no ceremony may block input for longer than it plays.
- The synthesised sounds stay as the fallback when a sample fails to load.

## 4. Checks per slice

- Two browser sessions on a throwaway database: one Co-op and one Classic match, on a desktop and a phone-sized viewport in both orientations.
- "Reduce effects" on: every ceremony collapses and the match is still playable.
- Keyboard only: one full round.
