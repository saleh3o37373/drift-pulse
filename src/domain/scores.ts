import type { CarFinish } from '../types';

export interface ValidatedScoreInput {
  readonly playerName: string;
  readonly score: number;
  readonly wave: number;
  readonly knockouts: number;
  readonly maxCombo: number;
  readonly carFinish: CarFinish;
}

export class ScoreValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ScoreValidationError';
  }
}

const VALID_FINISHES = new Set<CarFinish>(['solar', 'mint', 'cobalt', 'gold']);
const NAME_ALLOWED_RE = /^[A-Za-z0-9 _-]+$/;

export function validateScoreSubmission(raw: Record<string, unknown>): ValidatedScoreInput {
  const playerName = String(raw.playerName ?? '')
    .trim()
    .replace(/\s+/g, ' ');

  if (playerName.length < 2 || playerName.length > 20 || !NAME_ALLOWED_RE.test(playerName)) {
    throw new ScoreValidationError(
      'Driver callsign must be 2–20 characters (letters, numbers, spaces, _ or -).'
    );
  }

  const score = Number(raw.score);
  const wave = Number(raw.wave);
  const knockouts = Number(raw.knockouts ?? 0);
  const maxCombo = Number(raw.maxCombo ?? 1);
  const carFinish = String(raw.carFinish ?? 'solar').trim() as CarFinish;

  if (!Number.isInteger(score) || score < 1 || score > 2_000_000) {
    throw new ScoreValidationError('Score must be an integer between 1 and 2,000,000.');
  }
  if (!Number.isInteger(wave) || wave < 1 || wave > 200) {
    throw new ScoreValidationError('Wave must be an integer between 1 and 200.');
  }
  if (!Number.isInteger(knockouts) || knockouts < 0 || knockouts > 5000) {
    throw new ScoreValidationError('Knockouts must be an integer between 0 and 5000.');
  }
  if (!Number.isInteger(maxCombo) || maxCombo < 1 || maxCombo > 500) {
    throw new ScoreValidationError('Max combo must be an integer between 1 and 500.');
  }
  if (!VALID_FINISHES.has(carFinish)) {
    throw new ScoreValidationError('Invalid car finish selected.');
  }

  // Anti-cheat plausibility bound so fabricated astronomical scores are rejected
  const maxPlausibleScore = wave * 25_000 + knockouts * 5_000 + 10_000;
  if (score > maxPlausibleScore) {
    throw new ScoreValidationError('Score failed server plausibility verification.');
  }

  return {
    playerName,
    score,
    wave,
    knockouts,
    maxCombo,
    carFinish,
  };
}
