// PokéRanker API. Runs as a Cloudflare Worker; the static site in public/ is
// served by Workers Static Assets, and only /api/* requests reach this code
// (see run_worker_first in wrangler.jsonc).
//
// Votes live in D1 as one row per Pokémon. Every write is a single atomic SQL
// statement (or batch), so concurrent votes can never overwrite each other.

const MAX_DEX = 1025;
const MAX_BODY_BYTES = 256 * 1024;
const MAX_COUNT = 1_000_000_000;

const CREATE_STATS_TABLE = `
  CREATE TABLE IF NOT EXISTS stats (
    pokemon INTEGER PRIMARY KEY,
    wins    INTEGER NOT NULL DEFAULT 0,
    losses  INTEGER NOT NULL DEFAULT 0
  )`;

// Create the table on first use so a fresh deploy needs no manual migration.
let schemaReady;
function ensureSchema(db) {
  schemaReady ??= db
    .prepare(CREATE_STATS_TABLE)
    .run()
    .catch((error) => {
      schemaReady = undefined; // retry on the next request
      throw error;
    });
  return schemaReady;
}

function json(body, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

const isDexNumber = (n) => Number.isInteger(n) && n >= 1 && n <= MAX_DEX;
const isCount = (n) => Number.isInteger(n) && n >= 0 && n <= MAX_COUNT;

async function readJson(request) {
  const declared = Number(request.headers.get("Content-Length") || 0);
  if (declared > MAX_BODY_BYTES) return null;
  const text = await request.text();
  if (text.length > MAX_BODY_BYTES) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

async function getStats(db) {
  const { results } = await db.prepare("SELECT pokemon, wins, losses FROM stats").all();
  const stats = {};
  let totalMatchups = 0;
  for (const row of results) {
    stats[row.pokemon] = { wins: row.wins, losses: row.losses };
    totalMatchups += row.wins;
  }
  return { stats, totalMatchups };
}

// POST /api/vote  { winner, loser }
async function postVote(request, db) {
  const body = await readJson(request);
  const winner = body?.winner;
  const loser = body?.loser;
  if (!isDexNumber(winner) || !isDexNumber(loser) || winner === loser) {
    return json({ error: "Invalid request payload" }, 400);
  }

  const bump = (column) =>
    `INSERT INTO stats (pokemon, wins, losses) VALUES (?1, ${column === "wins" ? "1, 0" : "0, 1"})
     ON CONFLICT (pokemon) DO UPDATE SET ${column} = ${column} + 1`;

  await db.batch([
    db.prepare(bump("wins")).bind(winner),
    db.prepare(bump("losses")).bind(loser),
  ]);
  const { totalMatchups } = await getStats(db);
  return json({ success: true, totalMatchups });
}

// POST /api/sync  { stats: { "<dex number>": { wins, losses } } }
// Merges a client's cached totals into the server's, keeping the higher value
// for each counter, so a reset server can be restored but never double-counted.
async function postSync(request, db) {
  const body = await readJson(request);
  if (!body || typeof body.stats !== "object" || body.stats === null) {
    return json({ error: "Invalid sync request" }, 400);
  }

  const rows = [];
  for (const [key, value] of Object.entries(body.stats)) {
    const pokemon = Number(key);
    const wins = value?.wins ?? 0;
    const losses = value?.losses ?? 0;
    if (!isDexNumber(pokemon) || !isCount(wins) || !isCount(losses)) continue;
    rows.push({ p: pokemon, w: wins, l: losses });
  }

  if (rows.length > 0) {
    // One statement for the whole payload via json_each, however many rows.
    await db
      .prepare(
        `INSERT INTO stats (pokemon, wins, losses)
         SELECT json_extract(value, '$.p'), json_extract(value, '$.w'), json_extract(value, '$.l')
         FROM json_each(?1) WHERE true
         ON CONFLICT (pokemon) DO UPDATE SET
           wins   = MAX(wins, excluded.wins),
           losses = MAX(losses, excluded.losses)`
      )
      .bind(JSON.stringify(rows))
      .run();
  }
  const { totalMatchups } = await getStats(db);
  return json({ success: true, totalMatchups });
}

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    const routes = {
      "/api/stats": ["GET", async () => json(await getStats(env.DB))],
      "/api/vote": ["POST", () => postVote(request, env.DB)],
      "/api/sync": ["POST", () => postSync(request, env.DB)],
    };

    const route = routes[pathname];
    if (!route) return json({ error: "Not found" }, 404);
    const [method, handler] = route;
    if (request.method !== method) {
      return Response.json({ error: "Method not allowed" }, { status: 405, headers: { Allow: method } });
    }

    try {
      await ensureSchema(env.DB);
      return await handler();
    } catch (error) {
      console.error(`${request.method} ${pathname} failed:`, error);
      return json({ error: "Internal error" }, 500);
    }
  },
};
