# BluePro Dispatch Jump (Static Mobile Web Game)

A BluePro-themed Doodle Jump style game for phone browsers using a single fullscreen `<canvas>` and vanilla JavaScript.

## Run locally

```bash
python -m http.server 8000
```

Then open:

- `http://localhost:8000`

## Controls

- Tilt (if available and allowed): tilt phone left/right to move.
- Touch fallback: hold left or right half controls at the bottom.
- Pause: tap `Pause` in the top-right HUD.
- Start/Pause overlays include:
- `Sound` toggle
- `Controls` toggle (Auto/Tilt vs Touch)
- `Haptics` toggle (off by default)

## Gameplay

### Platforms

- `Normal job platform`: standard bounce.
- `Dispatch van platform` (moving): horizontal moving platform with improved visuals.
- `Callback/Rework platform` (breakable): cracks and disappears after one bounce.
- `Follow-up boost platform` (spring): distinct spring look and stronger jump impulse.

### Obstacles

- `Angry customer` hazards move horizontally at higher score bands.
- Early game safety: no obstacle spawning for the first `~300` score.
- Collision behavior:
- With shield: shield is consumed and obstacle is removed.
- Without shield: game over.

### Pickups

- `Virtual Receptionist` shield: grants `1` shield.
- `Smart Dispatch Boost`: ~`1.5s` upward boost with horizontal control; platform collisions ignored while active.
- `Reviews / cash` collectibles (`★` / `$`): direct score bonus.

### Scoring and feedback

- Score still scales with vertical climb.
- Added bounce streak multiplier from consecutive successful bounces.
- HUD now shows:
- multiplier (`⭐xN`)
- shield count (`🛡xN`)
- boost status (`Boost Ready` or timer)
- Added lightweight particles and mild screen shake on spring/boost/shield interactions.

### Difficulty and pacing

- Platform spacing scales with score.
- Obstacle spawn rate scales with score.
- Early game remains forgiving with tighter spacing and delayed hazards.

## Persistence

The game stores these values in `localStorage`:

- Best score
- First-play flag (hides initial instruction text after first play)
- Sound mute preference
- Control preference
- Haptics toggle preference

## Deploy to GitHub Pages

1. Commit files to your repo (`index.html`, `style.css`, `game.js`, `manifest.json`, `README.md`).
2. Push to `main` (or your default branch).
3. In GitHub repo settings, open `Pages`.
4. Set source to `Deploy from a branch`.
5. Select your branch (usually `main`) and `/ (root)` folder.
6. Save and wait for Pages to publish.

Published URL pattern:

- `https://<your-github-username>.github.io/doodle-pocket/`
