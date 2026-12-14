import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assignTreeWithSwap,
  buildMultiRoundConfigFromPublishedData,
  buildRosterFromPublishedData,
  buildRound2StarterRoster,
  buildShuffledBoard,
  createInitialRoundState,
  isTeacherCorrectForTree,
  loadSavedRoundProgress,
  parseRosterImport,
  placeTeacherOnTree,
  removeTeacherFromTree,
  roundReducer,
  saveRoundProgress,
  serializeRosterExport,
  validateRoster,
  type PublishedGameDataShape,
} from './matchLogic';
import { MultiRoundGameConfig, RosterConfig, TeacherEntry, TreeEntry } from './types';
import publishedGameData from '../data/publishedGameData.json';
import {
  formatFestiveTreeLabel,
  isSafeImageUrl,
  normalizeAssetPath,
  sanitizePlainText,
  toPublishedAssetPath,
  validateCustomImageUrl,
} from '../utils/assetPaths';
import {
  GITHUB_API_BASE,
  INDEX_HTML_PATH,
  PUBLISHED_DATA_PATH,
  detectGitHubRepoTarget,
  prepareMultiRoundPublishPayload,
  preparePublishPayload,
  publishMultiRoundToGitHub,
  publishRosterToGitHub,
  updateIndexHtmlOgTags,
  validateRosterForPublish,
} from '../utils/githubPublish';
import {
  OG_LIVE_REPO_PATH,
  selectOgPreviewFeaturedPairs,
} from '../utils/ogBannerGenerator';
import { estimateDataUrlBytes } from '../utils/imageUpload';
import {
  buildSafeUploadAssetPaths,
  calculateProportionalDimensions,
  formatShortTimestamp,
  getMaxDimensionForRole,
} from '../utils/imageProcessor';
import {
  applyBulkCluesToTeachers,
  applySmartMixedBatchToRoster,
  classifyUploadFilename,
  countStarterPlaceholderPairs,
  removeStarterPlaceholdersFromRoster,
  type StagedBulkItem,
} from '../utils/bulkRosterImport';
import type { PublishProgressUpdate } from '../utils/githubPublish';
import {
  HOST_PASSCODE,
  resolveEditionFromUrl,
  shouldOpenHostGateFromUrl,
  verifyHostPasscode,
} from '../utils/hostGate';
import {
  buildEmojiGrid,
  buildRoundRows,
  buildShareSummary,
  computeNextPersonalBests,
  EMPTY_PERSONAL_BESTS,
  loadPersonalBests,
  savePersonalBests,
} from '../utils/shareScore';

const FIXTURE_TREES: TreeEntry[] = [
  { id: 'tree-1', label: 'Tree 1', photoUrl: '/test/tree_1.jpg' },
  { id: 'tree-2', label: 'Tree 2', photoUrl: '/test/tree_2.jpg' },
  { id: 'tree-3', label: 'Tree 3', photoUrl: '/test/tree_3.jpg' },
  { id: 'tree-4', label: 'Tree 4', photoUrl: '/test/tree_4.jpg' },
  { id: 'tree-5', label: 'Tree 5', photoUrl: '/test/tree_5.jpg' },
  { id: 'tree-6', label: 'Tree 6', photoUrl: '/test/tree_6.jpg' },
];

const FIXTURE_TEACHERS: TeacherEntry[] = [
  { id: 'teacher-1', name: 'Sophie Bennett', photoUrl: '/test/t1.jpg', assignedTreeId: 'tree-1', funFact: 'Warm gold baubles' },
  { id: 'teacher-2', name: 'Oliver Hughes', photoUrl: '/test/t2.jpg', assignedTreeId: 'tree-2' },
  { id: 'teacher-3', name: 'Chloe Griffiths', photoUrl: '/test/t3.jpg', assignedTreeId: 'tree-3' },
  { id: 'teacher-4', name: 'Marcus Grant', photoUrl: '/test/t4.jpg', assignedTreeId: 'tree-4' },
  { id: 'teacher-5', name: 'Priya Patel', photoUrl: '/test/t5.jpg', assignedTreeId: 'tree-5' },
  { id: 'teacher-6', name: 'Callum Reid', photoUrl: '/test/t6.jpg', assignedTreeId: 'tree-6' },
];

const FIXTURE_ROSTER: RosterConfig = {
  teachers: FIXTURE_TEACHERS,
  trees: FIXTURE_TREES,
  badgeLogoUrl: '/ceroc-christmas-tree-game/ceroc-logo.png',
  seasonTitle: 'Ceroc Christmas Party 2026',
};

test('isTeacherCorrectForTree returns true only for the assigned tree', () => {
  assert.equal(isTeacherCorrectForTree(FIXTURE_TEACHERS, 'teacher-1', 'tree-1'), true);
  assert.equal(isTeacherCorrectForTree(FIXTURE_TEACHERS, 'teacher-1', 'tree-2'), false);
  assert.equal(isTeacherCorrectForTree(FIXTURE_TEACHERS, 'missing', 'tree-1'), false);
});

test('placeTeacherOnTree moves a teacher cleanly and swaps when moving between occupied open trees', () => {
  let placements: Record<string, string> = {};
  placements = placeTeacherOnTree(placements, 'teacher-1', 'tree-2');
  assert.deepEqual(placements, { 'tree-2': 'teacher-1' });

  placements = placeTeacherOnTree(placements, 'teacher-1', 'tree-3');
  assert.deepEqual(placements, { 'tree-3': 'teacher-1' });

  placements = placeTeacherOnTree(placements, 'teacher-2', 'tree-3');
  assert.deepEqual(placements, { 'tree-3': 'teacher-2' });

  // Place teacher-1 on tree-1, then drop teacher-1 onto occupied tree-3 -> swaps cleanly
  placements = placeTeacherOnTree(placements, 'teacher-1', 'tree-1');
  placements = placeTeacherOnTree(placements, 'teacher-1', 'tree-3');
  assert.deepEqual(placements, { 'tree-3': 'teacher-1', 'tree-1': 'teacher-2' });

  placements = removeTeacherFromTree(placements, 'tree-3');
  assert.deepEqual(placements, { 'tree-1': 'teacher-2' });
});

test('assignTreeWithSwap swaps assigned trees between two teachers', () => {
  const updated = assignTreeWithSwap(FIXTURE_TEACHERS, 'teacher-1', 'tree-3');
  const t1 = updated.find((t) => t.id === 'teacher-1');
  const t3 = updated.find((t) => t.id === 'teacher-3');
  assert.equal(t1?.assignedTreeId, 'tree-3');
  assert.equal(t3?.assignedTreeId, 'tree-1');
});

test('buildShuffledBoard avoids trivial 1-to-1 row alignment for 2+ pairs and handles 1 pair', () => {
  const twoTeachers = FIXTURE_TEACHERS.slice(0, 2);
  const twoTrees = FIXTURE_TREES.slice(0, 2);
  const { shuffledTeachers, shuffledTrees } = buildShuffledBoard(
    twoTeachers,
    twoTrees,
    () => 0.99,
  );
  const allAligned = shuffledTeachers.every(
    (teacher, idx) => teacher.assignedTreeId === shuffledTrees[idx].id,
  );
  assert.equal(allAligned, false);

  const onePair = buildShuffledBoard(
    FIXTURE_TEACHERS.slice(0, 1),
    FIXTURE_TREES.slice(0, 1),
  );
  assert.equal(onePair.shuffledTeachers.length, 1);
  assert.equal(onePair.shuffledTrees.length, 1);
});

test('validateRoster supports 1+ pairs and rejects empty or duplicate assignments', () => {
  assert.equal(validateRoster(FIXTURE_TEACHERS.slice(0, 1), FIXTURE_TREES.slice(0, 1)).valid, true);
  assert.equal(validateRoster([], []).valid, false);

  const duplicateTeachers = FIXTURE_TEACHERS.map((t) => ({
    ...t,
    assignedTreeId: 'tree-1',
  }));
  const invalid = validateRoster(duplicateTeachers, FIXTURE_TREES);
  assert.equal(invalid.valid, false);
  assert.ok(invalid.errors.length > 0);
});

test('roundReducer locks correct matches, bounces only wrong guesses back, and ignores incomplete checks', () => {
  let state = createInitialRoundState(FIXTURE_ROSTER);

  // Incomplete board cannot submit
  state = roundReducer(state, {
    type: 'PAIR_TEACHER_TREE',
    teacherId: 'teacher-1',
    treeId: 'tree-1',
  });
  state = roundReducer(state, { type: 'SUBMIT_CHECK' });
  assert.equal(state.roundAttempts, 0);

  // Place 4 right (1,2,3,4) and swap 5 & 6 wrong
  state = roundReducer(state, { type: 'PAIR_TEACHER_TREE', teacherId: 'teacher-2', treeId: 'tree-2' });
  state = roundReducer(state, { type: 'PAIR_TEACHER_TREE', teacherId: 'teacher-3', treeId: 'tree-3' });
  state = roundReducer(state, { type: 'PAIR_TEACHER_TREE', teacherId: 'teacher-4', treeId: 'tree-4' });
  state = roundReducer(state, { type: 'PAIR_TEACHER_TREE', teacherId: 'teacher-6', treeId: 'tree-5' });
  state = roundReducer(state, { type: 'PAIR_TEACHER_TREE', teacherId: 'teacher-5', treeId: 'tree-6' });

  state = roundReducer(state, { type: 'SUBMIT_CHECK' });
  assert.equal(state.roundAttempts, 1);
  assert.equal(state.isComplete, false);
  assert.equal(state.lastOutcome, 'match');
  assert.equal(Object.keys(state.lockedMatches).length, 4);
  assert.equal(state.lockedMatches['tree-1'], 'teacher-1');
  assert.equal(state.lockedMatches['tree-4'], 'teacher-4');
  // Wrong trees are temporarily held in bouncingWrongTrees + draftPlacements for 900ms highlight
  assert.equal(Object.keys(state.bouncingWrongTrees).length, 2);
  assert.equal(state.bouncingWrongTrees['tree-5']?.teacherId, 'teacher-6');
  assert.equal(state.bouncingWrongTrees['tree-6']?.teacherId, 'teacher-5');
  assert.equal(state.lastCheckSummary?.totalLocked, 4);
  assert.equal(state.lastCheckSummary?.missedCount, 2);

  // During 900ms bounce resolution, interactions are ignored
  const frozenState = roundReducer(state, {
    type: 'PAIR_TEACHER_TREE',
    teacherId: 'teacher-5',
    treeId: 'tree-5',
  });
  assert.equal(frozenState, state);

  // After bounce clears, ONLY wrong guesses are removed while locked matches remain intact
  state = roundReducer(state, { type: 'CLEAR_BOUNCED_TREES' });
  assert.deepEqual(state.bouncingWrongTrees, {});
  assert.deepEqual(state.draftPlacements, {});
  assert.equal(Object.keys(state.lockedMatches).length, 4);

  // Locked teachers and locked trees cannot be overwritten or removed
  const blockedPair = roundReducer(state, {
    type: 'PAIR_TEACHER_TREE',
    teacherId: 'teacher-5',
    treeId: 'tree-1',
  });
  assert.equal(blockedPair.lockedMatches['tree-1'], 'teacher-1');
  assert.equal(blockedPair.draftPlacements['tree-1'], undefined);

  // Fix remaining 2 teachers and submit round 2 -> completes round
  state = roundReducer(state, { type: 'PAIR_TEACHER_TREE', teacherId: 'teacher-5', treeId: 'tree-5' });
  state = roundReducer(state, { type: 'PAIR_TEACHER_TREE', teacherId: 'teacher-6', treeId: 'tree-6' });
  state = roundReducer(state, { type: 'SUBMIT_CHECK' });
  assert.equal(state.roundAttempts, 2);
  assert.equal(state.isComplete, true);
  assert.equal(state.lastOutcome, 'win');
  assert.equal(Object.keys(state.lockedMatches).length, 6);
  assert.deepEqual(state.draftPlacements, {});
  assert.equal(state.roundHistory.length, 2);
});

test('roundReducer handles 0-locked round cleanly and resets across 50 rapid rounds', () => {
  let state = createInitialRoundState(FIXTURE_ROSTER);
  // All 6 placed on wrong trees
  for (let i = 0; i < 6; i++) {
    state = roundReducer(state, {
      type: 'PAIR_TEACHER_TREE',
      teacherId: `teacher-${i + 1}`,
      treeId: `tree-${((i + 1) % 6) + 1}`,
    });
  }
  state = roundReducer(state, { type: 'SUBMIT_CHECK' });
  assert.equal(state.roundAttempts, 1);
  assert.equal(state.lastOutcome, 'wrong');
  assert.equal(Object.keys(state.lockedMatches).length, 0);
  assert.equal(Object.keys(state.bouncingWrongTrees).length, 6);
  assert.equal(state.lastCheckSummary?.totalLocked, 0);

  state = roundReducer(state, { type: 'CLEAR_BOUNCED_TREES' });
  assert.deepEqual(state.draftPlacements, {});

  // 50 rapid reset rounds leave zero leaked selections, locked matches, or history
  for (let i = 0; i < 50; i++) {
    state = roundReducer(state, {
      type: 'RESET_ROUND',
      roster: FIXTURE_ROSTER,
    });
  }
  assert.equal(state.selectedTeacherId, null);
  assert.equal(state.roundAttempts, 0);
  assert.deepEqual(state.lockedMatches, {});
  assert.deepEqual(state.draftPlacements, {});
  assert.deepEqual(state.bouncingWrongTrees, {});
  assert.deepEqual(state.roundHistory, []);
  assert.equal(state.isComplete, false);
});

test('roundReducer handles 12 pairs cleanly on first-try victory', () => {
  const twelveTrees: TreeEntry[] = Array.from({ length: 12 }, (_, idx) => ({
    id: `t-${idx + 1}`,
    label: `Tree ${idx + 1}`,
    photoUrl: '',
  }));
  const twelveTeachers: TeacherEntry[] = Array.from({ length: 12 }, (_, idx) => ({
    id: `p-${idx + 1}`,
    name: `Teacher ${idx + 1}`,
    photoUrl: '',
    assignedTreeId: `t-${idx + 1}`,
  }));
  const bigRoster: RosterConfig = {
    teachers: twelveTeachers,
    trees: twelveTrees,
    badgeLogoUrl: '',
  };

  let state = createInitialRoundState(bigRoster);
  for (let i = 0; i < 12; i++) {
    state = roundReducer(state, {
      type: 'PAIR_TEACHER_TREE',
      teacherId: `p-${i + 1}`,
      treeId: `t-${i + 1}`,
    });
  }
  state = roundReducer(state, { type: 'SUBMIT_CHECK' });
  assert.equal(state.isComplete, true);
  assert.equal(state.roundAttempts, 1);
  assert.equal(Object.keys(state.lockedMatches).length, 12);

  const summary = buildShareSummary(state);
  assert.equal(summary.isFirstTry, true);
  assert.equal(summary.headline, 'Solved in 1 Round — First-Try Showstopper!');
});

test('buildRoundRows, buildEmojiGrid, buildShareSummary, and computeNextPersonalBests produce spoiler-free multi-round output', () => {
  let state = createInitialRoundState(FIXTURE_ROSTER);

  // Round 1: 4 correct, 2 wrong
  state = roundReducer(state, { type: 'PAIR_TEACHER_TREE', teacherId: 'teacher-1', treeId: 'tree-1' });
  state = roundReducer(state, { type: 'PAIR_TEACHER_TREE', teacherId: 'teacher-2', treeId: 'tree-2' });
  state = roundReducer(state, { type: 'PAIR_TEACHER_TREE', teacherId: 'teacher-3', treeId: 'tree-3' });
  state = roundReducer(state, { type: 'PAIR_TEACHER_TREE', teacherId: 'teacher-4', treeId: 'tree-4' });
  state = roundReducer(state, { type: 'PAIR_TEACHER_TREE', teacherId: 'teacher-6', treeId: 'tree-5' });
  state = roundReducer(state, { type: 'PAIR_TEACHER_TREE', teacherId: 'teacher-5', treeId: 'tree-6' });
  state = roundReducer(state, { type: 'SUBMIT_CHECK' });
  state = roundReducer(state, { type: 'CLEAR_BOUNCED_TREES' });

  // Round 2: fix remaining 2
  state = roundReducer(state, { type: 'PAIR_TEACHER_TREE', teacherId: 'teacher-5', treeId: 'tree-5' });
  state = roundReducer(state, { type: 'PAIR_TEACHER_TREE', teacherId: 'teacher-6', treeId: 'tree-6' });
  state = roundReducer(state, { type: 'SUBMIT_CHECK' });

  const rows = buildRoundRows(state);
  assert.equal(rows.length, 2);
  assert.equal(rows[0]?.includes('🟢'), true);
  assert.equal(rows[0]?.includes('🟠'), true);
  assert.equal(rows[1], '🟢🟢🟢🟢🟢🟢');

  const grid = buildEmojiGrid(state);
  assert.equal(grid.split('\n').length, 2);

  const summary = buildShareSummary(state, 'https://example.test/ceroc');
  assert.equal(summary.roundsTaken, 2);
  assert.equal(summary.total, 6);
  assert.equal(summary.headline, 'Solved in 2 Rounds!');
  assert.ok(summary.shareText.includes('All 6 Matched in 2 Rounds!'));
  assert.ok(summary.shareText.includes('https://example.test/ceroc'));
  // Ensure spoiler-free: no teacher names inside shareText
  assert.equal(summary.shareText.includes('Sophie Bennett'), false);

  const bestUpdate = computeNextPersonalBests(EMPTY_PERSONAL_BESTS, state);
  assert.equal(bestUpdate.isNewBest, true);
  assert.equal(bestUpdate.next.roundsPlayed, 1);
  assert.equal(bestUpdate.next.bestRounds, 2);
  assert.equal(bestUpdate.next.bestScoreLabel, '2 Rounds');
  assert.equal(bestUpdate.next.firstTryWins, 0);
});

test('serializeRosterExport and parseRosterImport round-trip cleanly and reject invalid JSON', () => {
  const exported = serializeRosterExport(FIXTURE_ROSTER);
  const imported = parseRosterImport(exported);
  assert.equal(imported.error, undefined);
  assert.equal(imported.roster?.teachers.length, 6);
  assert.equal(imported.roster?.teachers[0]?.funFact, 'Warm gold baubles');
  assert.equal(imported.roster?.seasonTitle, 'Ceroc Christmas Party 2026');

  const badJson = parseRosterImport('{bad json');
  assert.ok(badJson.error);
});

test('normalizeAssetPath prefixes unprefixed local asset paths and maps bundled assets', () => {
  assert.equal(
    normalizeAssetPath('/src/assets/images/teacher_1.jpg'),
    '/ceroc-christmas-tree-game/src/assets/images/teacher_1.jpg',
  );
  assert.equal(
    normalizeAssetPath('/src/assets/images/teacher_1.jpg', {
      'teacher_1.jpg': '/ceroc-christmas-tree-game/assets/teacher_1-hash.jpg',
    }),
    '/ceroc-christmas-tree-game/assets/teacher_1-hash.jpg',
  );
  assert.equal(
    normalizeAssetPath('/ceroc-logo.png'),
    '/ceroc-christmas-tree-game/ceroc-logo.png',
  );
  assert.equal(
    normalizeAssetPath('ceroc-logo.png'),
    '/ceroc-christmas-tree-game/ceroc-logo.png',
  );
  assert.equal(
    normalizeAssetPath('./ceroc-logo.png'),
    '/ceroc-christmas-tree-game/ceroc-logo.png',
  );
  assert.equal(normalizeAssetPath('data:image/png;base64,abc'), 'data:image/png;base64,abc');
  assert.equal(
    normalizeAssetPath('https://cdn.example.co.uk/ceroc/tree.jpg'),
    'https://cdn.example.co.uk/ceroc/tree.jpg',
  );
  // Reject unsafe protocols and non-raster data URLs
  assert.equal(normalizeAssetPath('javascript:alert(1)'), '');
  assert.equal(normalizeAssetPath('http://insecure.example.com/photo.jpg'), '');
  assert.equal(normalizeAssetPath('//evil.example.com/photo.jpg'), '');
  assert.equal(normalizeAssetPath('data:image/svg+xml;base64,PHN2Zz4='), '');
  assert.equal(normalizeAssetPath('data:text/html,<script>alert(1)</script>'), '');
});

test('validateCustomImageUrl and sanitizePlainText enforce safe https URLs and clean text', () => {
  assert.equal(isSafeImageUrl('https://images.example.com/a.webp'), true);
  assert.equal(isSafeImageUrl('http://images.example.com/a.webp'), false);
  assert.equal(isSafeImageUrl('javascript:alert(1)'), false);

  assert.equal(validateCustomImageUrl('').valid, true);
  assert.equal(validateCustomImageUrl('https://images.example.com/tree.png').valid, true);
  assert.equal(validateCustomImageUrl('http://images.example.com/tree.png').valid, false);
  assert.equal(validateCustomImageUrl('javascript:alert(1)').valid, false);

  assert.equal(sanitizePlainText('  Sophie\u0000\nBennett  '), 'Sophie Bennett');

  const maliciousRoster = JSON.stringify({
    seasonTitle: 'Ceroc\u0007 Party',
    trees: [{ id: 't1', label: 'Tree\u001b 1', photoUrl: 'javascript:alert(1)' }],
    teachers: [
      {
        id: 'p1',
        name: 'Sophie <script>',
        photoUrl: 'http://insecure.example.com/p1.jpg',
        assignedTreeId: 't1',
      },
    ],
  });
  const imported = parseRosterImport(maliciousRoster);
  assert.equal(imported.roster?.seasonTitle, 'Ceroc Party');
  assert.equal(imported.roster?.trees[0]?.label, 'Tree 1');
  assert.equal(imported.roster?.trees[0]?.photoUrl, '');
  assert.equal(imported.roster?.teachers[0]?.photoUrl, '');
});

test('host gate verifies passcode, secret URL triggers, and round deep links accurately', () => {
  assert.equal(verifyHostPasscode(HOST_PASSCODE), true);
  assert.equal(verifyHostPasscode(`  ${HOST_PASSCODE.toUpperCase()}  `), true);
  assert.equal(verifyHostPasscode('wrong-passcode'), false);

  assert.equal(shouldOpenHostGateFromUrl('?admin=1', ''), true);
  assert.equal(shouldOpenHostGateFromUrl('?host=1', ''), true);
  assert.equal(shouldOpenHostGateFromUrl('?host=true', ''), true);
  assert.equal(shouldOpenHostGateFromUrl('?edit=roster', ''), true);
  assert.equal(shouldOpenHostGateFromUrl('', '#admin'), true);
  assert.equal(shouldOpenHostGateFromUrl('', '#host'), true);
  assert.equal(shouldOpenHostGateFromUrl('', '#staff'), true);
  assert.equal(shouldOpenHostGateFromUrl('', '#edit-roster'), true);
  assert.equal(shouldOpenHostGateFromUrl('', ''), false);
  assert.equal(shouldOpenHostGateFromUrl('?round=1', ''), false);

  assert.equal(resolveEditionFromUrl('?round=1', 'round2'), 'round1');
  assert.equal(resolveEditionFromUrl('?round=2', 'round1'), 'round2');
  assert.equal(resolveEditionFromUrl('', 'round2'), 'round2');
  assert.equal(resolveEditionFromUrl('', 'round1'), 'round1');
});

test('formatFestiveTreeLabel converts generic Tree N labels and preserves custom labels', () => {
  assert.equal(formatFestiveTreeLabel('Tree 1'), 'Festive Tree #1');
  assert.equal(formatFestiveTreeLabel('tree 12'), 'Festive Tree #12');
  assert.equal(formatFestiveTreeLabel('Hallway Pine'), 'Hallway Pine');
  assert.equal(formatFestiveTreeLabel(''), 'Festive Tree');
});

test('publishedGameData.json resolves bundled assets and relative uploads/ paths with BASE_URL', () => {
  const bundledMap = {
    'teacher_1.jpg': '/ceroc-christmas-tree-game/assets/teacher_1-hash.jpg',
    'tree_1.jpg': '/ceroc-christmas-tree-game/assets/tree_1-hash.jpg',
  };
  const liveRoster = buildRosterFromPublishedData(
    publishedGameData as PublishedGameDataShape,
    bundledMap,
  );
  assert.ok(liveRoster.teachers.length >= 1);
  assert.equal(liveRoster.teachers.length, liveRoster.trees.length);
  assert.equal(
    liveRoster.badgeLogoUrl,
    '/ceroc-christmas-tree-game/ceroc-logo.png',
  );
  assert.ok(
    liveRoster.teachers.every(
      (t) =>
        t.photoUrl.startsWith('/ceroc-christmas-tree-game/') ||
        t.photoUrl.startsWith('https://'),
    ),
  );

  // Also test relative src/assets/images/ and uploads/... resolution + reverse mapping
  const bundledFixture = buildRosterFromPublishedData(
    {
      seasonTitle: 'Ceroc Bundled',
      badgeLogoUrl: 'ceroc-logo.png',
      trees: [{ id: 'tr-1', label: 'Tree 1', photoUrl: 'src/assets/images/tree_1.jpg' }],
      teachers: [
        {
          id: 'te-1',
          name: 'Sophie',
          photoUrl: 'src/assets/images/teacher_1.jpg',
          assignedTreeId: 'tr-1',
        },
      ],
    },
    bundledMap,
  );
  assert.equal(
    bundledFixture.teachers[0]?.photoUrl,
    '/ceroc-christmas-tree-game/assets/teacher_1-hash.jpg',
  );
  assert.equal(
    bundledFixture.trees[0]?.photoUrl,
    '/ceroc-christmas-tree-game/assets/tree_1-hash.jpg',
  );

  const uploadedRoster = buildRosterFromPublishedData(
    {
      seasonTitle: 'Ceroc 2027',
      badgeLogoUrl: 'ceroc-logo.png',
      trees: [{ id: 'tr-1', label: 'Tree 1', photoUrl: 'uploads/tree-one.jpg' }],
      teachers: [
        {
          id: 'te-1',
          name: 'Alex',
          photoUrl: 'uploads/teacher-alex.jpg',
          assignedTreeId: 'tr-1',
        },
      ],
    },
    bundledMap,
  );
  assert.equal(
    uploadedRoster.teachers[0]?.photoUrl,
    '/ceroc-christmas-tree-game/uploads/teacher-alex.jpg',
  );
  assert.equal(
    uploadedRoster.trees[0]?.photoUrl,
    '/ceroc-christmas-tree-game/uploads/tree-one.jpg',
  );
  assert.equal(
    toPublishedAssetPath('/ceroc-christmas-tree-game/uploads/teacher-alex.jpg', bundledMap),
    'uploads/teacher-alex.jpg',
  );
  assert.equal(
    toPublishedAssetPath('/ceroc-christmas-tree-game/assets/teacher_1-hash.jpg', bundledMap),
    'src/assets/images/teacher_1.jpg',
  );
  // Traversal in uploads path is rejected
  assert.equal(normalizeAssetPath('uploads/../secret.jpg'), '');
});

test('validateRosterForPublish, preparePublishPayload, and publishRosterToGitHub execute single atomic commit', async () => {
  const sampleBase64 = 'AQIDBAUGBwg='; // 8 bytes
  const sampleDataUrl = `data:image/jpeg;base64,${sampleBase64}`;
  assert.equal(estimateDataUrlBytes(sampleDataUrl), 8);

  const missingPhotoRoster: RosterConfig = {
    teachers: [{ id: 't1', name: 'Sophie', photoUrl: '', assignedTreeId: 'tr1' }],
    trees: [{ id: 'tr1', label: 'Tree 1', photoUrl: sampleDataUrl }],
    badgeLogoUrl: '/ceroc-christmas-tree-game/ceroc-logo.png',
  };
  assert.equal(validateRosterForPublish(missingPhotoRoster).valid, false);

  const bundledMap = {
    'teacher_1.jpg': '/ceroc-christmas-tree-game/assets/teacher_1-hash.jpg',
  };

  const validRoster: RosterConfig = {
    seasonTitle: 'Ceroc 2026',
    badgeLogoUrl: '/ceroc-christmas-tree-game/ceroc-logo.png',
    trees: [
      { id: 'tr1', label: 'Tree 1', photoUrl: sampleDataUrl },
      { id: 'tr2', label: 'Tree 2', photoUrl: 'https://cdn.example.com/tree2.jpg' },
    ],
    teachers: [
      {
        id: 't1',
        name: 'Sophie Bennett',
        photoUrl: '/ceroc-christmas-tree-game/assets/teacher_1-hash.jpg',
        assignedTreeId: 'tr1',
      },
      {
        id: 't2',
        name: 'Oliver Hughes',
        photoUrl: sampleDataUrl,
        assignedTreeId: 'tr2',
      },
    ],
  };

  const plan = preparePublishPayload(validRoster, bundledMap);
  // Identical data URL used for both Tree 1 and Oliver deduplicates into 1 upload blob
  assert.equal(plan.uploads.length, 1);
  assert.match(plan.uploads[0].repoPath, /^public\/uploads\/tree-tree-1-[0-9a-f]{8}\.jpg$/);
  assert.equal(plan.publishedRoster.teachers[0].photoUrl, 'src/assets/images/teacher_1.jpg');
  assert.equal(plan.publishedRoster.teachers[1].photoUrl, plan.uploads[0].publishedPath);
  assert.equal(plan.publishedRoster.badgeLogoUrl, 'ceroc-logo.png');

  const calls: Array<{ method: string; url: string; body?: unknown }> = [];
  const mockFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method || 'GET';
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ method, url, body });

    if (url === `${GITHUB_API_BASE}/git/ref/heads/main` && method === 'GET') {
      return new Response(JSON.stringify({ object: { sha: 'head-sha-1' } }), { status: 200 });
    }
    if (url === `${GITHUB_API_BASE}/git/commits/head-sha-1` && method === 'GET') {
      return new Response(JSON.stringify({ tree: { sha: 'base-tree-sha-1' } }), { status: 200 });
    }
    if (url === `${GITHUB_API_BASE}/git/blobs` && method === 'POST') {
      const idx = calls.filter((c) => c.url.endsWith('/git/blobs')).length;
      return new Response(JSON.stringify({ sha: `blob-sha-${idx}` }), { status: 201 });
    }
    if (url === `${GITHUB_API_BASE}/git/trees` && method === 'POST') {
      return new Response(JSON.stringify({ sha: 'new-tree-sha-1' }), { status: 201 });
    }
    if (url === `${GITHUB_API_BASE}/git/commits` && method === 'POST') {
      return new Response(
        JSON.stringify({
          sha: 'new-commit-sha-1',
          html_url: 'https://github.com/Ceroc-Socials/ceroc-christmas-tree-game/commit/new-commit-sha-1',
        }),
        { status: 201 },
      );
    }
    if (url === `${GITHUB_API_BASE}/git/refs/heads/main` && method === 'PATCH') {
      return new Response(JSON.stringify({ object: { sha: 'new-commit-sha-1' } }), { status: 200 });
    }
    return new Response(JSON.stringify({ message: 'Unexpected call' }), { status: 500 });
  }) as unknown as typeof fetch;

  const result = await publishRosterToGitHub({
    roster: validRoster,
    token: 'test-token-value',
    bundledImagesByFilename: bundledMap,
    fetchFn: mockFetch,
  });

  assert.equal(result.commitSha, 'new-commit-sha-1');
  assert.equal(result.uploadedFilesCount, 1);
  assert.equal(result.pairCount, 2);
  // Verify atomic sequence: ref -> commit -> 2 blobs (1 image + 1 json) -> tree -> commit -> patch ref
  assert.equal(calls.length, 7);
  const treeCall = calls.find((c) => c.url.endsWith('/git/trees'));
  const treePayload = treeCall?.body as { tree: Array<{ path: string }> };
  assert.equal(treePayload.tree.some((e) => e.path === PUBLISHED_DATA_PATH), true);
  assert.equal(treePayload.tree.some((e) => e.path.startsWith('public/uploads/')), true);
});

test('selectOgPreviewFeaturedPairs prefers Lyndsey and falls back to Pair #1', () => {
  const withLyndsey: RosterConfig = {
    badgeLogoUrl: '',
    trees: FIXTURE_TREES.slice(0, 4),
    teachers: [
      ...FIXTURE_TEACHERS.slice(0, 2),
      {
        id: 't-lyndsey',
        name: 'Lyndsey',
        photoUrl: '/test/lyndsey.jpg',
        assignedTreeId: 'tree-3',
      },
      FIXTURE_TEACHERS[3],
    ],
  };

  const selected = selectOgPreviewFeaturedPairs(withLyndsey);
  assert.equal(selected.featuredTeacher?.name, 'Lyndsey');
  assert.equal(selected.featuredTrees.length, 2);
  assert.notEqual(selected.featuredTrees[0]?.id, selected.featuredTrees[1]?.id);

  const withoutLyndsey: RosterConfig = {
    badgeLogoUrl: '',
    trees: FIXTURE_TREES.slice(0, 3),
    teachers: FIXTURE_TEACHERS.slice(0, 3),
  };
  const fallback = selectOgPreviewFeaturedPairs(withoutLyndsey);
  assert.equal(fallback.featuredTeacher?.id, 'teacher-1');
  assert.equal(fallback.featuredTrees.length, 2);
});

test('updateIndexHtmlOgTags and publishRosterToGitHub commit og-preview-live.jpg and index.html atomically', async () => {
  const sampleHtml = `<!doctype html>
<html>
  <head>
    <meta property="og:image" content="https://Ceroc-Socials.github.io/ceroc-christmas-tree-game/og-preview.png" />
    <meta property="og:image:secure_url" content="https://Ceroc-Socials.github.io/ceroc-christmas-tree-game/og-preview.png" />
    <meta property="og:image:type" content="image/png" />
    <meta property="og:image:width" content="1200" />
    <meta property="og:image:height" content="630" />
    <meta name="twitter:image" content="https://Ceroc-Socials.github.io/ceroc-christmas-tree-game/og-preview.png" />
  </head>
</html>`;

  const prodBaseUrl = 'https://Ceroc-Socials.github.io/ceroc-christmas-tree-game/';
  const updatedHtml = updateIndexHtmlOgTags(sampleHtml, 1733560000123, prodBaseUrl);
  assert.ok(
    updatedHtml.includes(
      'https://Ceroc-Socials.github.io/ceroc-christmas-tree-game/og-preview-live.jpg?v=1733560000123',
    ),
  );
  assert.ok(updatedHtml.includes('content="image/jpeg"'));
  assert.ok(updatedHtml.includes('content="1200"'));
  assert.ok(updatedHtml.includes('content="630"'));

  const stagingHtml = updateIndexHtmlOgTags(sampleHtml, 1733560000123);
  assert.ok(
    stagingHtml.includes(
      'https://glowsocial-uk.github.io/ceroc-christmas-tree-game/og-preview-live.jpg?v=1733560000123',
    ),
  );

  const ogDataUrl = 'data:image/jpeg;base64,/9j/4AAQSkZJRg==';
  const uploadedBlobs: Array<{ content: string; encoding: string }> = [];
  let committedTree: Array<{ path: string; sha: string }> = [];

  const mockFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method || 'GET';
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;

    if (url === `${GITHUB_API_BASE}/git/ref/heads/main` && method === 'GET') {
      return new Response(JSON.stringify({ object: { sha: 'head-sha-2' } }), { status: 200 });
    }
    if (url === `${GITHUB_API_BASE}/git/commits/head-sha-2` && method === 'GET') {
      return new Response(JSON.stringify({ tree: { sha: 'base-tree-2' } }), { status: 200 });
    }
    if (url.startsWith(`${GITHUB_API_BASE}/contents/index.html`) && method === 'GET') {
      const encoded = Buffer.from(sampleHtml, 'utf-8').toString('base64');
      return new Response(JSON.stringify({ content: encoded, encoding: 'base64' }), {
        status: 200,
      });
    }
    if (url === `${GITHUB_API_BASE}/git/blobs` && method === 'POST') {
      uploadedBlobs.push(body as { content: string; encoding: string });
      return new Response(JSON.stringify({ sha: `blob-${uploadedBlobs.length}` }), {
        status: 201,
      });
    }
    if (url === `${GITHUB_API_BASE}/git/trees` && method === 'POST') {
      committedTree = (body as { tree: Array<{ path: string; sha: string }> }).tree;
      return new Response(JSON.stringify({ sha: 'tree-2' }), { status: 201 });
    }
    if (url === `${GITHUB_API_BASE}/git/commits` && method === 'POST') {
      return new Response(
        JSON.stringify({ sha: 'commit-2', html_url: 'https://github.com/commit/2' }),
        { status: 201 },
      );
    }
    if (url === `${GITHUB_API_BASE}/git/refs/heads/main` && method === 'PATCH') {
      return new Response(JSON.stringify({ object: { sha: 'commit-2' } }), { status: 200 });
    }
    return new Response(JSON.stringify({ message: 'Unexpected call' }), { status: 500 });
  }) as unknown as typeof fetch;

  const result = await publishRosterToGitHub({
    roster: FIXTURE_ROSTER,
    token: 'test-token-value',
    ogBannerDataUrl: ogDataUrl,
    publishTimestamp: 1733560000123,
    fetchFn: mockFetch,
  });

  assert.equal(result.ogImageUpdated, true);
  assert.equal(committedTree.some((e) => e.path === OG_LIVE_REPO_PATH), true);
  assert.equal(committedTree.some((e) => e.path === INDEX_HTML_PATH), true);
  assert.equal(committedTree.some((e) => e.path === PUBLISHED_DATA_PATH), true);
  const indexBlob = uploadedBlobs.find((b) =>
    b.content.includes('og-preview-live.jpg?v=1733560000123'),
  );
  assert.ok(indexBlob);
});

test('buildMultiRoundConfigFromPublishedData supports legacy v1 data as round1, provides Round 2 starter pairs, and parses v2 multi-round data', () => {
  const bundledMap = {
    'teacher_1.jpg': '/ceroc-christmas-tree-game/assets/teacher_1.jpg',
    'tree_1.jpg': '/ceroc-christmas-tree-game/assets/tree_1.jpg',
  };

  // Current publishedGameData.json (v1 single-round) maps cleanly to round1, with Round 2 starter pairs & defaultRound = 'round2'
  const fromExisting = buildMultiRoundConfigFromPublishedData(
    publishedGameData as PublishedGameDataShape,
    bundledMap,
  );
  assert.equal(fromExisting.defaultRound, 'round2');
  assert.equal(fromExisting.rounds.round1.teachers.length, 12);
  assert.equal(fromExisting.rounds.round2.teachers.length, 6);

  // Array-of-pairs shape maps cleanly to round1
  const fromArray = buildMultiRoundConfigFromPublishedData(
    [
      {
        teacherName: 'Alice',
        teacherPhotoUrl: 'uploads/r1-alice.jpg',
        treeLabel: 'Tree 1',
        treePhotoUrl: 'uploads/r1-tree1.jpg',
        funFact: 'Silver sparkles',
      },
    ],
    bundledMap,
  );
  assert.equal(fromArray.rounds.round1.teachers[0]?.name, 'Alice');
  assert.equal(
    fromArray.rounds.round1.teachers[0]?.photoUrl,
    '/ceroc-christmas-tree-game/uploads/r1-alice.jpg',
  );
  assert.equal(fromArray.rounds.round2.teachers.length, 6);

  // Combined v2 schema preserves BOTH round1 and round2 and respects defaultRound
  const fromV2 = buildMultiRoundConfigFromPublishedData(
    {
      version: 2,
      defaultRound: 'round1',
      seasonTitle: 'Ceroc 2026 Two Rounds',
      badgeLogoUrl: 'ceroc-logo.png',
      rounds: {
        round1: [
          {
            teacherId: 'r1-t1',
            teacherName: 'Jon',
            teacherPhotoUrl: 'uploads/r1-jon.jpg',
            treeId: 'r1-tr1',
            treeLabel: 'Tree 1',
            treePhotoUrl: 'uploads/r1-t1.jpg',
          },
        ],
        round2: [
          {
            teacherId: 'r2-t1',
            teacherName: 'Lyndsey',
            teacherPhotoUrl: 'uploads/r2-lyndsey.jpg',
            treeId: 'r2-tr1',
            treeLabel: 'Tree 1',
            treePhotoUrl: 'uploads/r2-t1.jpg',
          },
        ],
      },
    },
    bundledMap,
  );
  assert.equal(fromV2.defaultRound, 'round1');
  assert.equal(fromV2.rounds.round1.teachers[0]?.name, 'Jon');
  assert.equal(fromV2.rounds.round2.teachers[0]?.name, 'Lyndsey');
});

test('per-edition localStorage progress, personal bests migration, and edition share text stay cleanly isolated', () => {
  const store = new Map<string, string>();
  const mockStorage: Pick<Storage, 'getItem' | 'setItem'> = {
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, val) => {
      store.set(key, val);
    },
  };

  // Seed legacy key before Round 1 stats load
  store.set(
    'ceroc_christmas_tree_bests_v2',
    JSON.stringify({
      roundsPlayed: 4,
      bestRounds: 2,
      bestScoreLabel: '2 Rounds',
      firstTryWins: 1,
    }),
  );

  const migratedR1 = loadPersonalBests('round1', mockStorage);
  assert.equal(migratedR1.roundsPlayed, 4);
  assert.equal(migratedR1.bestRounds, 2);

  const freshR2 = loadPersonalBests('round2', mockStorage);
  assert.equal(freshR2.roundsPlayed, 0);
  assert.equal(freshR2.bestScoreLabel, '—');

  savePersonalBests(
    { roundsPlayed: 1, bestRounds: 1, bestScoreLabel: '1 Round', firstTryWins: 1 },
    'round2',
    mockStorage,
  );
  assert.equal(loadPersonalBests('round2', mockStorage).firstTryWins, 1);
  assert.equal(loadPersonalBests('round1', mockStorage).roundsPlayed, 4);

  // Per-edition board progress stays independent
  let r1State = createInitialRoundState(FIXTURE_ROSTER);
  r1State = roundReducer(r1State, {
    type: 'PAIR_TEACHER_TREE',
    teacherId: 'teacher-1',
    treeId: 'tree-1',
  });
  saveRoundProgress('round1', r1State, mockStorage);

  const hydratedR1 = loadSavedRoundProgress('round1', FIXTURE_ROSTER, mockStorage);
  const hydratedR2 = loadSavedRoundProgress('round2', FIXTURE_ROSTER, mockStorage);
  assert.equal(hydratedR1.draftPlacements['tree-1'], 'teacher-1');
  assert.deepEqual(hydratedR2.draftPlacements, {});

  const shareR2 = buildShareSummary(r1State, 'https://ceroc-socials.github.io/ceroc-christmas-tree-game/', 'round2');
  assert.ok(shareR2.shareText.includes('Ceroc Christmas Tree Match — Round 2'));
  assert.ok(shareR2.shareText.includes('https://ceroc-socials.github.io/ceroc-christmas-tree-game/'));
});

test('detectGitHubRepoTarget and publishMultiRoundToGitHub target production vs staging dynamically with non-colliding r1/r2 filenames', async () => {
  const prodTarget = detectGitHubRepoTarget('ceroc-socials.github.io');
  assert.equal(prodTarget.fullName, 'Ceroc-Socials/ceroc-christmas-tree-game');
  assert.equal(
    prodTarget.publicBaseUrl,
    'https://ceroc-socials.github.io/ceroc-christmas-tree-game/',
  );

  const stagingTarget = detectGitHubRepoTarget('glowsocial-uk.github.io');
  assert.equal(stagingTarget.fullName, 'glowsocial-uk/ceroc-christmas-tree-game');
  const localTarget = detectGitHubRepoTarget('localhost');
  assert.equal(localTarget.fullName, 'glowsocial-uk/ceroc-christmas-tree-game');

  const sampleDataUrl = 'data:image/jpeg;base64,AQIDBAUGBwg=';
  const multiConfig: MultiRoundGameConfig = {
    defaultRound: 'round2',
    seasonTitle: 'Ceroc Festive 2026',
    badgeLogoUrl: 'ceroc-logo.png',
    rounds: {
      round1: {
        badgeLogoUrl: 'ceroc-logo.png',
        trees: [{ id: 'r1-tr1', label: 'Tree 1', photoUrl: 'uploads/existing-r1.jpg' }],
        teachers: [
          { id: 'r1-t1', name: 'Jon', photoUrl: sampleDataUrl, assignedTreeId: 'r1-tr1' },
        ],
      },
      round2: {
        badgeLogoUrl: 'ceroc-logo.png',
        trees: [{ id: 'r2-tr1', label: 'Tree 1', photoUrl: sampleDataUrl }],
        teachers: [
          { id: 'r2-t1', name: 'Lyndsey', photoUrl: sampleDataUrl, assignedTreeId: 'r2-tr1' },
        ],
      },
    },
  };

  const plan = prepareMultiRoundPublishPayload(multiConfig, undefined, undefined, 1733911500000);
  const parsedJson = JSON.parse(plan.publishedDataJson) as {
    version: number;
    defaultRound: string;
    rounds: { round1: unknown[]; round2: unknown[] };
  };
  assert.equal(parsedJson.version, 2);
  assert.equal(parsedJson.defaultRound, 'round2');
  assert.equal(parsedJson.rounds.round1.length, 1);
  assert.equal(parsedJson.rounds.round2.length, 1);
  assert.equal(
    plan.uploads.some((u) => /^public\/uploads\/r1-/.test(u.repoPath)),
    true,
  );
  assert.equal(
    plan.uploads.some((u) => /^public\/uploads\/r2-/.test(u.repoPath)),
    true,
  );

  let requestedApiUrl = '';
  const mockFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method || 'GET';
    if (!requestedApiUrl) requestedApiUrl = url;

    if (url.endsWith('/git/ref/heads/main') && method === 'GET') {
      return new Response(JSON.stringify({ object: { sha: 'head-1' } }), { status: 200 });
    }
    if (url.endsWith('/git/commits/head-1') && method === 'GET') {
      return new Response(JSON.stringify({ tree: { sha: 'base-1' } }), { status: 200 });
    }
    if (url.endsWith('/git/blobs') && method === 'POST') {
      return new Response(JSON.stringify({ sha: 'blob-1' }), { status: 201 });
    }
    if (url.endsWith('/git/trees') && method === 'POST') {
      return new Response(JSON.stringify({ sha: 'tree-1' }), { status: 201 });
    }
    if (url.endsWith('/git/commits') && method === 'POST') {
      return new Response(
        JSON.stringify({ sha: 'commit-1', html_url: 'https://github.com/Ceroc-Socials/ceroc-christmas-tree-game/commit/commit-1' }),
        { status: 201 },
      );
    }
    if (url.endsWith('/git/refs/heads/main') && method === 'PATCH') {
      return new Response(JSON.stringify({ object: { sha: 'commit-1' } }), { status: 200 });
    }
    return new Response(JSON.stringify({ message: 'Unexpected call' }), { status: 500 });
  }) as unknown as typeof fetch;

  const res = await publishMultiRoundToGitHub({
    config: multiConfig,
    token: 'token-123',
    repoTarget: prodTarget,
    publishTimestamp: 1733911500000,
    fetchFn: mockFetch,
  });

  assert.equal(res.repoFullName, 'Ceroc-Socials/ceroc-christmas-tree-game');
  assert.ok(requestedApiUrl.startsWith('https://api.github.com/repos/Ceroc-Socials/ceroc-christmas-tree-game'));
  assert.equal(res.round1Count, 1);
  assert.equal(res.round2Count, 1);
});

test('classifyUploadFilename classifies portrait vs tree photos and extracts clean Title Case names preserving &', () => {
  assert.deepEqual(
    {
      kind: classifyUploadFilename('Dan Akers.jpg').kind,
      name: classifyUploadFilename('Dan Akers.jpg').displayName,
    },
    { kind: 'portrait', name: 'Dan Akers' },
  );
  assert.deepEqual(
    {
      kind: classifyUploadFilename('Dan Akers Tree.jpg').kind,
      name: classifyUploadFilename('Dan Akers Tree.jpg').displayName,
    },
    { kind: 'tree', name: 'Dan Akers' },
  );
  assert.deepEqual(
    {
      kind: classifyUploadFilename('Greg & Lynn Portrait.jpg').kind,
      name: classifyUploadFilename('Greg & Lynn Portrait.jpg').displayName,
    },
    { kind: 'portrait', name: 'Greg & Lynn' },
  );
  assert.deepEqual(
    {
      kind: classifyUploadFilename('Greg_&_Lynn_Tree.jpg').kind,
      name: classifyUploadFilename('Greg_&_Lynn_Tree.jpg').displayName,
    },
    { kind: 'tree', name: 'Greg & Lynn' },
  );
  assert.deepEqual(
    {
      kind: classifyUploadFilename('sarah-smith_xmas.webp').kind,
      name: classifyUploadFilename('sarah-smith_xmas.webp').displayName,
    },
    { kind: 'tree', name: 'Sarah Smith' },
  );

  const whatsapp = classifyUploadFilename('WhatsApp Image 2026-12-10 at 14.32.11.jpg');
  assert.equal(whatsapp.isGenericFilename, true);
  assert.equal(whatsapp.displayName, '');
});

test('applySmartMixedBatchToRoster pairs named batches, updates existing rows, replaces starter placeholders, and stages unmatched photos', () => {
  const starterR2 = buildRound2StarterRoster();
  assert.equal(countStarterPlaceholderPairs(starterR2), 6);

  const makeItem = (filename: string, dataUrl: string): StagedBulkItem => {
    const c = classifyUploadFilename(filename);
    return {
      id: filename,
      kind: c.kind,
      dataUrl,
      suggestedName: c.displayName,
      originalFilename: filename,
      bytes: 1024,
      width: 900,
      height: 900,
    };
  };

  const batch1 = applySmartMixedBatchToRoster({
    roster: starterR2,
    edition: 'round2',
    incomingItems: [
      makeItem('Greg & Lynn Portrait.jpg', 'data:image/jpeg;base64,AAA='),
      makeItem('Greg & Lynn Tree.jpg', 'data:image/jpeg;base64,BBB='),
      makeItem('Dan Akers.jpg', 'data:image/jpeg;base64,CCC='),
      makeItem('WhatsApp Image 2026-12-10.jpg', 'data:image/jpeg;base64,DDD='),
    ],
    replacePlaceholders: true,
    updateExistingByName: true,
  });

  assert.equal(batch1.replacedPlaceholdersCount, 6);
  assert.equal(batch1.pairedTeachersCreated, 1);
  assert.equal(batch1.nextRoster.teachers.length, 1);
  assert.equal(batch1.nextRoster.teachers[0]?.name, 'Greg & Lynn');
  assert.equal(batch1.unmatchedPortraits.length, 2); // Dan Akers + WhatsApp portrait

  // Dropping matching tree photo later updates existing "Greg & Lynn" rather than duplicating
  const batch2 = applySmartMixedBatchToRoster({
    roster: batch1.nextRoster,
    edition: 'round2',
    incomingItems: [
      makeItem('Greg & Lynn Tree.jpg', 'data:image/jpeg;base64,NEW_TREE='),
    ],
    replacePlaceholders: false,
    updateExistingByName: true,
  });

  assert.equal(batch2.updatedExistingPhotos, 1);
  assert.equal(batch2.nextRoster.teachers.length, 1);
  assert.equal(batch2.nextRoster.trees[0]?.photoUrl, 'data:image/jpeg;base64,NEW_TREE=');

  // Removing placeholders cleanly leaves empty list
  assert.equal(removeStarterPlaceholdersFromRoster(starterR2).teachers.length, 0);
});

test('applyBulkCluesToTeachers parses multi-line descriptions case-insensitively', () => {
  const result = applyBulkCluesToTeachers(
    [
      { id: 't1', name: 'Greg & Lynn', photoUrl: 'a.jpg', assignedTreeId: 'tr1' },
      { id: 't2', name: 'Dan Akers', photoUrl: 'b.jpg', assignedTreeId: 'tr2' },
    ],
    `greg & lynn: Warm champagne baubles & mirror star topper!
     DAN AKERS: Real spruce with gold tinsel
     Unknown Person: Should be skipped cleanly`,
  );

  assert.equal(result.matchedCount, 2);
  assert.deepEqual(result.unmatchedNames, ['Unknown Person']);
  assert.equal(
    result.updatedTeachers[0]?.funFact,
    'Warm champagne baubles & mirror star topper!',
  );
  assert.equal(result.updatedTeachers[1]?.funFact, 'Real spruce with gold tinsel');
});

test('imageProcessor proportional sizing, no upscaling, and safe URL-safe asset filenames', () => {
  assert.equal(getMaxDimensionForRole('portrait'), 900);
  assert.equal(getMaxDimensionForRole('tree'), 1200);

  // Downscales landscape/portrait proportionally without upscaling smaller photos
  assert.deepEqual(calculateProportionalDimensions(3600, 2700, 900), {
    width: 900,
    height: 675,
  });
  assert.deepEqual(calculateProportionalDimensions(2400, 3200, 1200), {
    width: 900,
    height: 1200,
  });
  assert.deepEqual(calculateProportionalDimensions(640, 480, 900), {
    width: 640,
    height: 480,
  });

  const stamp = formatShortTimestamp(1733911500000);
  const paths = buildSafeUploadAssetPaths({
    edition: 'round2',
    teacherNameOrSlug: 'Greg & Lynn',
    kind: 'portrait',
    shortTimestamp: stamp,
    ext: 'jpg',
  });
  assert.match(paths.repoPath, /^public\/uploads\/r2-greg-and-lynn-portrait-[a-z0-9]+\.jpg$/);
  assert.equal(paths.publishedPath.includes(' '), false);
  assert.equal(paths.publishedPath.includes('&'), false);
});

test('publishMultiRoundToGitHub uploads blobs with bounded concurrency <=4 in 1 atomic commit and emits live progress updates', async () => {
  // Build 10 unique images across Round 2 & Round 1
  const mkData = (seed: string) =>
    `data:image/jpeg;base64,${Buffer.from(seed, 'utf-8').toString('base64')}`;

  const r2Teachers: TeacherEntry[] = [];
  const r2Trees: TreeEntry[] = [];
  for (let i = 1; i <= 5; i++) {
    r2Trees.push({ id: `r2-tr-${i}`, label: `Tree ${i}`, photoUrl: mkData(`tree-${i}`) });
    r2Teachers.push({
      id: `r2-te-${i}`,
      name: `Teacher ${i}`,
      photoUrl: mkData(`teacher-${i}`),
      assignedTreeId: `r2-tr-${i}`,
    });
  }

  const config: MultiRoundGameConfig = {
    defaultRound: 'round2',
    seasonTitle: 'Ceroc Festive 2026',
    badgeLogoUrl: 'ceroc-logo.png',
    rounds: {
      round1: {
        badgeLogoUrl: 'ceroc-logo.png',
        trees: [{ id: 'r1-tr1', label: 'Tree 1', photoUrl: 'uploads/existing-r1.jpg' }],
        teachers: [
          {
            id: 'r1-t1',
            name: 'Existing Host',
            photoUrl: 'uploads/existing-host.jpg',
            assignedTreeId: 'r1-tr1',
          },
        ],
      },
      round2: {
        badgeLogoUrl: 'ceroc-logo.png',
        trees: r2Trees,
        teachers: r2Teachers,
      },
    },
  };

  let activeBlobUploads = 0;
  let maxConcurrentBlobUploads = 0;
  let commitCount = 0;
  const progressEvents: PublishProgressUpdate[] = [];

  const mockFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method || 'GET';

    if (url.endsWith('/git/ref/heads/main') && method === 'GET') {
      return new Response(JSON.stringify({ object: { sha: 'head-1' } }), { status: 200 });
    }
    if (url.endsWith('/git/commits/head-1') && method === 'GET') {
      return new Response(JSON.stringify({ tree: { sha: 'base-1' } }), { status: 200 });
    }
    if (url.endsWith('/git/blobs') && method === 'POST') {
      activeBlobUploads += 1;
      maxConcurrentBlobUploads = Math.max(maxConcurrentBlobUploads, activeBlobUploads);
      await new Promise((resolve) => setTimeout(resolve, 12));
      activeBlobUploads -= 1;
      return new Response(JSON.stringify({ sha: `blob-${Math.random()}` }), { status: 201 });
    }
    if (url.endsWith('/git/trees') && method === 'POST') {
      return new Response(JSON.stringify({ sha: 'tree-1' }), { status: 201 });
    }
    if (url.endsWith('/git/commits') && method === 'POST') {
      commitCount += 1;
      return new Response(
        JSON.stringify({ sha: 'atomic-sha-1', html_url: 'https://github.com/glowsocial-uk/ceroc-christmas-tree-game/commit/atomic-sha-1' }),
        { status: 201 },
      );
    }
    if (url.endsWith('/git/refs/heads/main') && method === 'PATCH') {
      return new Response(JSON.stringify({ object: { sha: 'atomic-sha-1' } }), { status: 200 });
    }
    return new Response(JSON.stringify({ message: 'Unexpected' }), { status: 500 });
  }) as unknown as typeof fetch;

  const result = await publishMultiRoundToGitHub({
    config,
    token: 'test-pat',
    publishTimestamp: 1733911500000,
    onProgressUpdate: (u) => progressEvents.push(u),
    fetchFn: mockFetch,
  });

  assert.equal(commitCount, 1);
  assert.equal(result.uploadedFilesCount, 10);
  assert.ok(maxConcurrentBlobUploads >= 2 && maxConcurrentBlobUploads <= 4);
  assert.equal(progressEvents[progressEvents.length - 1]?.percent, 100);
  assert.equal(
    progressEvents[progressEvents.length - 1]?.stepMessage,
    'Published live in 1 commit!',
  );
});
