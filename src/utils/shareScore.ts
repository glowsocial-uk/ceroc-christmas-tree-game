import { GameEditionId, PersonalBests, RoundState } from '../game/types';

export const PUBLIC_GAME_URL =
  'https://glowsocial-uk.github.io/ceroc-christmas-tree-game/';

const LEGACY_PERSONAL_BESTS_KEY = 'ceroc_christmas_tree_bests_v2';
const PERSONAL_BESTS_KEY_PREFIX = 'ceroc_christmas_tree_bests';

export function getPersonalBestsStorageKey(edition: GameEditionId): string {
  return `${PERSONAL_BESTS_KEY_PREFIX}_${edition}_v1`;
}

export function formatEditionDisplayLabel(edition: GameEditionId): string {
  return edition === 'round1' ? 'Round 1' : 'Round 2';
}

export const EMPTY_PERSONAL_BESTS: PersonalBests = {
  roundsPlayed: 0,
  bestRounds: null,
  bestScoreLabel: '—',
  firstTryWins: 0,
};

export interface ShareScoreResult {
  total: number;
  roundsTaken: number;
  isFirstTry: boolean;
  edition: GameEditionId;
  editionLabel: string;
  roundRows: string[];
  emojiGrid: string;
  headline: string;
  shareText: string;
}

export function buildRoundRows(round: RoundState): string[] {
  if (round.roundHistory.length > 0) {
    return round.roundHistory.map((entry) =>
      entry.statuses.map((status) => (status === 'locked' ? '🟢' : '🟠')).join(''),
    );
  }

  return [
    round.shuffledTrees
      .map((tree) => (round.lockedMatches[tree.id] ? '🟢' : '🟠'))
      .join(''),
  ];
}

export function buildEmojiGrid(round: RoundState): string {
  return buildRoundRows(round).join('\n');
}

export function buildShareSummary(
  round: RoundState,
  shareUrl: string = PUBLIC_GAME_URL,
  edition: GameEditionId = 'round2',
): ShareScoreResult {
  const total = round.shuffledTeachers.length;
  const roundsTaken = Math.max(1, round.roundAttempts || round.roundHistory.length || 1);
  const isFirstTry = roundsTaken === 1 && round.isComplete;
  const roundRows = buildRoundRows(round);
  const emojiGrid = roundRows.join('\n');
  const editionLabel = formatEditionDisplayLabel(edition);

  const headline = isFirstTry
    ? 'Solved in 1 Round — First-Try Showstopper!'
    : `Solved in ${roundsTaken} Rounds!`;

  const shareHeadline = isFirstTry
    ? `${total}/${total} First-Try Showstopper! (1 Round)`
    : `All ${total} Matched in ${roundsTaken} Rounds!`;

  const shareText = `🎄 Ceroc Christmas Tree Match — ${editionLabel} 🎄\n${shareHeadline}\n${emojiGrid}\nPlay: ${shareUrl}`;

  return {
    total,
    roundsTaken,
    isFirstTry,
    edition,
    editionLabel,
    roundRows,
    emojiGrid,
    headline,
    shareText,
  };
}

function parsePersonalBestsRaw(raw: string | null): PersonalBests | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<PersonalBests>;
    const bestRounds =
      typeof parsed.bestRounds === 'number' && parsed.bestRounds >= 1
        ? parsed.bestRounds
        : null;
    return {
      roundsPlayed: typeof parsed.roundsPlayed === 'number' ? parsed.roundsPlayed : 0,
      bestRounds,
      bestScoreLabel:
        bestRounds !== null
          ? `${bestRounds} ${bestRounds === 1 ? 'Round' : 'Rounds'}`
          : '—',
      firstTryWins:
        typeof parsed.firstTryWins === 'number' ? parsed.firstTryWins : 0,
    };
  } catch {
    return null;
  }
}

export function loadPersonalBests(
  edition: GameEditionId = 'round2',
  storage?: Pick<Storage, 'getItem' | 'setItem'>,
): PersonalBests {
  const targetStorage =
    storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
  if (!targetStorage) return EMPTY_PERSONAL_BESTS;

  try {
    const key = getPersonalBestsStorageKey(edition);
    const parsed = parsePersonalBestsRaw(targetStorage.getItem(key));
    if (parsed) return parsed;

    // Automatically migrate legacy single-round stats into Round 1 for returning players
    if (edition === 'round1') {
      const legacyParsed = parsePersonalBestsRaw(
        targetStorage.getItem(LEGACY_PERSONAL_BESTS_KEY),
      );
      if (legacyParsed) {
        try {
          targetStorage.setItem(key, JSON.stringify(legacyParsed));
        } catch {
          // Ignore storage quota errors during migration
        }
        return legacyParsed;
      }
    }

    return EMPTY_PERSONAL_BESTS;
  } catch {
    return EMPTY_PERSONAL_BESTS;
  }
}

export function computeNextPersonalBests(
  prev: PersonalBests,
  round: RoundState,
): { next: PersonalBests; isNewBest: boolean } {
  const roundsTaken = Math.max(1, round.roundAttempts || round.roundHistory.length || 1);
  const isFirstTry = roundsTaken === 1 && round.isComplete;

  let isNewBest = false;
  let bestRounds = prev.bestRounds;
  let bestScoreLabel = prev.bestScoreLabel;

  if (prev.roundsPlayed === 0 || bestRounds === null || roundsTaken < bestRounds) {
    bestRounds = roundsTaken;
    bestScoreLabel = `${roundsTaken} ${roundsTaken === 1 ? 'Round' : 'Rounds'}`;
    isNewBest = true;
  }

  const next: PersonalBests = {
    roundsPlayed: prev.roundsPlayed + 1,
    bestRounds,
    bestScoreLabel,
    firstTryWins: prev.firstTryWins + (isFirstTry ? 1 : 0),
  };

  return { next, isNewBest };
}

export function savePersonalBests(
  bests: PersonalBests,
  edition: GameEditionId = 'round2',
  storage?: Pick<Storage, 'setItem'>,
): void {
  const targetStorage =
    storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
  if (!targetStorage) return;

  try {
    targetStorage.setItem(getPersonalBestsStorageKey(edition), JSON.stringify(bests));
  } catch {
    // Ignore storage quota or private browsing errors
  }
}
