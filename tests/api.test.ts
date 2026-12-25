import { describe, expect, it } from 'vitest';
import { ScoreValidationError, validateScoreSubmission } from '../src/domain/scores';
import app from '../src/index';
import type { Bindings, ScoreRow } from '../src/types';

function createMockEnv(): { env: Bindings; scores: ScoreRow[] } {
  const scores: ScoreRow[] = [
    {
      id: 'seed_1',
      player_name: 'APEX_KAI',
      score: 8450,
      wave: 6,
      knockouts: 34,
      max_combo: 8,
      car_finish: 'solar',
      created_at: '2026-12-25 08:00:00',
    },
    {
      id: 'seed_2',
      player_name: 'ROOKIE_BOT',
      score: 1450,
      wave: 2,
      knockouts: 6,
      max_combo: 3,
      car_finish: 'mint',
      created_at: '2026-12-25 08:01:00',
    },
  ];

  const makeStmt = (sql: string, bound: unknown[] = []) => ({
    bind(...args: unknown[]) {
      return makeStmt(sql, args);
    },
    all: async <T>() => {
      if (sql.includes('FROM scores')) {
        const sorted = [...scores].sort((a, b) => b.score - a.score);
        return { results: sorted.slice(0, 15) as unknown as T[] };
      }
      return { results: [] as T[] };
    },
    first: async <T>() => {
      if (sql.includes('COUNT(*) AS total')) {
        return { total: scores.length } as unknown as T;
      }
      if (sql.includes('COUNT(*) + 1 AS rank')) {
        const target = Number(bound[0]);
        const higher = scores.filter((s) => s.score > target).length;
        return { rank: higher + 1 } as unknown as T;
      }
      return null;
    },
    run: async () => {
      if (sql.includes('INSERT INTO scores')) {
        scores.push({
          id: String(bound[0]),
          player_name: String(bound[1]),
          score: Number(bound[2]),
          wave: Number(bound[3]),
          knockouts: Number(bound[4]),
          max_combo: Number(bound[5]),
          car_finish: bound[6] as ScoreRow['car_finish'],
          created_at: new Date().toISOString(),
        });
        return { success: true, meta: { changes: 1 } };
      }
      return { success: true, meta: { changes: 0 } };
    },
  });

  const db = {
    prepare(sql: string) {
      return makeStmt(sql);
    },
  } as unknown as D1Database;

  return { env: { DB: db }, scores };
}

describe('Drift Pulse score validation & anti-cheat', () => {
  it('accepts valid driver callsigns and plausible scores', () => {
    const out = validateScoreSubmission({
      playerName: '  SALEH_01  ',
      score: 9200,
      wave: 5,
      knockouts: 28,
      maxCombo: 9,
      carFinish: 'cobalt',
    });
    expect(out.playerName).toBe('SALEH_01');
    expect(out.score).toBe(9200);
    expect(out.carFinish).toBe('cobalt');
  });

  it('rejects XSS callsigns, negative scores, and fabricated impossible scores', () => {
    expect(() =>
      validateScoreSubmission({ playerName: '<script>x</script>', score: 500, wave: 1 })
    ).toThrow(ScoreValidationError);

    expect(() =>
      validateScoreSubmission({ playerName: 'CHEATER', score: 999999, wave: 1, knockouts: 0 })
    ).toThrow(ScoreValidationError);

    expect(() =>
      validateScoreSubmission({ playerName: 'A', score: 500, wave: 1 })
    ).toThrow(ScoreValidationError);
  });
});

describe('Drift Pulse HTTP & D1 Leaderboard routes', () => {
  it('serves the 3D game page with strict CSP headers and /health JSON', async () => {
    const { env } = createMockEnv();

    const homeRes = await app.request('https://drift-pulse.example/', {}, env);
    expect(homeRes.status).toBe(200);
    expect(homeRes.headers.get('content-security-policy')).toContain("default-src 'self'");
    expect(homeRes.headers.get('x-frame-options')).toBe('DENY');
    const html = await homeRes.text();
    expect(html).toContain('DRIFT');
    expect(html).toContain('/vendor/three.min.js');
    expect(html).toContain('/game.js?v=2');

    const healthRes = await app.request('https://drift-pulse.example/health', {}, env);
    expect(healthRes.status).toBe(200);
    expect(await healthRes.json()).toEqual({ ok: true, service: 'drift-pulse' });
  });

  it('returns ranked leaderboard entries, saves a new #1 score, and rejects cheated submissions', async () => {
    const { env } = createMockEnv();

    const getRes = await app.request('https://drift-pulse.example/api/leaderboard', {}, env);
    expect(getRes.status).toBe(200);
    const initial = (await getRes.json()) as { entries: ScoreRow[]; totalRuns: number };
    expect(initial.totalRuns).toBe(2);
    expect(initial.entries[0]?.player_name).toBe('APEX_KAI');

    // Submit a new #1 score
    const postRes = await app.request(
      'https://drift-pulse.example/api/scores',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          playerName: 'DRIFT_BOSS',
          score: 12400,
          wave: 7,
          knockouts: 42,
          maxCombo: 11,
          carFinish: 'gold',
        }),
      },
      env
    );
    expect(postRes.status).toBe(201);
    const saved = (await postRes.json()) as { rank: number; entries: ScoreRow[] };
    expect(saved.rank).toBe(1);
    expect(saved.entries[0]?.player_name).toBe('DRIFT_BOSS');

    // Reject fabricated impossible score
    const cheatRes = await app.request(
      'https://drift-pulse.example/api/scores',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          playerName: 'HACKER',
          score: 1500000,
          wave: 1,
          knockouts: 0,
          maxCombo: 1,
          carFinish: 'solar',
        }),
      },
      env
    );
    expect(cheatRes.status).toBe(400);
  });
});
