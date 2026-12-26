# PokéRanker

Vote on head-to-head Pokémon matchups and see a global community ranking of all 1,025 Pokémon.

It runs on Cloudflare: the site is served as static assets, and a small Worker backed by a D1 database stores the votes.

## Run locally

Requires Node 20+.

```bash
npm install
npm run dev
```

Then open http://localhost:8787. Votes are stored in a local simulated D1 database under `.wrangler/` (git-ignored). Delete that folder to reset them.

## Deploy

1. **First deploy, from your machine.** This uses your own Cloudflare login, which is allowed to create the D1 database.

   ```bash
   npx wrangler login
   npm run deploy
   ```

   It prints the site's address (`https://pokeranker.<your-subdomain>.workers.dev`). The first deploy creates the D1 database for the `DB` binding automatically, and the Worker creates its table the first time it runs. If wrangler asks to write the new database ID into `wrangler.jsonc`, say yes and commit the change; the ID is not a secret.

2. **Auto-deploy on every push.** In the Cloudflare dashboard open Workers & Pages, select the `pokeranker` Worker, then Settings, then Builds, and connect this GitHub repo. Keep the branch as `main`, leave the build command empty, and keep the deploy command `npx wrangler deploy`. The Worker name in the dashboard must match `name` in `wrangler.jsonc`.

3. **Custom domain (optional).** Worker Settings, then Domains & Routes, then Add, then Custom domain. The domain must use Cloudflare DNS.

## Project layout

```
public/                         Everything served to the browser
  index.html, app.js, styles.css
  pokemon_data.js               Dex data (number, name, generation, image URLs)
  images/                       Local artwork, named <dex number>_<name>.png
  assets/                       Site assets such as the logo
src/index.js                    The API Worker (/api/stats, /api/vote, /api/sync)
wrangler.jsonc                  Worker, static assets and D1 configuration
scripts/download_pokemon_images.py   Re-downloads the artwork into public/images
data/pokemon_images_log.csv     Provenance log written by the download script
```

## API

All endpoints are same-origin; only `/api/*` runs the Worker, and everything else is served straight from `public/`.

- `GET /api/stats` returns `{ stats: { "<dex>": { wins, losses } }, totalMatchups }`.
- `POST /api/vote` takes `{ winner, loser }` as Pokédex numbers (1–1025, different from each other).
- `POST /api/sync` takes `{ stats }` and keeps the higher wins and losses for each Pokémon. The client uses it to restore a server that lost its data.

Each vote is an atomic SQL update, so simultaneous votes can't overwrite each other.

## Resetting the global votes

Clients cache the global totals in `localStorage` under `GLOBAL_STORAGE_KEY` in `public/app.js`, and push that cache back to the server if it ever looks lower than the cache. To reset the votes for good, clear the D1 `stats` table and bump that key (for example `v8` to `v9`), so old browser caches are ignored.

## Re-downloading the artwork

```bash
python3 scripts/download_pokemon_images.py
```

Use `--limit N` to try the first N Pokémon, and `--delay` to change the pause between requests.
