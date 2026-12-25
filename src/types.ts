export type CarFinish = 'solar' | 'mint' | 'cobalt' | 'gold';

export interface ScoreRow {
  id: string;
  player_name: string;
  score: number;
  wave: number;
  knockouts: number;
  max_combo: number;
  car_finish: CarFinish;
  created_at: string;
}

export interface Bindings {
  DB: D1Database;
  ASSETS?: Fetcher;
}
