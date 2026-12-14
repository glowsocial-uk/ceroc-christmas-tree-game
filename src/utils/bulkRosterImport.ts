import { GameEditionId, RosterConfig, TeacherEntry, TreeEntry } from '../game/types';
import { sanitizePlainText } from './assetPaths';

export interface ClassifiedUploadFilename {
  kind: 'portrait' | 'tree';
  displayName: string;
  normalizedKey: string;
  isGenericFilename: boolean;
}

export interface StagedBulkItem {
  id: string;
  kind: 'portrait' | 'tree';
  dataUrl: string;
  suggestedName: string;
  originalFilename: string;
  bytes: number;
  width: number;
  height: number;
}

const TREE_KEYWORD_RE = /(?:^|[\s_-])(trees?|xmas|christmas|fir)(?=$|[\s_-])/i;
const GENERIC_TREE_SUBSTRING_RE = /(tree|xmas|fir)/i;
const GENERIC_CAMERA_RE =
  /^(?:whatsapp[\s_-]*image|img|pxl|dsc|mvimg|photo|image|screenshot|dcim|file)(?:[\s_-]*\d+|$)/i;
const STRIP_ROLE_KEYWORDS_RE =
  /\b(trees?|teachers?|portraits?|profiles?|headshots?|photos?|christmas|xmas|fir)\b/gi;

export function normalizeTeacherMatchKey(name: string): string {
  return sanitizePlainText(name)
    .toLowerCase()
    .replace(/\s*&\s*/g, ' & ')
    .replace(/\s+/g, ' ')
    .trim();
}

function toFestiveTitleCase(raw: string): string {
  const words = sanitizePlainText(raw).split(' ').filter(Boolean);
  return words
    .map((word) => {
      if (word === '&') return '&';
      const lower = word.toLowerCase();
      return lower.replace(/(^|['’])([a-z])/g, (_, sep: string, ch: string) => {
        return `${sep}${ch.toUpperCase()}`;
      });
    })
    .join(' ');
}

/**
 * Classifies an uploaded filename into 'tree' or 'portrait' and extracts a clean
 * Title Case teacher display name while preserving '&' (e.g. "Greg & Lynn").
 */
export function classifyUploadFilename(filename: string): ClassifiedUploadFilename {
  const baseNoExt = filename.replace(/\.[^/.]+$/, '');
  const normalizedSeparators = baseNoExt
    .replace(/[_-]+/g, ' ')
    .replace(/\s*&\s*/g, ' & ')
    .replace(/\s*\(\d+\)\s*$/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  const isTree =
    TREE_KEYWORD_RE.test(baseNoExt) || GENERIC_TREE_SUBSTRING_RE.test(baseNoExt);
  const kind: 'portrait' | 'tree' = isTree ? 'tree' : 'portrait';

  const withoutKeywords = normalizedSeparators
    .replace(STRIP_ROLE_KEYWORDS_RE, ' ')
    .replace(/\s*&\s*/g, ' & ')
    .replace(/^[\s&]+|[\s&]+$/g, (match) => (match.includes('&') ? '' : ''))
    .replace(/\s+/g, ' ')
    .trim();

  const isGeneric =
    !withoutKeywords ||
    GENERIC_CAMERA_RE.test(withoutKeywords) ||
    /^\d[\d\s.:-]*$/.test(withoutKeywords);

  const displayName = isGeneric ? '' : toFestiveTitleCase(withoutKeywords);
  return {
    kind,
    displayName,
    normalizedKey: displayName ? normalizeTeacherMatchKey(displayName) : '',
    isGenericFilename: isGeneric,
  };
}

/**
 * Detects built-in starter placeholder pairs (e.g. Round 2 starter seeds)
 * so bulk upload can replace them cleanly without removing real published teachers.
 */
export function isStarterPlaceholderTeacher(teacher: TeacherEntry): boolean {
  const trimmedName = sanitizePlainText(teacher.name);
  if (/^Round\s*2\s+Teacher\s+\d+$/i.test(trimmedName)) {
    return true;
  }
  if (
    /^r2-teacher-\d+$/i.test(teacher.id) &&
    /teacher_\d+\.(?:jpg|jpeg|png|webp)$/i.test(teacher.photoUrl)
  ) {
    return true;
  }
  return false;
}

export function countStarterPlaceholderPairs(roster: RosterConfig): number {
  return roster.teachers.filter((teacher) => isStarterPlaceholderTeacher(teacher)).length;
}

export function removeStarterPlaceholdersFromRoster(roster: RosterConfig): RosterConfig {
  const remainingTeachers = roster.teachers.filter(
    (teacher) => !isStarterPlaceholderTeacher(teacher),
  );
  const usedTreeIds = new Set(remainingTeachers.map((t) => t.assignedTreeId));
  const remainingTrees = roster.trees.filter((tree) => {
    if (usedTreeIds.has(tree.id)) return true;
    // Keep non-placeholder custom trees only if unassigned intentionally; drop starter r2-tree-N
    return !/^r2-tree-\d+$/i.test(tree.id);
  });

  return {
    ...roster,
    teachers: remainingTeachers,
    trees: remainingTrees,
  };
}

export function createPairEntry(params: {
  edition: GameEditionId;
  teacherName: string;
  teacherPhotoUrl: string;
  treePhotoUrl: string;
  treeNumber: number;
  funFact?: string;
}): { teacher: TeacherEntry; tree: TreeEntry } {
  const prefix = params.edition === 'round1' ? 'r1' : 'r2';
  const uid = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const treeId = `${prefix}-tree-${uid}`;
  const teacherId = `${prefix}-teacher-${uid}`;

  return {
    tree: {
      id: treeId,
      label: `Tree ${params.treeNumber}`,
      photoUrl: params.treePhotoUrl,
    },
    teacher: {
      id: teacherId,
      name: sanitizePlainText(params.teacherName),
      photoUrl: params.teacherPhotoUrl,
      assignedTreeId: treeId,
      ...(params.funFact ? { funFact: sanitizePlainText(params.funFact) } : {}),
    },
  };
}

export interface SmartBulkImportResult {
  nextRoster: RosterConfig;
  pairedTeachersCreated: number;
  updatedExistingPhotos: number;
  replacedPlaceholdersCount: number;
  unmatchedPortraits: StagedBulkItem[];
  unmatchedTrees: StagedBulkItem[];
}

/**
 * Processes a mixed batch of named or raw camera photos:
 * 1) Updates existing matching teachers' photos when enabled.
 * 2) Auto-pairs portraits + trees sharing the same normalized teacher name.
 * 3) Sends any remaining unmatched portraits/trees to the Unpaired Staging Tray.
 * 4) Replaces starter placeholder rows automatically when requested.
 */
export function applySmartMixedBatchToRoster(params: {
  roster: RosterConfig;
  edition: GameEditionId;
  incomingItems: StagedBulkItem[];
  replacePlaceholders: boolean;
  updateExistingByName?: boolean;
}): SmartBulkImportResult {
  const {
    roster,
    edition,
    incomingItems,
    replacePlaceholders,
    updateExistingByName = true,
  } = params;

  let workingTeachers = roster.teachers.map((t) => ({ ...t }));
  let workingTrees = roster.trees.map((tr) => ({ ...tr }));
  const treeIndexById = new Map<string, number>();
  workingTrees.forEach((tr, idx) => treeIndexById.set(tr.id, idx));

  const existingByKey = new Map<string, number>();
  workingTeachers.forEach((t, idx) => {
    if (!isStarterPlaceholderTeacher(t)) {
      const key = normalizeTeacherMatchKey(t.name);
      if (key && !existingByKey.has(key)) {
        existingByKey.set(key, idx);
      }
    }
  });

  let updatedExistingPhotos = 0;
  const buckets = new Map<
    string,
    { displayName: string; portraits: StagedBulkItem[]; trees: StagedBulkItem[] }
  >();
  const unmatchedPortraits: StagedBulkItem[] = [];
  const unmatchedTrees: StagedBulkItem[] = [];

  for (const item of incomingItems) {
    const key = normalizeTeacherMatchKey(item.suggestedName);
    if (!key) {
      if (item.kind === 'portrait') {
        unmatchedPortraits.push(item);
      } else {
        unmatchedTrees.push(item);
      }
      continue;
    }

    if (updateExistingByName && existingByKey.has(key)) {
      const tIdx = existingByKey.get(key)!;
      const targetTeacher = workingTeachers[tIdx];
      if (item.kind === 'portrait') {
        workingTeachers[tIdx] = { ...targetTeacher, photoUrl: item.dataUrl };
        updatedExistingPhotos += 1;
        continue;
      } else {
        const trIdx = treeIndexById.get(targetTeacher.assignedTreeId);
        if (trIdx !== undefined) {
          workingTrees[trIdx] = { ...workingTrees[trIdx], photoUrl: item.dataUrl };
          updatedExistingPhotos += 1;
          continue;
        }
      }
    }

    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = {
        displayName: sanitizePlainText(item.suggestedName),
        portraits: [],
        trees: [],
      };
      buckets.set(key, bucket);
    }
    if (item.kind === 'portrait') {
      bucket.portraits.push(item);
    } else {
      bucket.trees.push(item);
    }
  }

  const readyPairs: Array<{ name: string; portrait: StagedBulkItem; tree: StagedBulkItem }> = [];
  for (const bucket of buckets.values()) {
    const pairCount = Math.min(bucket.portraits.length, bucket.trees.length);
    for (let i = 0; i < pairCount; i++) {
      readyPairs.push({
        name: bucket.displayName,
        portrait: bucket.portraits[i],
        tree: bucket.trees[i],
      });
    }
    for (let i = pairCount; i < bucket.portraits.length; i++) {
      unmatchedPortraits.push(bucket.portraits[i]);
    }
    for (let i = pairCount; i < bucket.trees.length; i++) {
      unmatchedTrees.push(bucket.trees[i]);
    }
  }

  let replacedPlaceholdersCount = 0;
  if (replacePlaceholders && (readyPairs.length > 0 || updatedExistingPhotos > 0)) {
    replacedPlaceholdersCount = countStarterPlaceholderPairs({
      ...roster,
      teachers: workingTeachers,
      trees: workingTrees,
    });
    if (replacedPlaceholdersCount > 0) {
      const stripped = removeStarterPlaceholdersFromRoster({
        ...roster,
        teachers: workingTeachers,
        trees: workingTrees,
      });
      workingTeachers = stripped.teachers;
      workingTrees = stripped.trees;
    }
  }

  let nextTreeNum = workingTrees.length + 1;
  for (const pair of readyPairs) {
    const created = createPairEntry({
      edition,
      teacherName: pair.name,
      teacherPhotoUrl: pair.portrait.dataUrl,
      treePhotoUrl: pair.tree.dataUrl,
      treeNumber: nextTreeNum,
    });
    nextTreeNum += 1;
    workingTeachers.push(created.teacher);
    workingTrees.push(created.tree);
  }

  return {
    nextRoster: {
      ...roster,
      teachers: workingTeachers,
      trees: workingTrees,
    },
    pairedTeachersCreated: readyPairs.length,
    updatedExistingPhotos,
    replacedPlaceholdersCount,
    unmatchedPortraits,
    unmatchedTrees,
  };
}

export interface ParsedClueLine {
  teacherName: string;
  clue: string;
}

/**
 * Parses multi-line "Teacher Name: Tree description" (also tolerating '-', '—', '|', or tab).
 */
export function parseBulkCluesText(rawText: string): ParsedClueLine[] {
  const lines = rawText.split(/\r?\n/);
  const parsed: ParsedClueLine[] = [];

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;

    // Prefer first ':' unless absent; fallback to ' - ', ' — ', '|', or tab
    let splitIdx = trimmed.indexOf(':');
    let sepLength = 1;

    if (splitIdx <= 0) {
      const altMatch = /\s+(?:—|–|-|\|)\s+|\t/.exec(trimmed);
      if (altMatch && altMatch.index > 0) {
        splitIdx = altMatch.index;
        sepLength = altMatch[0].length;
      }
    }

    if (splitIdx <= 0) continue;
    const teacherName = sanitizePlainText(trimmed.slice(0, splitIdx));
    const clue = sanitizePlainText(trimmed.slice(splitIdx + sepLength));
    if (teacherName && clue) {
      parsed.push({ teacherName, clue });
    }
  }

  return parsed;
}

export function applyBulkCluesToTeachers(
  teachers: TeacherEntry[],
  rawText: string,
): {
  updatedTeachers: TeacherEntry[];
  matchedCount: number;
  unmatchedNames: string[];
} {
  const parsed = parseBulkCluesText(rawText);
  const clueByKey = new Map<string, string>();
  const unmatchedNames: string[] = [];

  const teacherKeys = new Set(
    teachers.map((t) => normalizeTeacherMatchKey(t.name)).filter(Boolean),
  );

  for (const line of parsed) {
    const key = normalizeTeacherMatchKey(line.teacherName);
    if (!key) continue;
    if (teacherKeys.has(key)) {
      clueByKey.set(key, line.clue);
    } else {
      unmatchedNames.push(line.teacherName);
    }
  }

  let matchedCount = 0;
  const updatedTeachers = teachers.map((teacher) => {
    const key = normalizeTeacherMatchKey(teacher.name);
    const matchedClue = key ? clueByKey.get(key) : undefined;
    if (!matchedClue) return teacher;
    matchedCount += 1;
    return {
      ...teacher,
      funFact: matchedClue,
    };
  });

  return {
    updatedTeachers,
    matchedCount,
    unmatchedNames,
  };
}
