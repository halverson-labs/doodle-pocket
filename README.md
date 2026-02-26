# Doodle Pocket (Static Mobile Web Game)

A simple Doodle Jump style game designed for phone browsers using a single fullscreen `<canvas>` and vanilla JavaScript.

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
- Start/Pause overlay includes:
- `Sound` toggle
- `Controls` toggle (Auto/Tilt vs Touch)

## Gameplay notes

- Bounce on platforms while rising.
- Wrap-around movement at screen edges.
- Camera follows upward progress and score increases with vertical climb.
- Difficulty ramps by increasing platform spacing and spawning moving platforms more often.

## Persistence

The game stores these values in `localStorage`:

- Best score
- First-play flag (hides initial instruction text after first play)
- Sound mute preference
- Control preference

## GitHub Pages deploy

1. Commit files to your repo (`index.html`, `style.css`, `game.js`, `manifest.json`, `README.md`).
2. Push to `main` (or your default branch).
3. In GitHub repo settings, open `Pages`.
4. Set source to `Deploy from a branch`.
5. Select your branch (usually `main`) and `/ (root)` folder.
6. Save and wait for Pages to publish.

