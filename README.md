# phone-racket-tennis

The game is called Phantom Open: tennis on a Mac, with an Android phone as the racket. See [PLAN.md](PLAN.md) for the whole
plan. You can play a match against the computer or on two phones, or practise against a wall.

## Play in the browser, with nothing on the phone

**Play now: https://phantom-open.netlify.app** Open it on a computer, choose **Connect your phone**, scan the code with an
Android phone or iPhone on the same Wi-Fi, and tap **Start** on the phone. Take the phone off mute to feel the hits.

To run it from your own computer instead, you need [Node](https://nodejs.org) 22.12 or newer, a computer, and an Android phone or iPhone on the same Wi-Fi.

```bash
git clone -b online https://github.com/gaganshera/phone-racket-tennis.git
cd phone-racket-tennis
npm run online
```

The first time, it also installs what it needs. The game opens in your browser. Choose **Connect your phone**, scan the code
with the phone's camera, and tap **Start** on the phone.

The phone first says the connection isn't private, because your computer made its own certificate. Tap **Advanced**, then
**Proceed**. If your computer asks whether to allow incoming connections for Node, choose Allow. Take the phone off mute to
feel the hits.

The rest of this page is about the version with the Android app, which is a little quicker, unless it says otherwise.

## Start the game with the Android app

You need Node 22 and Google Chrome.

```bash
npm install
npm start
```

The page opens in Chrome. If macOS asks whether to allow incoming connections for Node, choose Allow. If port 8000 is
busy, the page moves to the next free port. The phones always use UDP port 8001.

## Set up each phone, once

1. Put the phone on the same Wi-Fi as the Mac.
2. On the Mac, choose **Connect phones** in the menu. Scan the code at the bottom with the phone's camera and download the app.
3. Open the download. If asked, allow installs from Chrome.
4. Open **Tennis racket**, tap **Scan the code**, and scan the Red or the Blue code. The first scan may have to download
   Google's scanner. If it won't start, tap **Type the address** and type the line under the code.
5. The phone turns red or blue and says Ready.

It reconnects by itself from then on. Scan again only if the Mac's address changes: hold **Hold here to pair again** for
a second and a half first.

## Before playing

On this Mac, AirDrop's radio link makes Wi-Fi stall about once a second. Turn it off before you play or run the checks:

```bash
sudo ifconfig awdl0 down
```

AirDrop and similar features stop until you run the same command with `up`. macOS may turn the link back on by itself, so
the game says so at startup if it is on. A network cable to the router should avoid this, but hasn't been tried.

Turn on Do Not Disturb on both phones, put on a wrist loop, and leave space between you.

## Match

Choose **Play the computer** (one phone, three levels) or **Two players** (split screen) in the menu. Press
**Start match**, or the space bar to start, pause and go on.

- After each hit a small meter shows how early or late you were. The middle band is perfect.
- Swing as the ring closes on the ball, for the serve too. A serve is an ordinary forehand swing. Letting the toss drop
  costs nothing.
- Your player runs by itself. Early sends the ball across the court, late down the line. A ball placed well enough can't
  be reached.
- Games go 15, 30, 40 with deuce. If both players are one game from winning, a tie-break to 5 decides.
- If a phone disconnects, the match waits for it and plays the point again.
- To play both sides alone, hold a phone in each hand and choose left-handed for the left one.

## Playing online

There is also a version for the internet, with nothing to install: people open the game on a computer, scan a code, and the
phone's own browser becomes the racket. It works on Android and iPhone. The two devices find each other through a small
meeting point on Netlify (`netlify/functions/meet.ts`), then talk directly, so they should be on the same Wi-Fi. Swings and
aim practice stay in that computer's browser.

- `npm run online` plays it from this computer (`server/online.ts`), without the internet version.
- `npm run build:online` builds it into `dist-online`, and `netlify.toml` tells Netlify how.
- Browsers report motion 60 times a second, not 250 as the app does. The page fills in between, and on 600 recorded swings
  that finds the same hits, usually within 3 ms.
- Chrome on Android also says when each reading was measured, so hits are judged by when they happened. Other browsers
  don't, so there a hit can be judged up to about 10 ms late.
- Chrome on the owner's Samsung doesn't buzz while the phone is on mute, though the app does.

The version on this Mac works as before, with the racket app.

## Aiming

Shots are aimed **by swing**: the ball goes left or right, the way you swing, and badly timed shots drift wide.

Do **Aim practice** first, once for each phone and hand. For about three minutes you hit towards a glowing target, the game
learns what your aimed swings look like, and then it tests itself on new ones and tells you honestly how often it was right.

Until then, or if it can't read your swings well enough, that phone aims **by timing**: early goes across the court, late
down the line. To always aim by timing, switch **Aim** in a match or at the wall.

## Practice wall

Choose **Practice wall** and your phone, and press **Start**. The wall sends every good ball back and your player runs to it, so
you only swing. A label says whether to hit a **Forehand** or a **Backhand**; swing as the ring closes on the ball.

- Early goes across the court, late goes down the line. More than about 107 ms off goes wide.
- A harder swing goes deeper and comes back quicker, but a full swing needs good timing or it flies long.
- A soft swing that is badly timed goes into the net.
- The big number counts the balls you hit in a row. **Full screen** makes everything bigger; press Esc to leave it.

## Warm-up

Hold the phone like a racket handle, with its long side pointing along the racket. Open **Warm-up** and press **Start**. One ball for each phone arrives on a steady beat.
Swing as the ring closes on the ball. Early sends the ball cross-court, late sends it down the line.

- `Q` and `P` switch Red and Blue between forehand and backhand. The game must know which, because a forehand backswing
  turns the same way as a backhand.
- Tick the box for a left-handed player.
- **Screen delay** moves the timing equally for both players. Use it if everyone seems late, such as on a TV.

## Checks at home

These are optional: ordinary play already records every swing in `recordings/`, balls missed while the phone was moving, and
how the Wi-Fi did in `results/connection.jsonl`. Open **Checks** when something feels off. Each run is saved in `results/`.

| Check | What to do |
|---|---|
| Swings count | Each person presses their colour and swings once at each beep, 100 times |
| No false swings | Press Start. For 5 minutes, walk, wait and make backswings, without swinging forward. Keep a phone that makes backswings in the hand set on the Warm-up page. The check ends by itself |
| Delay | Press Start and darken the room a little. Film the phone and the screen together in slow motion while knocking the phone on the table 20 times. Count the frames from each knock to its flash, type them in, and press Finish |
| Fair phones | Hold both phones together in one hand, facing the same way. Rubber bands help. Set the same side and hand for both on the Warm-up page. Press Start and make 20 swings, about 2 minutes. If it offers to correct the Blue phone, accept and run it again |
| Steady connection | Press Start and play about with both phones for 10 minutes |
| Feel | Play, swap phones, play again. Then both answer |

Keep the Checks page in front while a check runs. Pretend phones, quick mode and checks stopped early never count.

## Looks and sound

The stadium, players and sounds are all made by the game's own code in `web/look/` and `web/sound.ts`; there are no 3D
model files. The golden evening comes from Phantom Wheel, and so do the two songs (CC0, see `web/public/music/CREDITS.md`).
Music and the umpire's voice can be switched off in the menu. The picture gets less sharp by itself if the Mac can't keep up.

## For whoever builds this

```bash
npm test               # swing detector, clocks, judging, relay
npm run build && npm run test:browser   # the page in Chrome, with two pretend phones
npm run phone -- --player 2 --delay 20 --jitter 30 --loss 0.1   # a pretend phone for a running game
npm run phone -- --player 1 --replay recordings/FILE.jsonl      # swings from a recording
android/build-app.sh   # builds android/racket.apk; needs the Android SDK and Java 21
```

`npx vite web` and then `/studio.html` shows the stadium from any angle and strokes as film strips, such as
`/studio.html?strip=backhand&views=0,2.1,19,0,1.05,13,56`.

Add `?quick` to the page's address to shorten the checks while working on them.
