export type GameEditionId = 'round1' | 'round2';

export interface TeacherEntry {
  id: string;
  name: string;
  photoUrl: string;
  assignedTreeId: string;
  funFact?: string;
}

export interface TreeEntry {
  id: string;
  label: string;
  photoUrl: string;
}

export interface RosterConfig {
  teachers: TeacherEntry[];
  trees: TreeEntry[];
  badgeLogoUrl: string;
  seasonTitle?: string;
}

export interface MultiRoundGameConfig {
  defaultRound: GameEditionId;
  seasonTitle: string;
  badgeLogoUrl: string;
  rounds: Record<GameEditionId, RosterConfig>;
}

export interface WrongBounceEntry {
  treeId: string;
  teacherId: string;
  teacherName: string;
  attemptSeq: number;
}

export interface RoundAttemptRecord {
  roundNumber: number;
  lockedCount: number;
  newlyLockedCount: number;
  missedCount: number;
  statuses: Array<'locked' | 'missed'>;
}

export interface CheckFeedbackSummary {
  roundNumber: number;
  totalLocked: number;
  newlyLocked: number;
  missedCount: number;
  totalPairs: number;
}

export interface RoundState {
  shuffledTeachers: TeacherEntry[];
  shuffledTrees: TreeEntry[];
  selectedTeacherId: string | null;
  lockedMatches: Record<string, string>;
  draftPlacements: Record<string, string>;
  bouncingWrongTrees: Record<string, WrongBounceEntry>;
  roundAttempts: number;
  roundHistory: RoundAttemptRecord[];
  lastCheckSummary: CheckFeedbackSummary | null;
  isComplete: boolean;
  lastOutcome: 'none' | 'match' | 'wrong' | 'win' | 'place';
}

export interface PersonalBests {
  roundsPlayed: number;
  bestRounds: number | null;
  bestScoreLabel: string;
  firstTryWins: number;
}
