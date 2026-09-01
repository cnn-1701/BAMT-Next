export type RaidDuration = 180 | 240 | 270;

export type RaidDifficulty =
  | "Normal"
  | "Hard"
  | "VeryHard"
  | "Hardcore"
  | "Extreme"
  | "Insane"
  | "Torment"
  | "Lunatic";

export type RaidScoreSettings = {
  duration: RaidDuration;
  difficulty: RaidDifficulty;
};

export type RaidScoreBreakdown = {
  difficultyScore: number;
  hpScore: number;
  timeScore: number;
  total: number;
};

type RaidDifficultyData = {
  difficultyScore: number;
  hpScore: Record<RaidDuration, number>;
  timeScoreMultiplier: number;
};

export const defaultRaidScoreSettings: RaidScoreSettings = {
  duration: 240,
  difficulty: "Insane"
};

export const raidDifficulties: RaidDifficulty[] = [
  "Normal",
  "Hard",
  "VeryHard",
  "Hardcore",
  "Extreme",
  "Insane",
  "Torment",
  "Lunatic"
];

// Cross-checked against the maintained ba-tools raid score calculator.
// https://github.com/jozsefsallai/ba-tools/blob/main/src/lib/raids.ts
const RAID_DIFFICULTY_DATA: Record<RaidDifficulty, RaidDifficultyData> = {
  Normal: { difficultyScore: 250000, hpScore: { 180: 229000, 240: 277000, 270: 304700 }, timeScoreMultiplier: 120 },
  Hard: { difficultyScore: 500000, hpScore: { 180: 458000, 240: 554000, 270: 609400 }, timeScoreMultiplier: 240 },
  VeryHard: { difficultyScore: 1000000, hpScore: { 180: 916000, 240: 1108000, 270: 1218800 }, timeScoreMultiplier: 480 },
  Hardcore: { difficultyScore: 2000000, hpScore: { 180: 1832000, 240: 2216000, 270: 2437600 }, timeScoreMultiplier: 960 },
  Extreme: { difficultyScore: 4000000, hpScore: { 180: 5392000, 240: 6160000, 270: 6578880 }, timeScoreMultiplier: 1440 },
  Insane: { difficultyScore: 6800000, hpScore: { 180: 12449600, 240: 14216000, 270: 14941016 }, timeScoreMultiplier: 1920 },
  Torment: { difficultyScore: 12200000, hpScore: { 180: 18876000, 240: 19508000, 270: 20302000 }, timeScoreMultiplier: 2400 },
  Lunatic: { difficultyScore: 17710000, hpScore: { 180: 25525000, 240: 26315000, 270: 26954000 }, timeScoreMultiplier: 2880 }
};

export function normalizeRaidScoreSettings(raw?: Partial<RaidScoreSettings>): RaidScoreSettings {
  const duration = raw?.duration === 180 || raw?.duration === 270 ? raw.duration : 240;
  const difficulty = raw?.difficulty && raidDifficulties.includes(raw.difficulty) ? raw.difficulty : defaultRaidScoreSettings.difficulty;
  return { duration, difficulty };
}

export function calculateRaidScore(clearTimeSeconds: number, settings: RaidScoreSettings) {
  return calculateRaidScoreBreakdown(clearTimeSeconds, settings)?.total ?? null;
}

export function calculateRaidScoreBreakdown(clearTimeSeconds: number, settings: RaidScoreSettings): RaidScoreBreakdown | null {
  if (!Number.isFinite(clearTimeSeconds) || clearTimeSeconds < 0 || clearTimeSeconds > 3600) return null;
  const normalized = normalizeRaidScoreSettings(settings);
  const data = RAID_DIFFICULTY_DATA[normalized.difficulty];
  const hpScore = data.hpScore[normalized.duration];
  const timeScore = data.timeScoreMultiplier * (3600 - clearTimeSeconds);
  return {
    difficultyScore: data.difficultyScore,
    hpScore,
    timeScore,
    total: data.difficultyScore + hpScore + timeScore
  };
}

export function calculateRaidClearTime(score: number, settings: RaidScoreSettings) {
  if (!Number.isFinite(score)) return null;
  const normalized = normalizeRaidScoreSettings(settings);
  const data = RAID_DIFFICULTY_DATA[normalized.difficulty];
  const baseScore = data.difficultyScore + data.hpScore[normalized.duration];
  const clearTimeSeconds = 3600 - (score - baseScore) / data.timeScoreMultiplier;
  return clearTimeSeconds >= 0 && clearTimeSeconds <= 3600 ? clearTimeSeconds : null;
}

export function formatRaidElapsed(seconds: number) {
  const safe = Math.max(0, seconds);
  const minutes = Math.floor(safe / 60);
  const remainder = safe - minutes * 60;
  return `${minutes}:${remainder.toFixed(3).padStart(6, "0")}`;
}
