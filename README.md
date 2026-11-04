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