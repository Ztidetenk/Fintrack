# Tabletop Chess

Two-player chess on one phone. Static files, no build step.

```bash
python3 -m http.server 8000 --directory chess
```

- `app.js`: game state, input, clocks, drawing
- `pieces.js`: piece artwork
- `vendor/chess.js`: rules, from [chess.js](https://github.com/jhlywa/chess.js) 1.4.0 (BSD-2-Clause)
- `fonts/`: Sofia Sans (OFL)

On Vercel, set the project's root directory to `chess` and the framework to "Other".
