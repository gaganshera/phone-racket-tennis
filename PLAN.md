# Phone-racket tennis: build plan

Two people play tennis on one Mac, each swinging an Android phone as the racket. Players run by themselves, so you
only swing. Swings must feel immediate and be fair to both players.

**Status, 27 December 2026:** steps 1 to 6 are built, tested and on `master`. The owner has played the wall and the computer
on real phones. Still to do: a match with a phone in each hand, the retuned computer levels, and the fair phones check
before two people play for points. This plan is a loose direction, not a strict spec: decide what is really needed.

## Rules for whoever builds this

- On GitHub, use only the `gaganshera` account.
- `gaganshera/phantom-wheel` is there to read and copy from. Never change it.
- Build one step at a time. The owner plays each one before the next is built.
- There is no second person to test with yet. The owner can play both sides, with a phone in each hand.
- Never report a home check as passed unless the owner ran it on the real phones. Simulated phones don't count.
- Numbers marked *(start)* are first guesses. Tune them on recorded swings, not by feel alone.

## Decisions

Settled by the owner:

| Topic | Decision |
|---|---|
| Screen | Split screen, each half looking from behind its own player |
| Step 1 | Measurements plus one ball to hit, with a hit sound and a phone buzz |
| Power | One scale for both players: the same swing speed gives the same power. No practice swings |
| Aiming | By swing, once aim practice has learned it. Until then, or by choice, by timing: early goes cross-court, late goes down the line |

Recommended by the analysis, and not objected to:

| Topic | Decision | Why |
|---|---|---|
| Laptop | Browser game in Chrome | The relay adds little delay, and Phantom Wheel parts can be reused |
| Phones | Small Android app | Chrome blocks motion sensors on plain `http://` pages. An app also gets exact reading times and can keep Wi-Fi awake |
| Connection | UDP from phone to a Node program on the Mac, then a local WebSocket to the page | Browsers can't receive UDP. UDP never stalls to resend old data |
| Pairing | Scan a QR code once, then reconnect automatically | Scan again only if the Mac's address changes |
| Swing detection | On the Mac, the same code for both phones | Fair, and can be tuned without reinstalling the app |
| Judging | By when the swing happened, not when its message arrived | Wi-Fi delay then can't decide a point |

## Known facts

**Equipment**
- 14-inch MacBook Pro with an M3 chip. Its own screen runs at up to 120 Hz; the monitor attached on 26 December runs at 60 Hz.
- Rackets: a Samsung Galaxy M21 (SM-M215F, Android 12, One UI 4.1, so no Auto Blocker) and a Pixel 2 XL (Android 11).
  All on one home Wi-Fi.
- The Samsung runs the racket app. Asked for 200 readings a second, it sends about 250. Its gyroscope (ICM42605M) stops at
  1,000°/s and its accelerometer at 8 g, so full power is 900°/s and faster swings are cut off.
- The Pixel runs it too, at about 200 readings a second. Its gyroscope (LSM6DSM) also stops at 1,000°/s, and its
  accelerometer at 16 g.
- UDP from the Samsung works, with 11 readings lost in its first session, and from the Pixel.
- Both phones lying still on 5 GHz: usual worst gap in a second 10 ms (Samsung) and 16 ms (Pixel), longest 69 ms. The Pixel
  also has spells of a few seconds with 55 ms gaps, cause unknown.

**Android**
- Apps targeting Android 12 or later get at most 200 readings a second unless they declare
  `HIGH_SAMPLING_RATE_SENSORS`. Asking for more without it throws a `SecurityException`. Turning off microphone access
  in the phone's quick toggles also slows the sensors. ([source](https://developer.android.com/develop/sensors-and-location/sensors/sensors_overview))
- Android 11's rules only require an accelerometer to reach 4g. They set no minimum gyroscope range for ordinary
  phones, and merely recommend that reading times be accurate to within 100 ms. So measure ranges and timing on both phones.
  ([source](https://android.googlesource.com/platform/compatibility/cdd/+/refs/tags/android-11.0.0_r19/7_hardware-compatibility/7_3_sensors.md))
- Wi-Fi low-latency mode needs a Wi-Fi lock, the app in front, the screen on, and a network with internet access.
  ([source](https://source.android.com/docs/core/connect/wifi-low-latency))
- Apps targeting Android 17 (level 37) need a permission to reach the local network. Target level 36 to avoid it.
  ([source](https://developer.android.com/privacy-and-security/local-network-permission))
- Samsung phones released with One UI 6.1.1 or later block sideloaded apps by default, through Auto Blocker.
  ([source](https://www.samsung.com/au/support/mobile-devices/protect-your-galaxy-device-with-the-new-auto-blocker-feature/))

**Mac**
- Some Mac owners report regular Wi-Fi delays linked to AirDrop.
  ([source](https://discussions.apple.com/thread/254004510))
- **This Mac has regular delays.** Measured on 26 December with the Samsung lying still: messages stopped for about 94 ms in
  every second (longest 101 ms). Mac to router was equally bad (89 ms at worst) while phone to router was fine (8.5 ms at
  worst), so the stall is on the Mac's side. **AirDrop's radio link (`awdl0`) causes it:** with it off, the usual worst gap in a second
  fell from 94 ms to 9 ms (longest 62 ms in 37 seconds). macOS may turn it back on, so the game warns at startup.

**Relay speed:** UDP to Node to a Chromium page and back took 0.63 ms typically and 1.02 ms at the 99th percentile
(4,000 messages). That was in a Linux cloud container, not on the Mac.

## Step 1: swing test with one ball

### Layout

```
server/      Node program: serves the page and the app download, receives UDP, relays to the page, saves recordings
shared/      Swing detector, clock matching, message format. No browser or Node code, so it is easy to test
web/         The page: pairing, live readings, one-ball scene, checks
android/     The racket app, in Kotlin
tools/       Pretend phone, which replays recordings with added delay and loss
tests/
recordings/  Raw motion from real swings
results/     One JSON file per check run
```

Use TypeScript, Vite, Vitest and three.js, as Phantom Wheel does. One command, `npm start`, runs everything on the Mac.

### Build order

- [x] **1. Messages and relay.** The Mac listens on TCP 8000 (page and app download) and UDP 8001 (phones).
  - Pairing details in the QR code: the Mac's address, port and a random key. Ignore messages without the key.
  - Phone to Mac, one message per gyroscope reading: key, player, sequence number and the last 8 readings *(start)*.
    Each reading has its sensor time in nanoseconds (64-bit), rotation x/y/z and the latest acceleration x/y/z.
  - The Mac drops readings it already has, so a lost message costs nothing if a later one arrives.
  - Mac to phone: clock questions, and buzz commands sent 3 times with an ID so the phone buzzes once.
- [x] **2. Pretend phone.** Replays a recording or a made-up swing over UDP, with settable delay, jitter, loss,
  clock offset and drift. Everything below is tested with two of these before real phones.
- [x] **3. Clock matching.** About 10 times a second, the Mac asks each phone for its time and trusts the quickest
  round trips. Convert every sensor time to Mac time, and allow for slow drift. Match the page's clock to Node's the same way.
- [x] **4. Racket app.**
  - Minimum Android level 29, target level 36.
  - Declare `HIGH_SAMPLING_RATE_SENSORS`, and ask both phones for exactly 5,000 µs (200 a second) so they are treated alike.
  - Use the uncorrected sensor `timestamp` from each reading, not the time it was received.
  - Hold a `WIFI_MODE_FULL_LOW_LATENCY` lock and keep the screen on. Full screen, ignoring touches made by the grip.
  - Large connection status in each player's colour. Report battery, sensor names and `getMaximumRange()`.
  - Scan the QR code in the app, with typing the address as a fallback. Try Google's code scanner first
    (`play-services-code-scanner`); its needs were not checked, so use a bundled scanner if it is unsuitable.
  - Sign every build with one test key kept in this private repo. Otherwise a build from another machine won't install
    over the old one.
  - Commit the finished APK so the Mac can offer it at `/app`, with a QR code to install it. The Mac needs no Android tools.
- [x] **5. Swing detector** (details below), with tests.
- [x] **6. One-ball page.** Split screen, one ball per player, arriving on a steady beat. Hit sound, buzz and
  early/late/perfect feedback. Plain graphics are fine.
- [x] **7. Checks page.** Runs and saves every check in the table below, showing pass or fail against its target.
- [x] **8. Instructions.** README steps for installing, pairing and running each check at home.

### Swing detector

1. Track which way is up by combining gyroscope and accelerometer. Rely on rotation for the swing itself, because the
   accelerometer may hit its limit.
2. Measure rotation around the vertical for direction, and total rotation without the wrist twist (around the phone's
   long side) for speed.
3. **A forehand backswing turns the same way as a backhand swing.** Rotation alone can't tell them apart. The game
   must tell the detector which side the ball is coming to, and whether the player is left-handed. In step 1 the ball
   always comes to the forehand, with a key to switch sides.
4. **Start:** forward rotation above 220°/s for 2 readings. The player on screen starts swinging now.
5. **Hit:** the moment of fastest rotation, which must pass 340°/s. Confirm it once the speed has fallen for
   3 readings or below 85% of the peak *(start)*, and estimate the peak between readings. The phone must have turned at
   least 20° *(start)*, so a knock doesn't count. Below 600°/s the speed must also fall by 6%, because swings can waver.
   Tuned on 48 real swings on 26 December, kept in `recordings/` and replayed by `tests/recorded.test.ts`: the first
   guess of 400 missed six gentle ones. At 260, the racket coming back to the front after a backswing counted as a swing
   (up to 325°/s), so 340 is the balance: it misses the three gentlest.
6. **Re-arm:** after 250 ms and once below 150°/s *(start)*, so the follow-through and buzz don't count as another swing.
7. **Power:** speed at the hit, on one scale for both phones. Full power is reached at or below 90% of the lower of
   the two phones' maximum ranges *(start)*. If one phone reads differently, correct that phone, never the player.

### Timing rules

- A hit counts if it is within 120 ms of the ball's arrival, and is perfect within 40 ms *(start)*.
- Wait up to 100 ms after the last chance to hit before calling a miss, so a late message still counts *(start)*.
- One screen-delay setting shifts judging equally for both players.
- Save the raw motion of every swing with its result, to tune the detector and to study aiming.

### Automated tests

- Made-up and recorded swings: right count, hit time and speed. Forehand, backhand, left-handed, backswing only,
  walking, bouncing on the spot, knocks, and speeds beyond the sensor's limit.
- The same swing through two pretend phones, one with bad delay, loss and clock offset, gives the same result.
- Clock matching stays within 2 ms with drift and uneven delay *(start)*.
- A browser test with two pretend phones: pair, hit, miss, disconnect, reconnect.

### Checks at home

**Decided on 27 December:** these no longer hold up later steps. Ordinary play now records swings, misses and Wi-Fi gaps.
Only the fair phones check is still wanted, with about 20 swings, before two people play for points.

The targets are judgements, to adjust after the first session. For fair phones, "within" is
counted as 19 swings in 20; the largest differences are shown too.

| Check | How | Target |
|---|---|---|
| Swings count | 100 swings per person, one per beep | At least 98 detected, none counted twice |
| No false swings | 5 minutes of walking, waiting and backswings | At most 1 |
| Delay | Knock the phone on a table; the screen flashes. Film both in slow motion with the other phone | Usually under 70 ms; 19 in 20 under 100 ms |
| Fair phones | Strap both phones together, 100 swings | Hit times within 10 ms, power within 5% |
| Steady connection | 10 minutes of play with both phones | No gap over 100 ms |
| Feel | Both players play, swap phones and play again | Neither can tell which phone is better |

- A real swing takes slightly longer than a knock, because its peak must be confirmed. Report that extra time separately.
- **Fair phones is essential**, since both players share one power scale. If the hit times differ by a steady amount,
  correct for it per phone and run the check again.
- If the delay target is missed, find which part is slow before changing anything. Consider a native engine only if
  drawing in the browser is the cause.

## Step 2: practice wall

- [x] Ball flight, bounce, net and lines, with a player who runs to the ball (`shared/flight.ts`, `shared/wall.ts`).
- [x] A wall at the far end that sends every good ball back, to forehand and backhand. One phone, whole screen.
- [x] A record of Wi-Fi gaps during play (`results/connection.jsonl`).
- [x] The owner has played it, backhands included: 77 of 83 balls hit, 24 of 25 backhands, and "it felt good".

**Done when** the owner can keep a rally going, backhands included, and lost balls feel like their own doing.

## Step 3: two players

- [x] Both players hitting to each other on the split screen, aiming by timing (`shared/match.ts`).
- [x] Pause when a phone disconnects or its app leaves the front.
- [ ] The fair phones check, with both phones held together for 20 swings.
- [x] Automatic matches between two computer players, checking that neither side has an advantage.
- [ ] The owner has played both sides, with a phone in each hand.

## Step 4: matches

- [x] Serves and scoring, with short matches (`shared/score.ts`). A serve is an ordinary forehand swing for now: a real
  overhead one turns the phone differently and needs recordings first.
- [ ] The owner has played a match.

## Step 5: computer opponent

- [x] Easy, Medium and Hard, for playing alone (`shared/computer.ts`). Tuned so that the owner's swings
  from their first matches win about 86%, 50% and 24% of matches.
- [x] The owner has played the computer: 101 of 110 balls hit. The levels were too hard then, and hard swings flew long too
  often; both are fixed. How each point ends is now saved in `results/points.jsonl`.

## Step 6: looks and sound

- [x] Music, crowd, an umpire who calls the score, and hit effects.
- [x] A golden-evening stadium by the sea (`web/look/`), sculpted players with real strokes, and a game menu. Sharpness drops
  by itself if the Mac can't keep up. Measured on 27 December: 60 pictures a second without a miss, and
  23 to 31 ms from a swing's peak to its picture.
- [x] The owner has seen it: "Looks good now."

## Aiming by swing

- [x] Studied 252 recorded swings. None was aimed, yet the heading at the hit varies by 29 to 36 degrees, while the whole
  court is only about 11 degrees either way. So no fixed rule can work: the game learns each player's own aimed swings
  (`shared/aim.ts`), from what is known by the moment of the hit.
- [x] Aim practice: 40 swings to learn from, then 20 it has never seen as proof. Learning from made-up targets scores 50%.
- [x] The owner did two rounds on the Samsung: 39 of 40 test swings went the right way. A stricter test, with each of all 120
  swings hidden from the learning in turn, gives 90% of forehands and 98% of backhands. Made-up targets give 50%. Backhands
  are read from the racket's motion alone; forehands lean partly on timing, and those aimed left are the weakest.
- [x] The owner played a match with it on Easy, won 2-1, and called it really good. Kept, and now the default.
  A phone and hand without aim practice, or read badly in it, aims by timing.
- [ ] Forehands are read less firmly than backhands: in that match 23 of 50 came out near the middle, against 3 of 23. The
  recording can't say how many of those were meant to go wide.
- [ ] It reads left or right, not an exact spot. Targets at more places in aim practice would show whether it could.

## Playing online (branch `online`)

- [x] Netlify rather than GitHub Pages: phone and computer need a small meeting point to find each other, which Pages can't
  run, and Pages would need a public repo on the free plan.
- [x] The phone's browser as the racket (`web/online/racket.ts`), over a direct connection that behaves like UDP. The swing
  code is shared with the local game (`shared/hub.ts`).
- [x] The owner's recorded swings, cut down to what a browser reports, give the same hits. Tested with a pretend phone only.
- [x] Version 1 (tag `online-v1`) on the owner's Samsung: "almost as good as the app, but still there is a bit of lag".
- [x] Where the lag is, measured on that Samsung: a reading is usually 6 ms old when the page gets it, then 5 ms over Wi-Fi.
  With only 60 readings a second, a hit is noticed about 28 ms after it happens, against 15 in the app. The phone was on
  mute, so Chrome didn't buzz.
- [x] Version 2 (tag `online-v2`): hits are judged by when the phone measured them. Guessing the hit before the fastest
  moment was tried on the recordings: 3 ms sooner, but three times as many badly timed hits, so it was left out.
- [x] The owner played version 2 with the phone off mute, and it felt better than version 1.
- [x] `npm run online` plays it straight after cloning, with nothing on the internet.
- [x] Published at https://phantom-open.netlify.app, by hand from this branch: pushing doesn't update it. The connect, rally and
  reconnect test passes there, and the owner's Samsung connects as fast as before (nobody has swung it there yet).
- [ ] Turn off the "Powered by Netlify" badge. It covers Blue's connection sign, and a thumb could hit it on the phone.
- [ ] Try the Pixel.
- [ ] Try an iPhone. The page asks for motion access there, and iPhones can't buzz.

## What to reuse from Phantom Wheel

Read at commit `be890ec`. Copy files in, and keep the credits for any sounds used (`public/sounds/CREDITS.md`, all CC0).

| Take | From | Watch out for |
|---|---|---|
| Sound player: varied hits, echo, music that steps back | `src/game/sound.ts` | Remove the engine sounds |
| Sky, light and final picture effects | `src/game/skies.ts`, `sky.ts`, `ScenePass` in `scene.ts` | Drawn twice in split screen |
| Automatic sharpness | `src/game/sharpness.ts` | Tuned for 60 pictures a second; adjust for a 120 Hz screen |
| Confetti, textures, menu style | `src/game/confetti.ts`, `textures.ts`, `src/style.css` | |
| Test approach: simulated play to prove fairness | `tests/race.test.ts` | |

Leave the car, road, camera tracking and gesture detection. Its `PushDetector` waits 50 ms before reacting, which is
too slow for a swing.

## Installing

- **Mac:** Node and Chrome, probably there already from Phantom Wheel. Allow incoming connections for Node if macOS
  asks. No Android Studio or game engine.
- **Phones:** only the racket app. Allow installs from Chrome when asked. On the Samsung, Auto Blocker may need turning off.
- **Building the app in a cloud session:** Java 21 is there, but the Android tools are not. `dl.google.com` is allowed in the
  owner's Default environment. Install the command-line tools, platform 36 and build tools, and use a Gradle
  wrapper version that suits the Android plugin.

## Still to find out

- What causes the Pixel's spells of 55 ms gaps. Bluetooth and Wi-Fi scanning are the first things to test.
- Whether 340°/s keeps false swings out. The first No false swings check, stopped early at 260°/s, counted 7.
- What causes bursts of Wi-Fi gaps, up to 188 ms, on both phones. On 27 December they came for about a second every two
  minutes and cost no balls. The Mac's and phones' own logs didn't show a cause.
- Whether the connection stays steady for 10 minutes, with both phones and `awdl0` off.
- Whether to play on the Mac's own 120 Hz screen or the 60 Hz monitor. The Mac's own should feel quicker.
- Whether a TV will be used. If so, use its game mode and set the screen delay.

## At home

Use wrist loops or grippy cases and leave space between players. Turn on Do Not Disturb on both phones.
