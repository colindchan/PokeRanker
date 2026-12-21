# PokéRanker

Vote on head-to-head Pokémon matchups and see a global community ranking of all 1,025 Pokémon.

## Run locally

Requires Node 18+. There are no dependencies to install.

```bash
npm start
```

Then open http://localhost:3000.

Votes are stored in `global_stats.json` (git-ignored) unless Upstash Redis is configured.

## Configuration

| Variable | Purpose |
| --- | --- |
| `PORT` | Port to listen on (default `3000`). |
| `UPSTASH_REDIS_REST_URL` | Upstash Redis REST URL. With the token below, votes persist in Redis instead of the local file. |
| `UPSTASH_REDIS_REST_TOKEN` | Upstash Redis REST token. |

Use Redis in production. Hosts like Render have an ephemeral filesystem, so the local file is wiped on every deploy.

## Project layout

```
server.js                       HTTP server: static files from public/ plus the /api endpoints
public/                         Everything served to the browser
  index.html, app.js, styles.css
  pokemon_data.js               Dex data (number, name, generation, image URLs)
  images/                       Local artwork, named <dex number>_<name>.png
  assets/                       Site assets such as the logo
scripts/download_pokemon_images.py   Re-downloads the artwork into public/images
data/pokemon_images_log.csv     Provenance log written by the download script
```

## API

- `GET /api/stats` returns global wins, losses and head-to-head counts.
- `POST /api/vote` takes `{ winner, loser }` as Pokédex numbers.
- `POST /api/sync` merges a client's cached votes into the global totals.

## Re-downloading the artwork

```bash
python3 scripts/download_pokemon_images.py
```

Use `--limit N` to try the first N Pokémon, and `--delay` to change the pause between requests.
