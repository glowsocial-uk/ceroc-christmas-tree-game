import {
  DEFAULT_BADGE_LOGO_URL,
  normalizeAssetPath,
  sanitizePlainText,
} from '../utils/assetPaths';
import {
  CheckFeedbackSummary,
  GameEditionId,
  MultiRoundGameConfig,
  RoundAttemptRecord,
  RosterConfig,
  RoundState,
  TeacherEntry,
  TreeEntry,
  WrongBounceEntry,
} from './types';

export function shuffleArray<T>(items: T[], rng: () => number = Math.random): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/**
 * Shuffles teachers and trees independently so cards do not align identically
 * row-for-row when there are 2 or more pairs.
 */
export function buildShuffledBoard(
  teachers: TeacherEntry[],
  trees: TreeEntry[],
  rng: () => number = Math.random,
): { shuffledTeachers: TeacherEntry[]; shuffledTrees: TreeEntry[] } {
  const shuffledTeachers = shuffleArray(teachers, rng);
  let shuffledTrees = shuffleArray(trees, rng);

  if (shuffledTeachers.length >= 2 && shuffledTrees.length === shuffledTeachers.length) {
    const allAligned = shuffledTeachers.every(
      (teacher, idx) => teacher.assignedTreeId === shuffledTrees[idx]?.id,
    );
    if (allAligned) {
      shuffledTrees = [...shuffledTrees.slice(1), shuffledTrees[0]];
    }
  }

  return { shuffledTeachers, shuffledTrees };
}

export function isTeacherCorrectForTree(
  teachers: TeacherEntry[],
  teacherId: string,
  treeId: string,
): boolean {
  const teacher = teachers.find((t) => t.id === teacherId);
  if (!teacher) return false;
  return teacher.assignedTreeId === treeId;
}

/**
 * Places a teacher onto an open tree in the provisional draft layer.
 * Ensures each teacher can only sit on one open tree at a time,
 * and swaps two unlocked teachers cleanly when moved onto another occupied open tree.
 */
export function placeTeacherOnTree(
  placements: Record<string, string>,
  teacherId: string,
  treeId: string,
): Record<string, string> {
  let previousTreeOfTeacher: string | undefined;
  for (const [existingTreeId, existingTeacherId] of Object.entries(placements)) {
    if (existingTeacherId === teacherId) {
      previousTreeOfTeacher = existingTreeId;
      break;
    }
  }

  const displacedTeacherId = placements[treeId];
  const next: Record<string, string> = {};

  for (const [existingTreeId, existingTeacherId] of Object.entries(placements)) {
    if (existingTeacherId !== teacherId && existingTreeId !== treeId) {
      next[existingTreeId] = existingTeacherId;
    }
  }

  next[treeId] = teacherId;

  if (
    previousTreeOfTeacher &&
    previousTreeOfTeacher !== treeId &&
    displacedTeacherId &&
    displacedTeacherId !== teacherId
  ) {
    next[previousTreeOfTeacher] = displacedTeacherId;
  }

  return next;
}

export function removeTeacherFromTree(
  placements: Record<string, string>,
  treeId: string,
): Record<string, string> {
  const next = { ...placements };
  delete next[treeId];
  return next;
}

/**
 * Assigns a tree to a teacher in the host roster editor.
 * Swaps assigned trees if another teacher already owns that tree.
 */
export function assignTreeWithSwap(
  teachers: TeacherEntry[],
  teacherId: string,
  newTreeId: string,
): TeacherEntry[] {
  const targetTeacher = teachers.find((t) => t.id === teacherId);
  if (!targetTeacher) return teachers;
  if (targetTeacher.assignedTreeId === newTreeId) return teachers;

  const previousTreeId = targetTeacher.assignedTreeId;
  return teachers.map((teacher) => {
    if (teacher.id === teacherId) {
      return { ...teacher, assignedTreeId: newTreeId };
    }
    if (teacher.assignedTreeId === newTreeId) {
      return { ...teacher, assignedTreeId: previousTreeId };
    }
    return teacher;
  });
}

export function validateRoster(
  teachers: TeacherEntry[],
  trees: TreeEntry[],
): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  if (teachers.length < 1) {
    errors.push('Add at least 1 teacher and Christmas tree pair to play.');
  }
  if (trees.length < teachers.length) {
    errors.push('Each teacher needs a matching Christmas tree.');
  }
  const treeIds = new Set(trees.map((t) => t.id));
  const usedTreeIds = new Set<string>();

  for (const teacher of teachers) {
    if (!teacher.name.trim()) {
      errors.push('Every teacher must have a name.');
      break;
    }
    if (!teacher.assignedTreeId || !treeIds.has(teacher.assignedTreeId)) {
      errors.push(`Select a valid Christmas tree for ${teacher.name || 'each teacher'}.`);
      break;
    }
    if (usedTreeIds.has(teacher.assignedTreeId)) {
      errors.push('Each teacher must be assigned to a unique Christmas tree.');
      break;
    }
    usedTreeIds.add(teacher.assignedTreeId);
  }

  return { valid: errors.length === 0, errors };
}

export function serializeRosterExport(roster: RosterConfig): string {
  return JSON.stringify(
    {
      version: 1,
      seasonTitle:
        sanitizePlainText(roster.seasonTitle || '') || 'Ceroc Christmas Party Game',
      badgeLogoUrl:
        normalizeAssetPath(roster.badgeLogoUrl || '') || DEFAULT_BADGE_LOGO_URL,
      teachers: roster.teachers,
      trees: roster.trees,
    },
    null,
    2,
  );
}

export function parseRosterImport(
  rawJson: string,
  bundledImagesByFilename?: Record<string, string>,
): { roster?: RosterConfig; error?: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return { error: 'That file is not valid JSON. Choose a Ceroc roster .json file.' };
  }

  if (!parsed || typeof parsed !== 'object') {
    return { error: 'Invalid roster format.' };
  }

  const obj = parsed as Record<string, unknown>;
  if (!Array.isArray(obj.teachers) || !Array.isArray(obj.trees)) {
    return { error: 'Roster file must contain teachers and trees arrays.' };
  }

  const trees: TreeEntry[] = obj.trees
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((item, idx) => {
      const cleanLabel =
        typeof item.label === 'string' ? sanitizePlainText(item.label) : '';
      return {
        id: typeof item.id === 'string' && item.id.trim() ? item.id.trim() : `tree-${idx + 1}`,
        label: cleanLabel || `Tree ${idx + 1}`,
        photoUrl:
          typeof item.photoUrl === 'string'
            ? normalizeAssetPath(item.photoUrl, bundledImagesByFilename)
            : '',
      };
    });

  const teachers: TeacherEntry[] = obj.teachers
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((item, idx) => {
      const cleanName = typeof item.name === 'string' ? sanitizePlainText(item.name) : '';
      const cleanFact =
        typeof item.funFact === 'string' ? sanitizePlainText(item.funFact) : '';
      return {
        id:
          typeof item.id === 'string' && item.id.trim() ? item.id.trim() : `teacher-${idx + 1}`,
        name: cleanName,
        photoUrl:
          typeof item.photoUrl === 'string'
            ? normalizeAssetPath(item.photoUrl, bundledImagesByFilename)
            : '',
        assignedTreeId:
          typeof item.assignedTreeId === 'string' ? item.assignedTreeId.trim() : '',
        funFact: cleanFact || undefined,
      };
    });

  const check = validateRoster(teachers, trees);
  if (!check.valid) {
    return { error: check.errors[0] };
  }

  const rawBadge = typeof obj.badgeLogoUrl === 'string' ? obj.badgeLogoUrl : '';
  const rawTitle = typeof obj.seasonTitle === 'string' ? sanitizePlainText(obj.seasonTitle) : '';

  return {
    roster: {
      teachers,
      trees,
      badgeLogoUrl:
        normalizeAssetPath(rawBadge, bundledImagesByFilename) || DEFAULT_BADGE_LOGO_URL,
      seasonTitle: rawTitle || undefined,
    },
  };
}

export interface PublishedPairShape {
  id?: string;
  teacherId?: string;
  teacherName?: string;
  name?: string;
  teacherPhotoUrl?: string;
  teacherPhoto?: string;
  photoUrl?: string;
  treeId?: string;
  treeLabel?: string;
  label?: string;
  treePhotoUrl?: string;
  treePhoto?: string;
  assignedTreeId?: string;
  funFact?: string;
}

export interface PublishedTreesTeachersRoundShape {
  seasonTitle?: string;
  badgeLogoUrl?: string;
  trees?: Array<{
    id: string;
    label: string;
    photoUrl: string;
  }>;
  teachers?: Array<{
    id: string;
    name: string;
    photoUrl: string;
    assignedTreeId: string;
    funFact?: string;
  }>;
  pairs?: PublishedPairShape[];
}

export type PublishedRoundInput = PublishedPairShape[] | PublishedTreesTeachersRoundShape;

export interface PublishedGameDataV2Shape {
  version: 2;
  defaultRound?: GameEditionId;
  seasonTitle?: string;
  badgeLogoUrl?: string;
  rounds?: {
    round1?: PublishedRoundInput;
    round2?: PublishedRoundInput;
  };
}

export type PublishedGameDataShape =
  | PublishedPairShape[]
  | PublishedTreesTeachersRoundShape
  | PublishedGameDataV2Shape;

function parsePairsArrayToRoster(
  pairs: PublishedPairShape[],
  idPrefix: string,
  seasonTitle: string,
  badgeLogoUrl: string,
  bundledImagesByFilename?: Record<string, string>,
): RosterConfig {
  const trees: TreeEntry[] = [];
  const teachers: TeacherEntry[] = [];
  const usedTreeIds = new Set<string>();

  pairs.forEach((raw, idx) => {
    if (!raw || typeof raw !== 'object') return;
    let treeId =
      (typeof raw.treeId === 'string' && raw.treeId.trim()) ||
      (typeof raw.assignedTreeId === 'string' && raw.assignedTreeId.trim()) ||
      `${idPrefix}tree-${idx + 1}`;
    if (usedTreeIds.has(treeId)) {
      treeId = `${treeId}-${idx + 1}`;
    }
    usedTreeIds.add(treeId);

    const teacherId =
      (typeof raw.teacherId === 'string' && raw.teacherId.trim()) ||
      (typeof raw.id === 'string' && raw.id.trim()) ||
      `${idPrefix}teacher-${idx + 1}`;

    const treeLabelRaw =
      typeof raw.treeLabel === 'string'
        ? raw.treeLabel
        : typeof raw.label === 'string'
          ? raw.label
          : '';
    const teacherNameRaw =
      typeof raw.teacherName === 'string'
        ? raw.teacherName
        : typeof raw.name === 'string'
          ? raw.name
          : '';
    const treePhotoRaw =
      typeof raw.treePhotoUrl === 'string'
        ? raw.treePhotoUrl
        : typeof raw.treePhoto === 'string'
          ? raw.treePhoto
          : '';
    const teacherPhotoRaw =
      typeof raw.teacherPhotoUrl === 'string'
        ? raw.teacherPhotoUrl
        : typeof raw.teacherPhoto === 'string'
          ? raw.teacherPhoto
          : typeof raw.photoUrl === 'string'
            ? raw.photoUrl
            : '';

    trees.push({
      id: treeId,
      label: sanitizePlainText(treeLabelRaw) || `Tree ${idx + 1}`,
      photoUrl: normalizeAssetPath(treePhotoRaw, bundledImagesByFilename),
    });

    const cleanFact = typeof raw.funFact === 'string' ? sanitizePlainText(raw.funFact) : '';
    teachers.push({
      id: teacherId,
      name: sanitizePlainText(teacherNameRaw) || `Teacher ${idx + 1}`,
      photoUrl: normalizeAssetPath(teacherPhotoRaw, bundledImagesByFilename),
      assignedTreeId: treeId,
      ...(cleanFact ? { funFact: cleanFact } : {}),
    });
  });

  return {
    teachers,
    trees,
    badgeLogoUrl,
    seasonTitle,
  };
}

function parseSingleRoundInput(
  input: PublishedRoundInput | undefined,
  idPrefix: string,
  fallbackSeasonTitle: string,
  fallbackBadgeUrl: string,
  bundledImagesByFilename?: Record<string, string>,
): RosterConfig {
  if (!input) {
    return {
      teachers: [],
      trees: [],
      badgeLogoUrl: fallbackBadgeUrl,
      seasonTitle: fallbackSeasonTitle,
    };
  }

  if (Array.isArray(input)) {
    return parsePairsArrayToRoster(
      input,
      idPrefix,
      fallbackSeasonTitle,
      fallbackBadgeUrl,
      bundledImagesByFilename,
    );
  }

  const seasonTitle =
    sanitizePlainText(input.seasonTitle || '') || fallbackSeasonTitle;
  const badgeLogoUrl =
    normalizeAssetPath(input.badgeLogoUrl || '', bundledImagesByFilename) ||
    fallbackBadgeUrl;

  if (Array.isArray(input.pairs) && (!input.teachers || input.teachers.length === 0)) {
    return parsePairsArrayToRoster(
      input.pairs,
      idPrefix,
      seasonTitle,
      badgeLogoUrl,
      bundledImagesByFilename,
    );
  }

  const trees: TreeEntry[] = (input.trees || []).map((tree, idx) => ({
    id: tree.id?.trim() || `${idPrefix}tree-${idx + 1}`,
    label: sanitizePlainText(tree.label || '') || `Tree ${idx + 1}`,
    photoUrl: normalizeAssetPath(tree.photoUrl || '', bundledImagesByFilename),
  }));

  const teachers: TeacherEntry[] = (input.teachers || []).map((teacher, idx) => ({
    id: teacher.id?.trim() || `${idPrefix}teacher-${idx + 1}`,
    name: sanitizePlainText(teacher.name || '') || `Teacher ${idx + 1}`,
    photoUrl: normalizeAssetPath(teacher.photoUrl || '', bundledImagesByFilename),
    assignedTreeId: teacher.assignedTreeId?.trim() || trees[idx]?.id || '',
    funFact: teacher.funFact ? sanitizePlainText(teacher.funFact) || undefined : undefined,
  }));

  return {
    teachers,
    trees,
    badgeLogoUrl,
    seasonTitle,
  };
}

const ROUND2_STARTER_SEEDS: Array<{
  teacherName: string;
  teacherAsset: string;
  treeLabel: string;
  treeAsset: string;
  funFact: string;
}> = [
  {
    teacherName: 'Round 2 Teacher 1',
    teacherAsset: 'src/assets/images/teacher_1.jpg',
    treeLabel: 'Tree 1',
    treeAsset: 'src/assets/images/tree_1.jpg',
    funFact: 'Warm champagne fairy lights ready for your live Round 2 caption.',
  },
  {
    teacherName: 'Round 2 Teacher 2',
    teacherAsset: 'src/assets/images/teacher_2.jpg',
    treeLabel: 'Tree 2',
    treeAsset: 'src/assets/images/tree_2.jpg',
    funFact: 'Sparkling freestyle baubles — replace via Admin to go live.',
  },
  {
    teacherName: 'Round 2 Teacher 3',
    teacherAsset: 'src/assets/images/teacher_3.jpg',
    treeLabel: 'Tree 3',
    treeAsset: 'src/assets/images/tree_3.jpg',
    funFact: 'Classic pine needles with golden ribbons and star topper.',
  },
  {
    teacherName: 'Round 2 Teacher 4',
    teacherAsset: 'src/assets/images/teacher_4.jpg',
    treeLabel: 'Tree 4',
    treeAsset: 'src/assets/images/tree_4.jpg',
    funFact: 'Midnight shimmer ornaments and crisp white fairy lights.',
  },
  {
    teacherName: 'Round 2 Teacher 5',
    teacherAsset: 'src/assets/images/teacher_5.jpg',
    treeLabel: 'Tree 5',
    treeAsset: 'src/assets/images/tree_5.jpg',
    funFact: 'Festive red and champagne gold highlights top to toe.',
  },
  {
    teacherName: 'Round 2 Teacher 6',
    teacherAsset: 'src/assets/images/teacher_6.jpg',
    treeLabel: 'Tree 6',
    treeAsset: 'src/assets/images/tree_6.jpg',
    funFact: 'Packed with cheerful party ornaments and warm glow.',
  },
];

export function buildRound2StarterRoster(
  bundledImagesByFilename?: Record<string, string>,
  seasonTitle: string = 'Ceroc Christmas Party Game',
  badgeLogoUrl: string = DEFAULT_BADGE_LOGO_URL,
): RosterConfig {
  const trees: TreeEntry[] = ROUND2_STARTER_SEEDS.map((seed, idx) => ({
    id: `r2-tree-${idx + 1}`,
    label: seed.treeLabel,
    photoUrl: normalizeAssetPath(seed.treeAsset, bundledImagesByFilename),
  }));

  const teachers: TeacherEntry[] = ROUND2_STARTER_SEEDS.map((seed, idx) => ({
    id: `r2-teacher-${idx + 1}`,
    name: seed.teacherName,
    photoUrl: normalizeAssetPath(seed.teacherAsset, bundledImagesByFilename),
    assignedTreeId: `r2-tree-${idx + 1}`,
    funFact: seed.funFact,
  }));

  return {
    teachers,
    trees,
    badgeLogoUrl,
    seasonTitle,
  };
}

export function buildRosterFromPublishedData(
  data: PublishedGameDataShape,
  bundledImagesByFilename?: Record<string, string>,
): RosterConfig {
  if (!Array.isArray(data) && 'rounds' in data && data.rounds) {
    const config = buildMultiRoundConfigFromPublishedData(data, bundledImagesByFilename);
    return config.rounds[config.defaultRound];
  }

  return parseSingleRoundInput(
    data as PublishedRoundInput,
    '',
    'Ceroc Christmas Party Game',
    DEFAULT_BADGE_LOGO_URL,
    bundledImagesByFilename,
  );
}

export function buildMultiRoundConfigFromPublishedData(
  data: PublishedGameDataShape,
  bundledImagesByFilename?: Record<string, string>,
): MultiRoundGameConfig {
  const isObj = Boolean(data && typeof data === 'object' && !Array.isArray(data));
  const rawSeasonTitle =
    isObj && 'seasonTitle' in data && typeof data.seasonTitle === 'string'
      ? sanitizePlainText(data.seasonTitle)
      : '';
  const seasonTitle = rawSeasonTitle || 'Ceroc Christmas Party Game';

  const rawBadge =
    isObj && 'badgeLogoUrl' in data && typeof data.badgeLogoUrl === 'string'
      ? data.badgeLogoUrl
      : '';
  const badgeLogoUrl =
    normalizeAssetPath(rawBadge, bundledImagesByFilename) || DEFAULT_BADGE_LOGO_URL;

  const isV2 = isObj && 'rounds' in data && Boolean((data as PublishedGameDataV2Shape).rounds);

  let round1Roster: RosterConfig;
  let round2Roster: RosterConfig;
  let defaultRound: GameEditionId = 'round2';

  if (isV2) {
    const v2 = data as PublishedGameDataV2Shape;
    if (v2.defaultRound === 'round1' || v2.defaultRound === 'round2') {
      defaultRound = v2.defaultRound;
    }

    round1Roster = parseSingleRoundInput(
      v2.rounds?.round1,
      'r1-',
      seasonTitle,
      badgeLogoUrl,
      bundledImagesByFilename,
    );
    const parsedRound2 = parseSingleRoundInput(
      v2.rounds?.round2,
      'r2-',
      seasonTitle,
      badgeLogoUrl,
      bundledImagesByFilename,
    );
    round2Roster =
      parsedRound2.teachers.length > 0
        ? parsedRound2
        : buildRound2StarterRoster(bundledImagesByFilename, seasonTitle, badgeLogoUrl);
  } else {
    // Backwards-compatible v1 format: existing single-round data automatically becomes Round 1
    round1Roster = parseSingleRoundInput(
      data as PublishedRoundInput,
      '',
      seasonTitle,
      badgeLogoUrl,
      bundledImagesByFilename,
    );
    round2Roster = buildRound2StarterRoster(
      bundledImagesByFilename,
      seasonTitle,
      badgeLogoUrl,
    );
  }

  return {
    defaultRound,
    seasonTitle,
    badgeLogoUrl,
    rounds: {
      round1: round1Roster,
      round2: round2Roster,
    },
  };
}

const BOARD_PROGRESS_KEY_PREFIX = 'ceroc_christmas_tree_board';

export function getBoardProgressStorageKey(edition: GameEditionId): string {
  return `${BOARD_PROGRESS_KEY_PREFIX}_${edition}_v1`;
}

interface PersistedRoundProgress {
  shuffledTeacherIds: string[];
  shuffledTreeIds: string[];
  lockedMatches: Record<string, string>;
  draftPlacements: Record<string, string>;
  roundAttempts: number;
  roundHistory: RoundAttemptRecord[];
  lastCheckSummary: CheckFeedbackSummary | null;
  isComplete: boolean;
}

export function loadSavedRoundProgress(
  edition: GameEditionId,
  roster: RosterConfig,
  storage?: Pick<Storage, 'getItem'>,
): RoundState {
  const fallback = createInitialRoundState(roster);
  const targetStorage =
    storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
  if (!targetStorage || roster.teachers.length === 0) return fallback;

  try {
    const raw = targetStorage.getItem(getBoardProgressStorageKey(edition));
    if (!raw) return fallback;

    const parsed = JSON.parse(raw) as Partial<PersistedRoundProgress>;
    if (
      !Array.isArray(parsed.shuffledTeacherIds) ||
      !Array.isArray(parsed.shuffledTreeIds)
    ) {
      return fallback;
    }

    const activeTreeIds = new Set(roster.teachers.map((t) => t.assignedTreeId));
    const activeTrees = roster.trees.filter((tr) => activeTreeIds.has(tr.id));

    if (
      parsed.shuffledTeacherIds.length !== roster.teachers.length ||
      parsed.shuffledTreeIds.length !== activeTrees.length
    ) {
      return fallback;
    }

    const teacherById = new Map(roster.teachers.map((t) => [t.id, t]));
    const treeById = new Map(activeTrees.map((tr) => [tr.id, tr]));

    const shuffledTeachers: TeacherEntry[] = [];
    const seenTeachers = new Set<string>();
    for (const id of parsed.shuffledTeacherIds) {
      const teacher = teacherById.get(id);
      if (!teacher || seenTeachers.has(id)) return fallback;
      seenTeachers.add(id);
      shuffledTeachers.push(teacher);
    }

    const shuffledTrees: TreeEntry[] = [];
    const seenTrees = new Set<string>();
    for (const id of parsed.shuffledTreeIds) {
      const tree = treeById.get(id);
      if (!tree || seenTrees.has(id)) return fallback;
      seenTrees.add(id);
      shuffledTrees.push(tree);
    }

    const lockedMatches: Record<string, string> = {};
    const usedTeacherIds = new Set<string>();
    if (parsed.lockedMatches && typeof parsed.lockedMatches === 'object') {
      for (const [treeId, teacherId] of Object.entries(parsed.lockedMatches)) {
        if (
          typeof teacherId === 'string' &&
          treeById.has(treeId) &&
          teacherById.has(teacherId) &&
          !usedTeacherIds.has(teacherId)
        ) {
          lockedMatches[treeId] = teacherId;
          usedTeacherIds.add(teacherId);
        }
      }
    }

    const draftPlacements: Record<string, string> = {};
    if (parsed.draftPlacements && typeof parsed.draftPlacements === 'object') {
      for (const [treeId, teacherId] of Object.entries(parsed.draftPlacements)) {
        if (
          typeof teacherId === 'string' &&
          treeById.has(treeId) &&
          teacherById.has(teacherId) &&
          !lockedMatches[treeId] &&
          !usedTeacherIds.has(teacherId)
        ) {
          draftPlacements[treeId] = teacherId;
          usedTeacherIds.add(teacherId);
        }
      }
    }

    const roundHistory = Array.isArray(parsed.roundHistory)
      ? parsed.roundHistory.filter(
          (entry): entry is RoundAttemptRecord =>
            Boolean(entry && typeof entry === 'object' && Array.isArray(entry.statuses)),
        )
      : [];

    const roundAttempts =
      typeof parsed.roundAttempts === 'number' && parsed.roundAttempts >= 0
        ? parsed.roundAttempts
        : roundHistory.length;

    const totalPairs = shuffledTeachers.length;
    const isComplete =
      Boolean(parsed.isComplete) && Object.keys(lockedMatches).length === totalPairs;

    return {
      shuffledTeachers,
      shuffledTrees,
      selectedTeacherId: null,
      lockedMatches,
      draftPlacements: isComplete ? {} : draftPlacements,
      bouncingWrongTrees: {},
      roundAttempts,
      roundHistory,
      lastCheckSummary:
        parsed.lastCheckSummary && typeof parsed.lastCheckSummary === 'object'
          ? parsed.lastCheckSummary
          : null,
      isComplete,
      lastOutcome: 'none',
    };
  } catch {
    return fallback;
  }
}

export function saveRoundProgress(
  edition: GameEditionId,
  round: RoundState,
  storage?: Pick<Storage, 'setItem'>,
): void {
  const targetStorage =
    storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
  if (!targetStorage) return;

  try {
    // Strip transient bouncing guesses back into clean draft placements if saving mid-bounce
    const cleanedDraft: Record<string, string> = { ...round.draftPlacements };
    for (const treeId of Object.keys(round.bouncingWrongTrees)) {
      delete cleanedDraft[treeId];
    }

    const payload: PersistedRoundProgress = {
      shuffledTeacherIds: round.shuffledTeachers.map((t) => t.id),
      shuffledTreeIds: round.shuffledTrees.map((tr) => tr.id),
      lockedMatches: round.lockedMatches,
      draftPlacements: cleanedDraft,
      roundAttempts: round.roundAttempts,
      roundHistory: round.roundHistory,
      lastCheckSummary: round.lastCheckSummary,
      isComplete: round.isComplete,
    };

    targetStorage.setItem(
      getBoardProgressStorageKey(edition),
      JSON.stringify(payload),
    );
  } catch {
    // Ignore storage quota or private browsing errors
  }
}

export type RoundAction =
  | { type: 'RESET_ROUND'; roster: RosterConfig; rng?: () => number }
  | { type: 'SELECT_TEACHER'; teacherId: string | null }
  | { type: 'PAIR_TEACHER_TREE'; teacherId: string; treeId: string }
  | { type: 'REMOVE_PLACED'; treeId: string }
  | { type: 'SUBMIT_CHECK' }
  | { type: 'CLEAR_BOUNCED_TREES' };

export function createInitialRoundState(
  roster: RosterConfig,
  rng: () => number = Math.random,
): RoundState {
  const activeTreeIds = new Set(roster.teachers.map((t) => t.assignedTreeId));
  const roundTrees = roster.trees.filter((tr) => activeTreeIds.has(tr.id));
  const { shuffledTeachers, shuffledTrees } = buildShuffledBoard(
    roster.teachers,
    roundTrees,
    rng,
  );

  return {
    shuffledTeachers,
    shuffledTrees,
    selectedTeacherId: null,
    lockedMatches: {},
    draftPlacements: {},
    bouncingWrongTrees: {},
    roundAttempts: 0,
    roundHistory: [],
    lastCheckSummary: null,
    isComplete: false,
    lastOutcome: 'none',
  };
}

export function roundReducer(state: RoundState, action: RoundAction): RoundState {
  const isResolvingBounce = Object.keys(state.bouncingWrongTrees).length > 0;

  switch (action.type) {
    case 'RESET_ROUND': {
      return createInitialRoundState(action.roster, action.rng);
    }

    case 'SELECT_TEACHER': {
      if (state.isComplete || isResolvingBounce) return state;

      if (action.teacherId === null) {
        return { ...state, selectedTeacherId: null, lastOutcome: 'none' };
      }

      const exists = state.shuffledTeachers.some((t) => t.id === action.teacherId);
      if (!exists) return state;

      const isLockedTeacher = Object.values(state.lockedMatches).includes(action.teacherId);
      if (isLockedTeacher) return state;

      return {
        ...state,
        selectedTeacherId:
          state.selectedTeacherId === action.teacherId ? null : action.teacherId,
        lastOutcome: 'none',
      };
    }

    case 'PAIR_TEACHER_TREE': {
      if (state.isComplete || isResolvingBounce) return state;

      const teacher = state.shuffledTeachers.find((t) => t.id === action.teacherId);
      const treeExists = state.shuffledTrees.some((tr) => tr.id === action.treeId);
      if (!teacher || !treeExists) return state;

      // Locked trees and locked teachers can never be displaced or swapped
      if (state.lockedMatches[action.treeId]) return state;
      if (Object.values(state.lockedMatches).includes(teacher.id)) return state;

      return {
        ...state,
        draftPlacements: placeTeacherOnTree(
          state.draftPlacements,
          teacher.id,
          action.treeId,
        ),
        selectedTeacherId: null,
        lastOutcome: 'place',
      };
    }

    case 'REMOVE_PLACED': {
      if (state.isComplete || isResolvingBounce) return state;
      if (state.lockedMatches[action.treeId]) return state;
      if (!state.draftPlacements[action.treeId]) return state;

      return {
        ...state,
        draftPlacements: removeTeacherFromTree(state.draftPlacements, action.treeId),
        lastOutcome: 'none',
      };
    }

    case 'SUBMIT_CHECK': {
      if (state.isComplete || isResolvingBounce) return state;
      if (state.shuffledTeachers.length === 0) return state;

      const openTrees = state.shuffledTrees.filter((tr) => !state.lockedMatches[tr.id]);
      if (openTrees.length === 0) return state;

      // Require every open tree to have a teacher placed before checking
      const allOpenTreesPaired = openTrees.every((tr) =>
        Boolean(state.draftPlacements[tr.id]),
      );
      if (!allOpenTreesPaired) return state;

      const nextAttempts = state.roundAttempts + 1;
      const nextLocked = { ...state.lockedMatches };
      const nextDraft = { ...state.draftPlacements };
      const nextBouncing: Record<string, WrongBounceEntry> = {};

      let newlyLockedCount = 0;
      let missedCount = 0;

      for (const tree of openTrees) {
        const placedTeacherId = state.draftPlacements[tree.id];
        const isCorrect = isTeacherCorrectForTree(
          state.shuffledTeachers,
          placedTeacherId,
          tree.id,
        );
        if (isCorrect) {
          nextLocked[tree.id] = placedTeacherId;
          delete nextDraft[tree.id];
          newlyLockedCount += 1;
        } else {
          missedCount += 1;
          const placedTeacher = state.shuffledTeachers.find(
            (t) => t.id === placedTeacherId,
          );
          nextBouncing[tree.id] = {
            treeId: tree.id,
            teacherId: placedTeacherId,
            teacherName: placedTeacher?.name ?? 'Teacher',
            attemptSeq: nextAttempts,
          };
        }
      }

      const totalLocked = Object.keys(nextLocked).length;
      const totalPairs = state.shuffledTeachers.length;
      const isComplete = totalLocked === totalPairs && missedCount === 0;

      const historyRecord: RoundAttemptRecord = {
        roundNumber: nextAttempts,
        lockedCount: totalLocked,
        newlyLockedCount,
        missedCount,
        statuses: state.shuffledTrees.map((tree) =>
          nextLocked[tree.id] ? 'locked' : 'missed',
        ),
      };

      return {
        ...state,
        lockedMatches: nextLocked,
        draftPlacements: nextDraft,
        bouncingWrongTrees: nextBouncing,
        roundAttempts: nextAttempts,
        roundHistory: [...state.roundHistory, historyRecord],
        lastCheckSummary: {
          roundNumber: nextAttempts,
          totalLocked,
          newlyLocked: newlyLockedCount,
          missedCount,
          totalPairs,
        },
        selectedTeacherId: null,
        isComplete,
        lastOutcome: isComplete
          ? 'win'
          : newlyLockedCount > 0
            ? 'match'
            : 'wrong',
      };
    }

    case 'CLEAR_BOUNCED_TREES': {
      if (!isResolvingBounce) return state;

      const nextDraft = { ...state.draftPlacements };
      for (const treeId of Object.keys(state.bouncingWrongTrees)) {
        delete nextDraft[treeId];
      }

      return {
        ...state,
        draftPlacements: nextDraft,
        bouncingWrongTrees: {},
        lastOutcome: 'none',
      };
    }
  }
}
