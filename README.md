# Santa Ride

Secret Santa mobile browser game: Santa steals a motorbike from a garage, then dodges traffic on country lanes. Babylon.js + Vite + TypeScript.

## Run (dev, hot reload)
    docker compose --profile dev up -d
Open http://localhost:5173. Stop with `docker compose --profile dev down`.

## Run (prod-like, nginx)
    docker compose --profile prod up -d --build
Open http://localhost:8080. Stop with `docker compose --profile prod down`.

## Build without Docker
    npm install
    npm run build      # output in dist/

## Testing on your phone
Find the PC's LAN IP with `ipconfig` (IPv4 Address, e.g. 192.168.x.x), then open `http://<LAN IP>:5173` on a phone on the same Wi-Fi.
If it won't load, allow port 5173 through Windows Firewall for Private networks.

**Tilt controls need HTTPS.** iOS only gives tilt data on an HTTPS page, after a tap. Plain LAN http works for touch, not tilt. For tilt, use a temporary HTTPS link, e.g. `cloudflared tunnel --url http://localhost:5173`.

## Folders
- `src/main.ts` engine start + tap-to-start overlay
- `src/scenes/` intro cutscene, game
- `src/input/` touch and tilt
- `public/assets/` models (glTF/GLB) and audio

## Hosting later
Static `dist/` can go on GitHub Pages or Cloudflare Pages for free, or behind the existing danmoulson.com tunnel.
Put the final URL in a QR code on the present.
## Driving controls

After the intro cutscene ends, `startGameplay()` (in `src/main.ts`) switches to the game scene. The bike speeds up from standstill to cruise over about 2.5 s, then holds that speed.

- **Phone tilt** steers and leans the bike. It works with the phone held in portrait or landscape. Wherever you're holding the phone when gameplay starts counts as straight ahead. To recalibrate, press and hold the screen for about 1 s. Add `?invert=1` to the URL if steering goes the wrong way.
- **Touch fallback:** hold the left or right half of the screen. This is used whenever tilt is denied or no sensor data arrives, and touching also overrides tilt.
- **Keyboard (desktop):** A/D or the left/right arrow keys.
- `?debug=1` shows speed, tilt angles, steering input, lean and fps. `?skipintro=1` skips the cutscene.

Tuning values are in `src/game/config.ts`: `DRIVE` (cruise speed, accel time, steer rate, lean, road half-width, soft edge), `TILT` (dead zone, max tilt, smoothing), `CAMERA` (chase distance, height, lag, roll) and `ROAD`. To use a real bike model, replace `createPlaceholderBike` in `src/scenes/game.ts` and parent the model to the `bikeVisual` node.
