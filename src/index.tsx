import { Hono } from 'hono';
import { ScoreValidationError, validateScoreSubmission } from './domain/scores';
import type { Bindings, ScoreRow } from './types';

const app = new Hono<{ Bindings: Bindings }>();

// Strict Security Headers on every response
app.use('*', async (c, next) => {
  await next();
  c.header(
    'Content-Security-Policy',
    "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'"
  );
  c.header('X-Content-Type-Options', 'nosniff');
  c.header('X-Frame-Options', 'DENY');
  c.header('Referrer-Policy', 'strict-origin-when-cross-origin');
});

app.get('/health', (c) =>
  c.json({
    ok: true,
    service: 'drift-pulse',
  })
);

app.get('/api/leaderboard', async (c) => {
  const [topRes, countRow] = await Promise.all([
    c.env.DB.prepare(
      `SELECT id, player_name, score, wave, knockouts, max_combo, car_finish, created_at
       FROM scores
       ORDER BY score DESC, created_at ASC
       LIMIT 15`
    ).all<ScoreRow>(),
    c.env.DB.prepare(`SELECT COUNT(*) AS total FROM scores`).first<{ total: number }>(),
  ]);

  return c.json({
    entries: topRes.results ?? [],
    totalRuns: Number(countRow?.total ?? 0),
  });
});

app.post('/api/scores', async (c) => {
  let body: Record<string, unknown>;
  try {
    body = (await c.req.json()) as Record<string, unknown>;
  } catch {
    return c.json({ error: 'Invalid JSON request body.' }, 400);
  }

  let validated;
  try {
    validated = validateScoreSubmission(body);
  } catch (err) {
    const message = err instanceof ScoreValidationError ? err.message : 'Invalid score submission.';
    return c.json({ error: message }, 400);
  }

  const id = `run_${crypto.randomUUID()}`;
  await c.env.DB.prepare(
    `INSERT INTO scores (id, player_name, score, wave, knockouts, max_combo, car_finish)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(
      id,
      validated.playerName,
      validated.score,
      validated.wave,
      validated.knockouts,
      validated.maxCombo,
      validated.carFinish
    )
    .run();

  const rankRow = await c.env.DB.prepare(
    `SELECT COUNT(*) + 1 AS rank
     FROM scores
     WHERE score > ?`
  )
    .bind(validated.score)
    .first<{ rank: number }>();

  const topRes = await c.env.DB.prepare(
    `SELECT id, player_name, score, wave, knockouts, max_combo, car_finish, created_at
     FROM scores
     ORDER BY score DESC, created_at ASC
     LIMIT 15`
  ).all<ScoreRow>();

  return c.json(
    {
      id,
      rank: Number(rankRow?.rank ?? 1),
      entries: topRes.results ?? [],
    },
    201
  );
});

app.get('/', (c) => {
  return c.html(
    <html lang="en">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no" />
        <title>DRIFT PULSE 3D — Drift-to-Charge Arena Combat Racer</title>
        <meta
          name="description"
          content="Drift around a floating 3D sky arena to charge your plasma cannon and 360° EMP shockwave. Blast pursuing drones off the cliff and climb the live Global Leaderboard!"
        />
        <meta property="og:title" content="DRIFT PULSE 3D — Drift-to-Charge Arena Combat Racer" />
        <meta
          property="og:description"
          content="Hold Space to powerslide and charge your plasma ring. Release to fire homing bolts or a 360° shockwave! Play free and compete on the Global Leaderboard."
        />
        <meta property="og:type" content="website" />
        <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
        <link rel="stylesheet" href="/styles.css?v=2" />
      </head>
      <body>
        <main class="arena-shell">
          <div id="game-canvas-mount" class="game-canvas-mount" />

          {/* Top Floating HUD */}
          <header class="hud-top">
            <div class="hud-brand">
              <span class="brand-badge">3D</span>
              <div>
                <div class="brand-title">DRIFT PULSE</div>
                <div class="brand-sub">SKY ARENA COMBAT</div>
              </div>
            </div>

            <div class="hud-stats">
              <div class="stat-box stat-box--score">
                <span class="stat-lbl">SCORE</span>
                <strong id="hud-score" class="stat-val">0</strong>
              </div>
              <div class="stat-box">
                <span class="stat-lbl">WAVE</span>
                <strong id="hud-wave" class="stat-val">1</strong>
              </div>
              <div class="stat-box">
                <span class="stat-lbl">COMBO</span>
                <strong id="hud-combo" class="stat-val">x1</strong>
              </div>
              <div class="stat-box">
                <span class="stat-lbl">KOs</span>
                <strong id="hud-kos" class="stat-val">0</strong>
              </div>
              <div class="stat-box stat-box--shields">
                <span class="stat-lbl">SHIELDS</span>
                <div id="hud-shields" class="shield-dots" aria-label="Hull shields">
                  <span class="shield-pip is-on" />
                  <span class="shield-pip is-on" />
                  <span class="shield-pip is-on" />
                </div>
              </div>
            </div>

            <div class="hud-actions">
              <button type="button" id="btn-leaderboard" class="pill-btn">
                Global Top 15
              </button>
              <button type="button" id="btn-mute" class="pill-btn" aria-pressed="false">
                Sound On
              </button>
              <button type="button" id="btn-pause" class="pill-btn" aria-pressed="false">
                Pause
              </button>
            </div>
          </header>

          {/* Center Dynamic Callout Banner */}
          <div id="hud-callout" class="hud-callout" aria-live="polite" />

          {/* Bottom Charge Gauge & Touch Controls */}
          <footer class="hud-bottom">
            <div class="charge-panel">
              <div class="charge-header">
                <span id="hud-tier-label" class="charge-tier">HOLD SPACE TO DRIFT &amp; CHARGE</span>
                <strong id="hud-charge-pct" class="charge-pct">0%</strong>
              </div>
              <div class="charge-track" aria-hidden="true">
                <div class="charge-marker charge-marker--t1" />
                <div class="charge-marker charge-marker--t2" />
                <div id="hud-charge-fill" class="charge-fill" />
              </div>
              <div class="charge-legend">
                <span>35% · Twin Bolts</span>
                <span>70% · Quad Railgun</span>
                <span>100% · 360° EMP Blast</span>
              </div>
            </div>

            <div class="touch-dock" aria-label="Touch steering and drift controls">
              <button type="button" id="touch-left" class="touch-btn" aria-label="Steer Left">
                ◀
              </button>
              <button type="button" id="touch-drift" class="touch-btn touch-btn--drift">
                DRIFT / BLAST
              </button>
              <button type="button" id="touch-right" class="touch-btn" aria-label="Steer Right">
                ▶
              </button>
            </div>
          </footer>

          {/* Title / Pause / Game Over Overlay */}
          <section id="screen-overlay" class="overlay is-visible" aria-label="Game menu">
            <div class="overlay-card">
              <p id="ov-eyebrow" class="ov-eyebrow">UNIQUE 3D ARENA COMBAT RACER</p>
              <h1 id="ov-title" class="ov-title">
                DRIFT <span>PULSE</span>
              </h1>
              <p id="ov-desc" class="ov-desc">
                Your car has <strong>zero normal ammo</strong>. Hold <strong>Space</strong> while
                steering to powerslide and charge your roof plasma core — then{' '}
                <strong>release</strong> to fire homing plasma bolts or unleash a{' '}
                <strong>360° EMP shockwave</strong> that blasts enemy drones off the sky-arena cliff!
              </p>

              {/* Car Livery Selector */}
              <div id="ov-finish-picker" class="finish-picker-wrap">
                <span class="finish-title">Choose Your Interceptor Paint</span>
                <div class="finish-row" role="group" aria-label="Car paint finish">
                  <button type="button" class="finish-chip is-active" data-car-finish="solar">
                    <span class="swatch swatch--solar" /> Solar Apex
                  </button>
                  <button type="button" class="finish-chip" data-car-finish="mint">
                    <span class="swatch swatch--mint" /> Cyber Mint
                  </button>
                  <button type="button" class="finish-chip" data-car-finish="cobalt">
                    <span class="swatch swatch--cobalt" /> Cobalt Drift
                  </button>
                  <button type="button" class="finish-chip" data-car-finish="gold">
                    <span class="swatch swatch--gold" /> Gold Rush
                  </button>
                </div>
              </div>

              {/* Game Over Summary & Global Leaderboard Submission */}
              <div id="ov-gameover-box" class="gameover-box" hidden>
                <div class="run-stats-grid">
                  <div>
                    <span>FINAL SCORE</span>
                    <strong id="go-score">0</strong>
                  </div>
                  <div>
                    <span>WAVE</span>
                    <strong id="go-wave">1</strong>
                  </div>
                  <div>
                    <span>KNOCKOUTS</span>
                    <strong id="go-kos">0</strong>
                  </div>
                  <div>
                    <span>MAX COMBO</span>
                    <strong id="go-combo">x1</strong>
                  </div>
                </div>

                <form id="score-submit-form" class="score-form">
                  <label for="player-callsign" class="score-form-label">
                    Enter your callsign to claim your spot on the live Global Leaderboard:
                  </label>
                  <div class="score-form-row">
                    <input
                      id="player-callsign"
                      name="playerName"
                      type="text"
                      required
                      minlength={2}
                      maxlength={20}
                      placeholder="e.g. DRIFT_KING"
                      class="callsign-input"
                      autocomplete="nickname"
                    />
                    <button type="submit" id="btn-submit-score" class="btn btn-accent">
                      Submit Score
                    </button>
                  </div>
                  <p id="score-submit-status" class="submit-status" aria-live="polite" />
                </form>
              </div>

              <div class="controls-strip">
                <span><strong>W / S</strong> or <strong>↑ / ↓</strong> Drive (Auto-Cruise)</span>
                <span><strong>A / D</strong> or <strong>← / →</strong> Steer</span>
                <span><strong>Hold SPACE</strong> Drift to Charge → <strong>Release</strong> to Blast!</span>
              </div>

              <div class="ov-actions">
                <button type="button" id="btn-play" class="btn btn-primary">
                  Launch Arena →
                </button>
                <button type="button" id="btn-open-board-ov" class="btn btn-ghost">
                  View Global Leaderboard
                </button>
              </div>
            </div>
          </section>

          {/* Global D1 Leaderboard Modal */}
          <aside id="leaderboard-modal" class="modal" hidden aria-label="Global Leaderboard">
            <div class="modal-card">
              <div class="modal-head">
                <div>
                  <p class="ov-eyebrow">LIVE CLOUDFLARE D1 RANKINGS</p>
                  <h2>Global Top 15 Drivers</h2>
                </div>
                <button type="button" id="btn-close-board" class="pill-btn">
                  Close ✕
                </button>
              </div>
              <p id="lb-meta" class="lb-meta">Loading global rankings...</p>
              <div class="lb-table-wrap">
                <table class="lb-table">
                  <thead>
                    <tr>
                      <th>#</th>
                      <th>Driver</th>
                      <th>Score</th>
                      <th>Wave</th>
                      <th>KOs</th>
                      <th>Combo</th>
                    </tr>
                  </thead>
                  <tbody id="lb-tbody">
                    <tr>
                      <td colspan={6}>Loading...</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          </aside>
        </main>

        <script src="/vendor/three.min.js" defer />
        <script src="/game.js?v=2" defer />
      </body>
    </html>
  );
});

export default app;
