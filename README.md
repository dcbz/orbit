# Orbit Snake

A 3D snake game for the browser, built with [three.js](https://threejs.org/) and [Vite](https://vite.dev/).

**▶ [Play it on GitHub Pages](https://dcbz.github.io/orbit/)**

Steer the snake, eat, grow, and thread the lanes. Some arenas regenerate their
routes each run. Learn the landmarks and recurring hazards in the others.

Five arenas to play in, each with its own hazards: **Neon Reef** with rising
bubbles, schooling fish, seagrass and snapfish. In **Crystal Cavern**,
your flashlight reveals fruit, fireflies, mineral beds and diving bats. In
**Cloud Garden**, weave between the branches of a roof-high oak while
butterflies drift over flower beds and birds patrol overhead. **Frost Igloo**
is a glowing ice-block dome with snowy pine groves, two ice forts, and an arch
with a high fruit route. Weave around the trees or fly through the fort gates.
A bell and a dotted arc warn you before a fort lobs a snowball. Hits slow you
briefly. Seal pups slide around the edge, and ice hawks patrol as solo runs
advance. In **After Hours**, time your dives across two lanes of moving cars,
cut through alleys past trash cans and crouching cats, or climb above the
pedestrian bridge to collect rooftop starfruit.

In solo play, catch another fruit within six seconds to extend your chain. Consecutive catches earn an extra 5, 10, then 15 points. Gold arcs around available fruit show how much time you have left. In Crystal Cavern, fruit only shows its arc in your flashlight beam. Advancing a stage brings a golden starfruit into play. Collect it for 25 extra points. Double also multiplies the bonus.

## Progress and wardrobe

Open **Progress** from the main menu or a paused solo run. Each habitat awards stars when your solo high score reaches 500, 1,000, and 2,000 points. Three stars unlock that habitat’s gear. Defeating patrols with the Beam and Bomber also earns achievements and gear.

Each class earns **Specialist** at 2,000 points and **Master** at 5,000 in a single solo run on any habitat. **Progress → Achievements** shows the highest score for each class.

Open **Wardrobe** to try scale colors, headgear, and companions together. Drag the snake to turn it and choose **Save look** to wear the combination in solo and multiplayer. Locked items can be previewed before they’re earned.

**High Society** unlocks the Top Hat & Monocle when you reach 10,000 points in a single solo run in any habitat.

**Grand Tour** unlocks Pip, a little penguin wearing a top hat and monocle, once you earn three solo stars in every habitat. Existing solo scores count toward the achievement.

**Pirate Captain** is a separate multiplayer achievement. Earn five rival knockouts or Deathsnake wins in any combination to unlock the Pirate Tricorn & Patch. A Deathsnake win adds a mark if you made no knockout in that round. A rival leaving the room gives no win credit.

Each solo habitat has a timed **SNAKE** letter hunt. Collect S to start the timer, then collect N, A, K, and E in order. When time runs out, all five letters respawn and your attempt starts over at S. Complete the hunt to remove the letters from that habitat and unlock its pet.

| Habitat | Pet |
| --- | --- |
| Neon Reef | Inky, a baby octopus |
| Crystal Cavern | Echo, a bat pup |
| Cloud Garden | Hazel, a baby owl |
| Frost Igloo | Snowdrop, a baby seal |
| After Hours | Marmalade, a ginger kitten |

Three stars in After Hours unlock the **Executive Fedora & Tie**. If you previously finished the Cloud Garden hunt, Hazel is already available and you keep Marmalade.

Choose a companion in **Wardrobe**. Pets ride behind the head alongside your equipped gear in solo and multiplayer.

## Controls

| Key | Action |
| --- | --- |
| Arrow keys / WASD / touch joystick | Steer |
| Space / P | Pause · resume |
| R | Restart the run |
| F | Toggle fullscreen (locks the page against text selection) |

Note: browsers reserve `Esc` to leave fullscreen, so use `Space` or `P` to pause while fullscreened.

## Development

```sh
npm install
npm run dev        # Vite dev server (with LAN race rooms, see below)
npm run build      # static build in dist/
```

## Play with friends

1. Open [Orbit Snake](https://dcbz.github.io/orbit/) and tap **Multiplayer** on the start screen.
2. Choose **Harvest Race** or **Deathsnake** and tap **Create room**, then **Copy invite** and send the link to a friend.
3. Your friend opens the link and taps **Join**. They can also enter the six-character room code in Multiplayer.
4. Each player taps **Ready up**. Once everyone is ready, the host can start the round. Rooms hold two to four players. Ready up again before a rematch.

The room uses the host's currently selected solo arena, including its terrain layout. Each player has a distinct snake color, and active power-up effects are visible to everyone.

**Deathsnake** ends at the first crash. Each snake grows four segments per fruit and one every four seconds, up to 240. Hitting a rival, your own body, terrain or the boundary is fatal. Head-on contact eliminates both players. Everyone still alive shares the win, and simultaneous elimination is a draw. The arena shares one Fruit Magnet and one Speed Burst. The magnet draws nearby fruit toward the snake that picked it up.

**Harvest Race** ends at 100 points. Collisions cost 10 points and send you back to your starting lane.

**Iron Reliquary** is available in solo and multiplayer. Its six walls warn before closing from 52 to 18 metres across. The walls slide your body and tail inward, and touching one with your head counts as a crash. Earn three solo stars to unlock the **Reliquary Crown**, or finish the 18-second SNAKE hunt to unlock **Tiny Cthulhu**.

Choose **Bomber** under **Classes**, then press **Shift** or tap the arena away from the joystick to mark your head's current position. The bomb appears at that spot when your tail passes it. The five-second fuse and ten-second cooldown start when it appears. A blast defeats solo patrols and takes up to eight segments and 20 points from each snake it catches, including the Bomber.

Look for a branching crack in the terrain. A bomb opens it and reveals a fruit cake worth 25 bonus segments, plus 1,000 points in solo and Deathsnake or 35 in Harvest Race before bonuses. Once someone takes the cake, fly toward either opening to ride to the other side. Riders can pass through each other inside the tunnel.

Choose **Riftwalker** and aim at scenery with your snake's head. Press **Shift** or tap the arena away from the joystick to fire. Shots fly until they meet scenery, and a clear surface has enough room for a portal. Fire at two surfaces to link them and see through either opening. The first matches your snake's color and the second uses its complementary hue. Any snake can fly through and keep its speed. Further shots replace the portals in order. The pair stays open for 20 seconds after the last successful impact.

Two tabs of the same browser can room together instantly (they skip WebRTC and talk through the browser itself). If the first cross-device connection stalls, the browsers retry automatically; after about half a minute the dialog says so plainly instead of waiting forever. Keep the host’s tab open during the race; if it loses focus there may be a slight limp while other players’ packets pump the simulation along. On GitHub Pages the host’s browser runs the room. PeerJS Cloud helps the browsers establish a direct WebRTC connection. Networks that block peer-to-peer UDP entirely (some mobile carriers and corporate VPNs) can’t form rooms this way — for those, use the dedicated WebSocket server below.

## Run a dedicated race server

The "Race" mode syncs players through a small WebSocket server (`server/`), which
is included for running the game on your own machine or LAN:

```sh
npm run build
npm start          # serves dist/ + race rooms on http://<host>:4173
```

To use a dedicated server for the Pages build, host the Node
server behind HTTPS and set the Actions repository variable `ORBIT_PUBLIC_RACE_URL`
to its public WebSocket endpoint (for example, `wss://your-host.example/race`).
Redeploy Pages after changing the variable. This URL is visible to every player,
so it must contain no credentials.

## Sound

Music and effects start on your first click, tap, or keypress — browsers block
audio before that (the speaker button stays dimmed until sound is live). On
iPhone/iPad the physical silent switch also mutes WebAudio: flip it off or use
headphones.

## Deployment

Pushes to `main` build the site and publish it to GitHub Pages via
[`.github/workflows/deploy.yml`](.github/workflows/deploy.yml).

<details>
<summary>Title artwork credit and generation prompt</summary>

The [reef title illustration](public/textures/title-reef.webp) was created for Orbit Snake with the built-in OpenAI image generation tool. The gameplay scenes use real-time three.js geometry.

> Create wide landscape key art for Orbit Snake, an underwater arcade game. A single emerald tree python swims in a loose S-curve through a luminous turquoise reef toward one small red apple. Frame its sculpted green head and golden eye at 65% across and 45% down, with the arcing body stretching back toward the darker left. Finely patterned jade scales, rounded snout, pale cream jaw, sunbeams and restrained coral silhouettes. Painterly 3D game cover art with bold shapes readable at thumbnail size. No lettering, UI or border.

</details>
