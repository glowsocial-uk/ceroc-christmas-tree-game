import {
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  Globe,
  Loader2,
  Lock,
  Plus,
  RotateCcw,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import {
  assignTreeWithSwap,
  parseRosterImport,
  serializeRosterExport,
  validateRoster,
} from '../game/matchLogic';
import {
  BUNDLED_IMAGES_BY_FILENAME,
  createDefaultMultiRoundConfig,
} from '../game/sampleRoster';
import {
  GameEditionId,
  MultiRoundGameConfig,
  RosterConfig,
  TeacherEntry,
  TreeEntry,
} from '../game/types';
import {
  DEFAULT_BADGE_LOGO_URL,
  normalizeAssetPath,
  sanitizePlainText,
  validateCustomImageUrl,
} from '../utils/assetPaths';
import { formatEditionDisplayLabel } from '../utils/shareScore';
import {
  applyBulkCluesToTeachers,
  applySmartMixedBatchToRoster,
  countStarterPlaceholderPairs,
  createPairEntry,
  removeStarterPlaceholdersFromRoster,
  type StagedBulkItem,
} from '../utils/bulkRosterImport';
import {
  detectGitHubRepoTarget,
  publishMultiRoundToGitHub,
  type PublishProgressUpdate,
  type PublishResult,
} from '../utils/githubPublish';
import {
  DEFAULT_JPEG_QUALITY,
  estimateDataUrlBytes,
  processImageFile,
} from '../utils/imageProcessor';
import { generateOgBannerDataUrl } from '../utils/ogBannerGenerator';
import { BulkCluesModal } from './BulkCluesModal';
import { BulkPhotoUploader } from './BulkPhotoUploader';
import { ResilientImage } from './ResilientImage';

interface ManageTeachersModalProps {
  isOpen: boolean;
  gameConfig: MultiRoundGameConfig;
  initialEdition?: GameEditionId;
  onClose: () => void;
  onSave: (nextConfig: MultiRoundGameConfig) => void;
  onLockHost: () => void;
}

type ModalTab = 'teachers' | 'trees';

const ACCEPTED_PHOTO_TYPES =
  '.jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp';

function formatImageSizeLabel(url: string): string | null {
  if (!url.startsWith('data:image/')) return null;
  const bytes = estimateDataUrlBytes(url);
  if (bytes <= 0) return 'Uploaded photo ready';
  const kb = Math.max(1, Math.round(bytes / 1024));
  return `Compressed photo ready (${kb} KB)`;
}

function cloneRoster(r: RosterConfig): RosterConfig {
  return {
    teachers: r.teachers.map((t) => ({ ...t })),
    trees: r.trees.map((tr) => ({ ...tr })),
    badgeLogoUrl: r.badgeLogoUrl || DEFAULT_BADGE_LOGO_URL,
    seasonTitle: r.seasonTitle || 'Ceroc Christmas Party Game',
  };
}

export function ManageTeachersModal({
  isOpen,
  gameConfig,
  initialEdition = 'round2',
  onClose,
  onSave,
  onLockHost,
}: ManageTeachersModalProps) {
  const [editingEdition, setEditingEdition] = useState<GameEditionId>(initialEdition);
  const [defaultRound, setDefaultRound] = useState<GameEditionId>('round2');
  const [activeTab, setActiveTab] = useState<ModalTab>('teachers');

  const [roundDrafts, setRoundDrafts] = useState<Record<GameEditionId, RosterConfig>>(() => ({
    round1: cloneRoster(gameConfig.rounds.round1),
    round2: cloneRoster(gameConfig.rounds.round2),
  }));
  const [badgeLogoUrl, setBadgeLogoUrl] = useState(DEFAULT_BADGE_LOGO_URL);
  const [seasonTitle, setSeasonTitle] = useState('Ceroc Christmas Party Game');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  // Bulk upload staging & smart placeholder state scoped per edition
  const [stagedByEdition, setStagedByEdition] = useState<
    Record<GameEditionId, { portraits: StagedBulkItem[]; trees: StagedBulkItem[] }>
  >({
    round1: { portraits: [], trees: [] },
    round2: { portraits: [], trees: [] },
  });
  const [quickPairedIdsByEdition, setQuickPairedIdsByEdition] = useState<
    Record<GameEditionId, string[]>
  >({
    round1: [],
    round2: [],
  });
  const [replacePlaceholdersByEdition, setReplacePlaceholdersByEdition] = useState<
    Record<GameEditionId, boolean>
  >(() => ({
    round1: countStarterPlaceholderPairs(gameConfig.rounds.round1) > 0,
    round2: countStarterPlaceholderPairs(gameConfig.rounds.round2) > 0,
  }));
  const [updateExistingByName, setUpdateExistingByName] = useState(true);
  const [isBulkCluesOpen, setIsBulkCluesOpen] = useState(false);
  const [includeOgPreview, setIncludeOgPreview] = useState(true);

  // Ephemeral GitHub Fine-Grained PAT held strictly in component memory (never stored or logged)
  const [githubToken, setGithubToken] = useState('');
  const [showToken, setShowToken] = useState(false);
  const [isPublishing, setIsPublishing] = useState(false);
  const [publishProgressState, setPublishProgressState] =
    useState<PublishProgressUpdate | null>(null);
  const [publishResult, setPublishResult] = useState<PublishResult | null>(null);

  const repoTarget = useMemo(() => detectGitHubRepoTarget(), []);
  const wasOpenRef = useRef(false);

  useEffect(() => {
    if (isOpen && !wasOpenRef.current) {
      const r1 = cloneRoster(gameConfig.rounds.round1);
      const r2 = cloneRoster(gameConfig.rounds.round2);
      setRoundDrafts({ round1: r1, round2: r2 });
      setDefaultRound(gameConfig.defaultRound === 'round1' ? 'round1' : 'round2');
      setEditingEdition(initialEdition);
      setBadgeLogoUrl(gameConfig.badgeLogoUrl || DEFAULT_BADGE_LOGO_URL);
      setSeasonTitle(gameConfig.seasonTitle || 'Ceroc Christmas Party Game');
      setStagedByEdition({
        round1: { portraits: [], trees: [] },
        round2: { portraits: [], trees: [] },
      });
      setQuickPairedIdsByEdition({ round1: [], round2: [] });
      setReplacePlaceholdersByEdition({
        round1: countStarterPlaceholderPairs(r1) > 0,
        round2: countStarterPlaceholderPairs(r2) > 0,
      });
      setUpdateExistingByName(true);
      setIsBulkCluesOpen(false);
      setErrorMsg(null);
      setStatusMsg(null);
      setActiveTab('teachers');
      setPublishProgressState(null);
      setPublishResult(null);
    } else if (!isOpen && wasOpenRef.current) {
      // Wipe token & temporary staged images from memory whenever modal closes
      setGithubToken('');
      setShowToken(false);
      setIsPublishing(false);
      setIsBulkCluesOpen(false);
      setPublishProgressState(null);
      setPublishResult(null);
    }
    wasOpenRef.current = isOpen;
  }, [isOpen, gameConfig, initialEdition]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isPublishing) onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, isPublishing, onClose]);

  if (!isOpen) return null;

  const activeDraft = roundDrafts[editingEdition];
  const teachers = activeDraft.teachers;
  const trees = activeDraft.trees;
  const editionLabel = formatEditionDisplayLabel(editingEdition);

  const updateActiveRoundDraft = (updater: (prev: RosterConfig) => RosterConfig) => {
    setRoundDrafts((prev) => ({
      ...prev,
      [editingEdition]: updater(prev[editingEdition]),
    }));
    setErrorMsg(null);
    setPublishResult(null);
  };

  const handleTeacherField = (
    teacherId: string,
    field: 'name' | 'photoUrl' | 'funFact',
    value: string,
  ) => {
    updateActiveRoundDraft((prev) => ({
      ...prev,
      teachers: prev.teachers.map((t) =>
        t.id === teacherId ? { ...t, [field]: value } : t,
      ),
    }));
  };

  const handleAssignTree = (teacherId: string, newTreeId: string) => {
    updateActiveRoundDraft((prev) => ({
      ...prev,
      teachers: assignTreeWithSwap(prev.teachers, teacherId, newTreeId),
    }));
  };

  const handleMoveTeacherPair = (index: number, direction: -1 | 1) => {
    const targetIdx = index + direction;
    if (targetIdx < 0 || targetIdx >= teachers.length) return;
    updateActiveRoundDraft((prev) => {
      const nextTeachers = [...prev.teachers];
      [nextTeachers[index], nextTeachers[targetIdx]] = [
        nextTeachers[targetIdx],
        nextTeachers[index],
      ];
      return { ...prev, teachers: nextTeachers };
    });
  };

  const handleTeacherPhotoUpload = async (
    teacherId: string,
    e: ChangeEvent<HTMLInputElement>,
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const processed = await processImageFile(file, {
        role: 'portrait',
        quality: DEFAULT_JPEG_QUALITY,
      });
      handleTeacherField(teacherId, 'photoUrl', processed.dataUrl);
      const kb = Math.max(1, Math.round(processed.bytes / 1024));
      setStatusMsg(
        `${editionLabel}: teacher portrait resized (${processed.width}×${processed.height}, EXIF stripped, ${kb} KB).`,
      );
    } catch {
      setErrorMsg('Could not process that teacher photo. Try a .jpg, .png, or .webp image.');
    }
  };

  const handleTreeField = (
    treeId: string,
    field: 'label' | 'photoUrl',
    value: string,
  ) => {
    updateActiveRoundDraft((prev) => ({
      ...prev,
      trees: prev.trees.map((tr) =>
        tr.id === treeId ? { ...tr, [field]: value } : tr,
      ),
    }));
  };

  const handleTreePhotoUpload = async (
    treeId: string,
    e: ChangeEvent<HTMLInputElement>,
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const processed = await processImageFile(file, {
        role: 'tree',
        quality: DEFAULT_JPEG_QUALITY,
      });
      handleTreeField(treeId, 'photoUrl', processed.dataUrl);
      const kb = Math.max(1, Math.round(processed.bytes / 1024));
      setStatusMsg(
        `${editionLabel}: Christmas tree photo resized (${processed.width}×${processed.height}, EXIF stripped, ${kb} KB).`,
      );
    } catch {
      setErrorMsg('Could not process that tree photo. Try a .jpg, .png, or .webp image.');
    }
  };

  const handleBadgeUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const processed = await processImageFile(file, {
        role: 'logo',
        preserveTransparency: true,
      });
      setBadgeLogoUrl(processed.dataUrl);
      setPublishResult(null);
    } catch {
      setErrorMsg('Could not load that logo image.');
    }
  };

  const placeholderCount = countStarterPlaceholderPairs(activeDraft);
  const replacePlaceholders =
    placeholderCount > 0 && replacePlaceholdersByEdition[editingEdition];
  const currentStaged = stagedByEdition[editingEdition];
  const quickPairedIdsSet = new Set(quickPairedIdsByEdition[editingEdition]);
  const quickPairedTeachers = teachers
    .filter((t) => quickPairedIdsSet.has(t.id))
    .map((teacher) => ({
      teacher,
      tree: trees.find((tr) => tr.id === teacher.assignedTreeId),
    }));

  const handleRemoveAllPlaceholders = () => {
    if (placeholderCount === 0) return;
    updateActiveRoundDraft((prev) => removeStarterPlaceholdersFromRoster(prev));
    setStatusMsg(
      `${editionLabel}: removed ${placeholderCount} starter placeholder ${
        placeholderCount === 1 ? 'pair' : 'pairs'
      }. Drop or add your real teacher & tree photos above.`,
    );
  };

  const handleApplyMixedBatch = (items: StagedBulkItem[]) => {
    const targetEdition = editingEdition;
    const currentRoster = roundDrafts[targetEdition];
    const shouldReplace =
      countStarterPlaceholderPairs(currentRoster) > 0 &&
      replacePlaceholdersByEdition[targetEdition];

    const result = applySmartMixedBatchToRoster({
      roster: currentRoster,
      edition: targetEdition,
      incomingItems: items,
      replacePlaceholders: shouldReplace,
      updateExistingByName,
    });

    setRoundDrafts((prev) => ({
      ...prev,
      [targetEdition]: result.nextRoster,
    }));

    if (
      result.unmatchedPortraits.length > 0 ||
      result.unmatchedTrees.length > 0
    ) {
      setStagedByEdition((prev) => ({
        ...prev,
        [targetEdition]: {
          portraits: [...prev[targetEdition].portraits, ...result.unmatchedPortraits],
          trees: [...prev[targetEdition].trees, ...result.unmatchedTrees],
        },
      }));
    }

    setErrorMsg(null);
    setPublishResult(null);

    const parts: string[] = [];
    if (result.pairedTeachersCreated > 0) {
      parts.push(
        `paired ${result.pairedTeachersCreated} new ${
          result.pairedTeachersCreated === 1 ? 'couple/teacher' : 'teachers'
        }`,
      );
    }
    if (result.updatedExistingPhotos > 0) {
      parts.push(
        `updated ${result.updatedExistingPhotos} existing ${
          result.updatedExistingPhotos === 1 ? 'photo' : 'photos'
        }`,
      );
    }
    if (result.replacedPlaceholdersCount > 0) {
      parts.push(`replaced ${result.replacedPlaceholdersCount} starter placeholders`);
    }
    const unmatchedCount =
      result.unmatchedPortraits.length + result.unmatchedTrees.length;
    if (unmatchedCount > 0) {
      parts.push(`${unmatchedCount} sent to Unpaired Staging Tray`);
    }
    setStatusMsg(
      parts.length > 0
        ? `${editionLabel} bulk import: ${parts.join(', ')}.`
        : `${editionLabel}: batch processed.`,
    );
  };

  const handleAddStagedItems = (items: StagedBulkItem[]) => {
    const targetEdition = editingEdition;
    const portraits = items.filter((item) => item.kind === 'portrait');
    const treePhotos = items.filter((item) => item.kind === 'tree');
    setStagedByEdition((prev) => ({
      ...prev,
      [targetEdition]: {
        portraits: [...prev[targetEdition].portraits, ...portraits],
        trees: [...prev[targetEdition].trees, ...treePhotos],
      },
    }));
    setErrorMsg(null);
    setPublishResult(null);
  };

  const handleRemoveStagedItem = (kind: 'portrait' | 'tree', id: string) => {
    const targetEdition = editingEdition;
    setStagedByEdition((prev) => ({
      ...prev,
      [targetEdition]: {
        portraits:
          kind === 'portrait'
            ? prev[targetEdition].portraits.filter((p) => p.id !== id)
            : prev[targetEdition].portraits,
        trees:
          kind === 'tree'
            ? prev[targetEdition].trees.filter((tr) => tr.id !== id)
            : prev[targetEdition].trees,
      },
    }));
  };

  const handleClearStagingTray = () => {
    const targetEdition = editingEdition;
    setStagedByEdition((prev) => ({
      ...prev,
      [targetEdition]: { portraits: [], trees: [] },
    }));
  };

  const handleSnapTrayPair = (portraitId: string, treeId: string): string | null => {
    const targetEdition = editingEdition;
    const tray = stagedByEdition[targetEdition];
    const portraitItem = tray.portraits.find((p) => p.id === portraitId);
    const treeItem = tray.trees.find((tr) => tr.id === treeId);
    if (!portraitItem || !treeItem) return null;

    const currentRoster = roundDrafts[targetEdition];
    const hasPlaceholders = countStarterPlaceholderPairs(currentRoster) > 0;
    const shouldReplace =
      hasPlaceholders && replacePlaceholdersByEdition[targetEdition];

    const baseRoster = shouldReplace
      ? removeStarterPlaceholdersFromRoster(currentRoster)
      : currentRoster;

    const created = createPairEntry({
      edition: targetEdition,
      teacherName: portraitItem.suggestedName || '',
      teacherPhotoUrl: portraitItem.dataUrl,
      treePhotoUrl: treeItem.dataUrl,
      treeNumber: baseRoster.trees.length + 1,
    });

    setRoundDrafts((prev) => ({
      ...prev,
      [targetEdition]: {
        ...baseRoster,
        teachers: [...baseRoster.teachers, created.teacher],
        trees: [...baseRoster.trees, created.tree],
      },
    }));

    setStagedByEdition((prev) => ({
      ...prev,
      [targetEdition]: {
        portraits: prev[targetEdition].portraits.filter((p) => p.id !== portraitId),
        trees: prev[targetEdition].trees.filter((tr) => tr.id !== treeId),
      },
    }));

    setQuickPairedIdsByEdition((prev) => ({
      ...prev,
      [targetEdition]: [...prev[targetEdition], created.teacher.id],
    }));

    setErrorMsg(null);
    setPublishResult(null);
    setStatusMsg(
      `${editionLabel}: snapped portrait + tree into a new pair row${
        created.teacher.name ? ` (${created.teacher.name})` : ' — type the teacher name below'
      }.`,
    );

    return created.teacher.id;
  };

  const handleApplyBulkClues = (
    updatedTeachers: TeacherEntry[],
    matchedCount: number,
    unmatchedNames: string[],
  ) => {
    updateActiveRoundDraft((prev) => ({
      ...prev,
      teachers: updatedTeachers,
    }));
    setStatusMsg(
      `${editionLabel}: applied tree descriptions to ${matchedCount} ${
        matchedCount === 1 ? 'teacher' : 'teachers'
      }${
        unmatchedNames.length > 0
          ? ` (${unmatchedNames.length} unmatched: ${unmatchedNames.join(', ')})`
          : ''
      }.`,
    );
  };

  const handleAddTeacherPair = () => {
    const prefix = editingEdition === 'round1' ? 'r1' : 'r2';
    const suffix = `${Date.now().toString().slice(-4)}-${Math.random().toString(36).slice(2, 5)}`;
    const nextNumber = trees.length + 1;
    const newTreeId = `${prefix}-tree-${suffix}-${nextNumber}`;
    const newTeacherId = `${prefix}-teacher-${suffix}-${nextNumber}`;

    updateActiveRoundDraft((prev) => ({
      ...prev,
      trees: [
        ...prev.trees,
        {
          id: newTreeId,
          label: `Tree ${nextNumber}`,
          photoUrl: '',
        },
      ],
      teachers: [
        ...prev.teachers,
        {
          id: newTeacherId,
          name: `Teacher ${prev.teachers.length + 1}`,
          photoUrl: '',
          assignedTreeId: newTreeId,
          funFact: '',
        },
      ],
    }));
  };

  const handleRemoveTeacher = (teacherId: string) => {
    if (teachers.length <= 1) {
      setErrorMsg(`${editionLabel}: keep at least 1 teacher and Christmas tree pair to play.`);
      return;
    }
    updateActiveRoundDraft((prev) => {
      const target = prev.teachers.find((t) => t.id === teacherId);
      const nextTeachers = prev.teachers.filter((t) => t.id !== teacherId);
      let nextTrees = prev.trees;
      if (target && prev.trees.length > nextTeachers.length) {
        const stillUsed = nextTeachers.some(
          (t) => t.assignedTreeId === target.assignedTreeId,
        );
        if (!stillUsed) {
          nextTrees = prev.trees.filter((tr) => tr.id !== target.assignedTreeId);
        }
      }
      return {
        ...prev,
        teachers: nextTeachers,
        trees: nextTrees,
      };
    });
  };

  const handleAddTree = () => {
    const prefix = editingEdition === 'round1' ? 'r1' : 'r2';
    const nextNumber = trees.length + 1;
    updateActiveRoundDraft((prev) => ({
      ...prev,
      trees: [
        ...prev.trees,
        {
          id: `${prefix}-tree-${Date.now().toString().slice(-5)}-${nextNumber}`,
          label: `Tree ${nextNumber}`,
          photoUrl: '',
        },
      ],
    }));
  };

  const handleRemoveTree = (treeId: string) => {
    const assignedTo = teachers.find((t) => t.assignedTreeId === treeId);
    if (assignedTo) {
      setErrorMsg(
        `${assignedTo.name} is currently assigned to this tree. Reassign them first before deleting it.`,
      );
      return;
    }
    if (trees.length <= teachers.length) {
      setErrorMsg('You need at least one Christmas tree per teacher.');
      return;
    }
    updateActiveRoundDraft((prev) => ({
      ...prev,
      trees: prev.trees.filter((tr) => tr.id !== treeId),
    }));
  };

  const handleResetEditionToPublished = () => {
    const defaults = createDefaultMultiRoundConfig();
    const publishedRound = cloneRoster(defaults.rounds[editingEdition]);
    setRoundDrafts((prev) => ({
      ...prev,
      [editingEdition]: publishedRound,
    }));
    setErrorMsg(null);
    setPublishResult(null);
    setStatusMsg(
      `Restored ${editionLabel} to published defaults (${publishedRound.teachers.length} pairs).`,
    );
  };

  const validateSingleDraft = (
    draft: RosterConfig,
    label: string,
    cleanBadgeUrl: string,
    cleanSeasonTitle: string,
  ): { roster?: RosterConfig; error?: string } => {
    const cleanedTeachers: TeacherEntry[] = [];
    for (const t of draft.teachers) {
      const urlCheck = validateCustomImageUrl(t.photoUrl);
      if (!urlCheck.valid) {
        return {
          error: `${label} (${sanitizePlainText(t.name) || 'Teacher'}): ${urlCheck.error}`,
        };
      }
      cleanedTeachers.push({
        ...t,
        name: sanitizePlainText(t.name),
        funFact: sanitizePlainText(t.funFact || '') || undefined,
        photoUrl: normalizeAssetPath(urlCheck.sanitized, BUNDLED_IMAGES_BY_FILENAME),
      });
    }

    const cleanedTrees: TreeEntry[] = [];
    for (const tr of draft.trees) {
      const urlCheck = validateCustomImageUrl(tr.photoUrl);
      if (!urlCheck.valid) {
        return {
          error: `${label} (${sanitizePlainText(tr.label) || 'Tree'}): ${urlCheck.error}`,
        };
      }
      cleanedTrees.push({
        ...tr,
        label: sanitizePlainText(tr.label) || 'Christmas tree',
        photoUrl: normalizeAssetPath(urlCheck.sanitized, BUNDLED_IMAGES_BY_FILENAME),
      });
    }

    const check = validateRoster(cleanedTeachers, cleanedTrees);
    if (!check.valid) {
      return { error: `${label}: ${check.errors[0]}` };
    }

    return {
      roster: {
        teachers: cleanedTeachers,
        trees: cleanedTrees,
        badgeLogoUrl: cleanBadgeUrl,
        seasonTitle: cleanSeasonTitle,
      },
    };
  };

  const buildValidatedConfig = (): { config?: MultiRoundGameConfig; error?: string } => {
    const badgeCheck = validateCustomImageUrl(badgeLogoUrl);
    if (!badgeCheck.valid) {
      return { error: `Header logo: ${badgeCheck.error}` };
    }

    const cleanBadgeUrl =
      normalizeAssetPath(badgeCheck.sanitized, BUNDLED_IMAGES_BY_FILENAME) ||
      DEFAULT_BADGE_LOGO_URL;
    const cleanSeasonTitle =
      sanitizePlainText(seasonTitle) || 'Ceroc Christmas Party Game';

    const r2Result = validateSingleDraft(
      roundDrafts.round2,
      'Round 2',
      cleanBadgeUrl,
      cleanSeasonTitle,
    );
    if (!r2Result.roster) {
      return { error: r2Result.error || 'Could not validate Round 2.' };
    }

    const r1Result = validateSingleDraft(
      roundDrafts.round1,
      'Round 1',
      cleanBadgeUrl,
      cleanSeasonTitle,
    );
    if (!r1Result.roster) {
      return { error: r1Result.error || 'Could not validate Round 1.' };
    }

    return {
      config: {
        defaultRound,
        badgeLogoUrl: cleanBadgeUrl,
        seasonTitle: cleanSeasonTitle,
        rounds: {
          round1: r1Result.roster,
          round2: r2Result.roster,
        },
      },
    };
  };

  const handleExportRosterJson = () => {
    const badgeCheck = validateCustomImageUrl(badgeLogoUrl);
    if (!badgeCheck.valid) {
      setErrorMsg(`Header logo: ${badgeCheck.error}`);
      return;
    }
    const cleanBadge =
      normalizeAssetPath(badgeCheck.sanitized, BUNDLED_IMAGES_BY_FILENAME) ||
      DEFAULT_BADGE_LOGO_URL;
    const cleanTitle = sanitizePlainText(seasonTitle) || 'Ceroc Christmas Party Game';

    const single = validateSingleDraft(activeDraft, editionLabel, cleanBadge, cleanTitle);
    if (!single.roster) {
      setErrorMsg(single.error || 'Could not validate lineup.');
      return;
    }

    const payload = serializeRosterExport(single.roster);
    const blob = new Blob([payload], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ceroc-christmas-trees-${editingEdition}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    setErrorMsg(null);
    setStatusMsg(`Exported ${editionLabel} roster JSON backup.`);
  };

  const handleImportRosterJson = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const result = parseRosterImport(text, BUNDLED_IMAGES_BY_FILENAME);
      if (!result.roster) {
        setErrorMsg(result.error || 'Could not import that roster file.');
        return;
      }
      const imported = result.roster;
      setRoundDrafts((prev) => ({
        ...prev,
        [editingEdition]: imported,
      }));
      if (imported.badgeLogoUrl) setBadgeLogoUrl(imported.badgeLogoUrl);
      if (imported.seasonTitle) setSeasonTitle(imported.seasonTitle);
      setErrorMsg(null);
      setPublishResult(null);
      setStatusMsg(
        `Imported ${imported.teachers.length} pairs into ${editionLabel}. Click Save & play or Publish Live to Site.`,
      );
    } catch {
      setErrorMsg('Could not read the selected roster JSON file.');
    }
  };

  const handleSave = () => {
    const result = buildValidatedConfig();
    if (!result.config) {
      setErrorMsg(result.error || 'Could not validate rounds.');
      return;
    }

    onSave(result.config);
    onClose();
  };

  const handlePublishLive = async () => {
    const validated = buildValidatedConfig();
    if (!validated.config) {
      setErrorMsg(validated.error || 'Could not validate rounds.');
      return;
    }

    setErrorMsg(null);
    setStatusMsg(null);
    setPublishResult(null);
    setIsPublishing(true);
    setPublishProgressState({
      phase: 'validating',
      stepMessage: 'Preparing Round 2 & Round 1 lineups…',
      completed: 0,
      total: 1,
      percent: 5,
    });

    try {
      let ogBannerDataUrl: string | undefined;
      if (includeOgPreview) {
        const featuredRoster = validated.config.rounds[validated.config.defaultRound];
        setPublishProgressState({
          phase: 'validating',
          stepMessage: `Rendering 1200x630 social preview card from ${formatEditionDisplayLabel(
            validated.config.defaultRound,
          )}…`,
          completed: 0,
          total: 1,
          percent: 8,
        });
        ogBannerDataUrl = await generateOgBannerDataUrl(
          featuredRoster,
          BUNDLED_IMAGES_BY_FILENAME,
        );
      }

      const result = await publishMultiRoundToGitHub({
        config: validated.config,
        token: githubToken,
        bundledImagesByFilename: BUNDLED_IMAGES_BY_FILENAME,
        ogBannerDataUrl,
        repoTarget,
        onProgressUpdate: (update) => setPublishProgressState(update),
      });
      setPublishResult(result);
      setPublishProgressState(null);
      // Apply the updated config locally right away so host can preview immediately
      onSave(validated.config);
    } catch (err) {
      setPublishProgressState(null);
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Could not publish changes to GitHub. Check your token and try again.',
      );
    } finally {
      setIsPublishing(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="manage-teachers-title"
      data-testid="manage-teachers-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-3 sm:p-6"
    >
      <div className="w-full max-w-4xl max-h-[92vh] supports-[height:100dvh]:max-h-[92dvh] flex flex-col rounded-2xl bg-[#141216] border border-[rgba(255,215,160,0.2)] overflow-hidden shadow-[0_24px_80px_rgba(0,0,0,0.75)]">
        {/* Modal Header */}
        <div className="shrink-0 flex items-center justify-between gap-4 px-5 py-4 border-b border-white/10">
          <div>
            <h2
              id="manage-teachers-title"
              className="font-display text-3xl uppercase leading-none text-white"
            >
              Manage Game Editions &amp; Photos
            </h2>
            <p className="text-xs sm:text-sm text-neutral-300 mt-1">
              Edit Round 2 &amp; Round 1 independently, choose the default landing tab, and publish straight to GitHub Pages.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isPublishing}
            aria-label="Close manage teachers"
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg text-neutral-300 hover:text-white hover:bg-white/10 transition-colors cursor-pointer disabled:opacity-40"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        {/* Edition Switcher & Default Landing Selector */}
        <div className="shrink-0 px-5 py-3 border-b border-white/10 bg-[#181318] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-xs font-bold uppercase tracking-wider text-[#FFD180]">
              Editing:
            </span>
            <div className="flex items-center gap-1 p-1 bg-black/60 rounded-lg border border-white/10">
              <button
                type="button"
                data-testid="admin-edit-round2-tab"
                onClick={() => {
                  setEditingEdition('round2');
                  setErrorMsg(null);
                  setStatusMsg(null);
                }}
                className={`px-3.5 py-1.5 text-xs font-bold rounded-md transition-colors cursor-pointer whitespace-nowrap inline-flex items-center gap-1.5 ${
                  editingEdition === 'round2'
                    ? 'bg-[#D6336C] text-white'
                    : 'text-neutral-300 hover:text-white'
                }`}
              >
                Round 2 ({roundDrafts.round2.teachers.length})
              </button>
              <button
                type="button"
                data-testid="admin-edit-round1-tab"
                onClick={() => {
                  setEditingEdition('round1');
                  setErrorMsg(null);
                  setStatusMsg(null);
                }}
                className={`px-3.5 py-1.5 text-xs font-bold rounded-md transition-colors cursor-pointer whitespace-nowrap inline-flex items-center gap-1.5 ${
                  editingEdition === 'round1'
                    ? 'bg-[#D6336C] text-white'
                    : 'text-neutral-300 hover:text-white'
                }`}
              >
                Round 1 ({roundDrafts.round1.teachers.length})
              </button>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-xs font-semibold text-neutral-300">
              Default Landing Tab:
            </span>
            <div className="flex items-center gap-1 p-1 bg-black/60 rounded-lg border border-white/10">
              <button
                type="button"
                data-testid="default-landing-round2-btn"
                onClick={() => {
                  setDefaultRound('round2');
                  setPublishResult(null);
                }}
                className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  defaultRound === 'round2'
                    ? 'bg-[#F87B03] text-black font-bold'
                    : 'text-neutral-300 hover:text-white'
                }`}
              >
                Round 2 (Default)
              </button>
              <button
                type="button"
                data-testid="default-landing-round1-btn"
                onClick={() => {
                  setDefaultRound('round1');
                  setPublishResult(null);
                }}
                className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  defaultRound === 'round1'
                    ? 'bg-[#F87B03] text-black font-bold'
                    : 'text-neutral-300 hover:text-white'
                }`}
              >
                Round 1
              </button>
            </div>
          </div>
        </div>

        {/* Sub-navigation tabs */}
        <div className="shrink-0 flex items-center justify-between gap-3 px-5 py-2.5 border-b border-white/10 bg-[#100F13] flex-wrap">
          <div className="flex items-center gap-1 p-1 bg-black/60 rounded-lg">
            <button
              type="button"
              onClick={() => setActiveTab('teachers')}
              className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                activeTab === 'teachers'
                  ? 'bg-[#F87B03] text-black'
                  : 'text-neutral-300 hover:text-white'
              }`}
            >
              {editionLabel} Pairs ({teachers.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('trees')}
              className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                activeTab === 'trees'
                  ? 'bg-[#F87B03] text-black'
                  : 'text-neutral-300 hover:text-white'
              }`}
            >
              Trees, Backup &amp; Badge ({trees.length})
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleResetEditionToPublished}
              disabled={isPublishing}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-neutral-300 hover:text-[#FFA956] px-3 py-2 min-h-[38px] rounded-lg hover:bg-white/5 transition-colors cursor-pointer whitespace-nowrap disabled:opacity-40"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              Reset {editionLabel}
            </button>
            <button
              type="button"
              onClick={onLockHost}
              disabled={isPublishing}
              data-testid="lock-host-btn"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-neutral-300 hover:text-white px-3 py-2 min-h-[38px] rounded-lg hover:bg-white/5 transition-colors cursor-pointer whitespace-nowrap disabled:opacity-40"
            >
              <Lock className="w-3.5 h-3.5" aria-hidden="true" />
              Lock host view
            </button>
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 min-h-0 overflow-y-auto px-5 py-5 space-y-5">
          {errorMsg && (
            <div
              role="alert"
              className="rounded-lg bg-[#D6336C]/20 border border-[#D6336C] px-4 py-3 text-sm font-medium text-white"
            >
              {errorMsg}
            </div>
          )}
          {statusMsg && !errorMsg && (
            <div
              role="status"
              className="rounded-lg bg-[#1F1A15] border border-[#F87B03]/60 px-4 py-3 text-sm font-medium text-[#FFA956]"
            >
              {statusMsg}
            </div>
          )}

          {activeTab === 'teachers' ? (
            <>
              <BulkPhotoUploader
                edition={editingEdition}
                placeholderCount={placeholderCount}
                replacePlaceholders={replacePlaceholders}
                onChangeReplacePlaceholders={(checked) =>
                  setReplacePlaceholdersByEdition((prev) => ({
                    ...prev,
                    [editingEdition]: checked,
                  }))
                }
                updateExistingByName={updateExistingByName}
                onChangeUpdateExistingByName={setUpdateExistingByName}
                onRemoveAllPlaceholders={handleRemoveAllPlaceholders}
                onOpenBulkClues={() => setIsBulkCluesOpen(true)}
                stagedPortraits={currentStaged.portraits}
                stagedTrees={currentStaged.trees}
                onApplyMixedBatch={handleApplyMixedBatch}
                onAddStagedItems={handleAddStagedItems}
                onRemoveStagedItem={handleRemoveStagedItem}
                onClearStagingTray={handleClearStagingTray}
                onSnapTrayPair={handleSnapTrayPair}
                quickPairedTeachers={quickPairedTeachers}
                onUpdateTeacherField={handleTeacherField}
                disabled={isPublishing}
                onStatusMessage={(msg) => {
                  setErrorMsg(null);
                  setStatusMsg(msg);
                }}
                onErrorMessage={(msg) => setErrorMsg(msg)}
              />

              <div className="flex items-center justify-between gap-4 flex-wrap">
                <p className="text-xs sm:text-sm text-neutral-300">
                  Editing <strong className="text-white">{editionLabel}</strong> ({teachers.length}{' '}
                  {teachers.length === 1 ? 'pair' : 'pairs'}). Portraits auto-resize to max 900px, trees to 1200px, and all EXIF/GPS metadata is stripped cleanly.
                </p>
                <button
                  type="button"
                  onClick={handleAddTeacherPair}
                  disabled={isPublishing}
                  data-testid="add-pair-btn"
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 min-h-[44px] rounded-lg bg-[#D6336C] hover:bg-[#b82759] text-white text-xs font-semibold transition-colors cursor-pointer shrink-0 whitespace-nowrap disabled:opacity-40"
                >
                  <Plus className="w-4 h-4" aria-hidden="true" />
                  Add {editionLabel} pair
                </button>
              </div>

              {teachers.length === 0 ? (
                <div
                  data-testid="empty-pairs-notice"
                  className="rounded-xl bg-[#1A181D] border border-dashed border-white/15 p-6 text-center space-y-2"
                >
                  <p className="text-sm font-semibold text-white">
                    No pairs in {editionLabel} yet
                  </p>
                  <p className="text-xs text-neutral-300">
                    Drop your real photos in the Bulk Upload workspace above or click &ldquo;Add {editionLabel} pair&rdquo; to build this lineup.
                  </p>
                </div>
              ) : (
              <div className="space-y-4">
                {teachers.map((teacher, index) => {
                  const assignedTree = trees.find((tr) => tr.id === teacher.assignedTreeId);
                  const teacherSizeLabel = formatImageSizeLabel(teacher.photoUrl);
                  const treeSizeLabel = assignedTree
                    ? formatImageSizeLabel(assignedTree.photoUrl)
                    : null;

                  return (
                    <div
                      key={teacher.id}
                      data-testid={`manage-pair-${index}`}
                      className="rounded-xl bg-[#1A181D] border border-[rgba(255,215,160,0.12)] p-4 grid grid-cols-1 md:grid-cols-[96px_1fr_96px] gap-4 items-start"
                    >
                      {/* Teacher & Tree Previews */}
                      <div className="flex items-center justify-center gap-3 md:contents">
                        <div className="w-24 h-28 rounded-lg overflow-hidden bg-black border border-white/10 shrink-0">
                          <ResilientImage
                            src={teacher.photoUrl}
                            alt={teacher.name || `Teacher ${index + 1}`}
                            fallbackLabel={teacher.name || `Teacher ${index + 1}`}
                            className="w-full h-full object-cover object-top"
                          />
                        </div>
                        {assignedTree && (
                          <div className="md:hidden w-24 h-28 rounded-lg overflow-hidden bg-black border border-white/10 shrink-0">
                            <ResilientImage
                              src={assignedTree.photoUrl}
                              alt={assignedTree.label}
                              fallbackLabel={assignedTree.label}
                              className="w-full h-full object-cover object-center"
                            />
                          </div>
                        )}
                      </div>

                      {/* Inputs */}
                      <div className="space-y-3 min-w-0">
                        <div className="flex items-center justify-between gap-2 pb-1 border-b border-white/5">
                          <span className="text-[11px] font-bold uppercase tracking-wider text-[#FFD180]">
                            {editionLabel} · Pair #{index + 1}
                          </span>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => handleMoveTeacherPair(index, -1)}
                              disabled={index === 0 || isPublishing}
                              aria-label={`Move ${teacher.name || 'pair'} up`}
                              className="h-7 w-7 flex items-center justify-center rounded bg-white/5 hover:bg-white/15 text-neutral-300 disabled:opacity-30 cursor-pointer"
                            >
                              <ArrowUp className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleMoveTeacherPair(index, 1)}
                              disabled={index === teachers.length - 1 || isPublishing}
                              aria-label={`Move ${teacher.name || 'pair'} down`}
                              className="h-7 w-7 flex items-center justify-center rounded bg-white/5 hover:bg-white/15 text-neutral-300 disabled:opacity-30 cursor-pointer"
                            >
                              <ArrowDown className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div>
                            <label
                              htmlFor={`teacher-name-${teacher.id}`}
                              className="block text-xs font-semibold text-neutral-300 mb-1"
                            >
                              Teacher name
                            </label>
                            <input
                              id={`teacher-name-${teacher.id}`}
                              type="text"
                              value={teacher.name}
                              onChange={(e) =>
                                handleTeacherField(teacher.id, 'name', e.target.value)
                              }
                              placeholder="e.g. Jon & Immy"
                              className="w-full h-10 px-3 rounded-lg bg-[#0E0E12] border border-white/15 text-sm text-white focus:outline-none focus:border-[#F87B03]"
                            />
                          </div>

                          <div>
                            <label
                              htmlFor={`teacher-tree-${teacher.id}`}
                              className="block text-xs font-semibold text-neutral-300 mb-1"
                            >
                              Assigned Christmas tree
                            </label>
                            <select
                              id={`teacher-tree-${teacher.id}`}
                              value={teacher.assignedTreeId}
                              onChange={(e) =>
                                handleAssignTree(teacher.id, e.target.value)
                              }
                              className="w-full h-10 px-3 rounded-lg bg-[#0E0E12] border border-white/15 text-sm text-white focus:outline-none focus:border-[#F87B03]"
                            >
                              {trees.map((tr) => {
                                const currentOwner = teachers.find(
                                  (other) =>
                                    other.id !== teacher.id &&
                                    other.assignedTreeId === tr.id,
                                );
                                return (
                                  <option key={tr.id} value={tr.id}>
                                    {tr.label}
                                    {currentOwner ? ` (swap with ${currentOwner.name})` : ''}
                                  </option>
                                );
                              })}
                            </select>
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-2.5 items-end">
                          <div>
                            <label
                              htmlFor={`teacher-url-${teacher.id}`}
                              className="block text-xs font-semibold text-neutral-300 mb-1"
                            >
                              Teacher photo (https:// URL or upload)
                            </label>
                            <input
                              id={`teacher-url-${teacher.id}`}
                              type="url"
                              value={teacher.photoUrl.startsWith('data:') ? '' : teacher.photoUrl}
                              onChange={(e) =>
                                handleTeacherField(teacher.id, 'photoUrl', e.target.value)
                              }
                              placeholder={
                                teacherSizeLabel || 'Paste https:// image URL or upload'
                              }
                              className="w-full h-10 px-3 rounded-lg bg-[#0E0E12] border border-white/15 text-xs text-white focus:outline-none focus:border-[#F87B03]"
                            />
                          </div>

                          <div className="flex items-center gap-2">
                            <label className="inline-flex items-center justify-center gap-1.5 h-10 px-3.5 rounded-lg bg-white/10 hover:bg-white/15 text-xs font-semibold text-white cursor-pointer transition-colors whitespace-nowrap">
                              <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                              Upload portrait
                              <input
                                type="file"
                                accept={ACCEPTED_PHOTO_TYPES}
                                onChange={(e) => handleTeacherPhotoUpload(teacher.id, e)}
                                className="sr-only"
                              />
                            </label>
                            <button
                              type="button"
                              onClick={() => handleRemoveTeacher(teacher.id)}
                              disabled={isPublishing}
                              aria-label={`Remove ${teacher.name || 'teacher'}`}
                              className="h-10 w-10 flex items-center justify-center rounded-lg bg-white/5 hover:bg-[#D6336C]/25 text-neutral-300 hover:text-white transition-colors cursor-pointer shrink-0 disabled:opacity-40"
                            >
                              <Trash2 className="w-4 h-4" aria-hidden="true" />
                            </button>
                          </div>
                        </div>

                        {assignedTree && (
                          <div className="pt-2.5 border-t border-white/10 grid grid-cols-1 sm:grid-cols-[150px_1fr_auto] gap-2.5 items-end">
                            <div>
                              <label
                                htmlFor={`pair-tree-label-${assignedTree.id}`}
                                className="block text-[11px] font-semibold text-neutral-300 mb-1"
                              >
                                Tree label
                              </label>
                              <input
                                id={`pair-tree-label-${assignedTree.id}`}
                                type="text"
                                value={assignedTree.label}
                                onChange={(e) =>
                                  handleTreeField(assignedTree.id, 'label', e.target.value)
                                }
                                placeholder="e.g. Tree 1"
                                className="w-full h-9 px-2.5 rounded-md bg-[#0E0E12] border border-white/15 text-xs text-white focus:outline-none focus:border-[#F87B03]"
                              />
                            </div>
                            <div>
                              <label
                                htmlFor={`pair-tree-url-${assignedTree.id}`}
                                className="block text-[11px] font-semibold text-neutral-300 mb-1"
                              >
                                Tree photo (https:// URL or upload)
                              </label>
                              <input
                                id={`pair-tree-url-${assignedTree.id}`}
                                type="url"
                                value={
                                  assignedTree.photoUrl.startsWith('data:')
                                    ? ''
                                    : assignedTree.photoUrl
                                }
                                onChange={(e) =>
                                  handleTreeField(assignedTree.id, 'photoUrl', e.target.value)
                                }
                                placeholder={
                                  treeSizeLabel || 'Paste https:// URL or upload'
                                }
                                className="w-full h-9 px-2.5 rounded-md bg-[#0E0E12] border border-white/15 text-xs text-white focus:outline-none focus:border-[#F87B03]"
                              />
                            </div>
                            <label className="inline-flex items-center justify-center gap-1.5 h-9 px-3 rounded-md bg-white/10 hover:bg-white/15 text-xs font-semibold text-white cursor-pointer transition-colors whitespace-nowrap">
                              <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                              Upload tree
                              <input
                                type="file"
                                accept={ACCEPTED_PHOTO_TYPES}
                                onChange={(e) => handleTreePhotoUpload(assignedTree.id, e)}
                                className="sr-only"
                              />
                            </label>
                          </div>
                        )}

                        <div>
                          <label
                            htmlFor={`teacher-fact-${teacher.id}`}
                            className="block text-xs font-semibold text-neutral-300 mb-1"
                          >
                            Festive hint / fun fact (unlocked when matched)
                          </label>
                          <input
                            id={`teacher-fact-${teacher.id}`}
                            type="text"
                            value={teacher.funFact || ''}
                            onChange={(e) =>
                              handleTeacherField(teacher.id, 'funFact', e.target.value)
                            }
                            placeholder="Optional ornament clue or festive note..."
                            className="w-full h-9 px-3 rounded-lg bg-[#0E0E12] border border-white/15 text-xs text-white focus:outline-none focus:border-[#F87B03]"
                          />
                        </div>
                      </div>

                      {/* Desktop Assigned Tree Thumbnail */}
                      <div className="hidden md:block w-24 h-28 rounded-lg overflow-hidden bg-black border border-white/10 shrink-0">
                        {assignedTree ? (
                          <ResilientImage
                            src={assignedTree.photoUrl}
                            alt={assignedTree.label}
                            fallbackLabel={assignedTree.label}
                            className="w-full h-full object-cover object-center"
                          />
                        ) : null}
                      </div>
                    </div>
                  );
                })}
              </div>
              )}
            </>
          ) : (
            <div className="space-y-6">
              {/* Season & Backup Tools */}
              <div className="rounded-xl bg-[#1A181D] border border-white/10 p-4 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h3 className="font-display text-2xl uppercase text-white">
                      {editionLabel} Backup &amp; Event Label
                    </h3>
                    <p className="text-xs text-neutral-300 mt-0.5">
                      Export or import {editionLabel} as JSON, or update the shared footer label.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={handleExportRosterJson}
                      className="inline-flex items-center gap-1.5 h-10 px-3.5 rounded-lg bg-white/10 hover:bg-white/15 text-xs font-semibold text-white transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <Download className="w-3.5 h-3.5 text-[#FFA956]" aria-hidden="true" />
                      Export {editionLabel}
                    </button>
                    <label className="inline-flex items-center gap-1.5 h-10 px-3.5 rounded-lg bg-white/10 hover:bg-white/15 text-xs font-semibold text-white cursor-pointer transition-colors whitespace-nowrap">
                      <Upload className="w-3.5 h-3.5 text-[#FFA956]" aria-hidden="true" />
                      Import into {editionLabel}
                      <input
                        type="file"
                        accept=".json,application/json"
                        onChange={handleImportRosterJson}
                        className="sr-only"
                      />
                    </label>
                  </div>
                </div>
                <div>
                  <label
                    htmlFor="season-title-input"
                    className="block text-xs font-semibold text-neutral-300 mb-1"
                  >
                    Footer event label (shared across rounds)
                  </label>
                  <input
                    id="season-title-input"
                    type="text"
                    value={seasonTitle}
                    onChange={(e) => setSeasonTitle(e.target.value)}
                    placeholder="e.g. Ceroc Christmas Party Game"
                    className="w-full h-10 px-3 rounded-lg bg-[#0E0E12] border border-white/15 text-xs sm:text-sm text-white focus:outline-none focus:border-[#F87B03]"
                  />
                </div>
              </div>

              {/* Header Ceroc Logo Section */}
              <div className="rounded-xl bg-[#1A181D] border border-white/10 p-4 space-y-3">
                <h3 className="font-display text-2xl uppercase text-white">
                  Header Ceroc Logo
                </h3>
                <div className="flex flex-col sm:flex-row items-start sm:items-center gap-4">
                  <div className="w-16 h-16 rounded-xl bg-[#0B0B0D] border border-white/10 p-1.5 shrink-0 flex items-center justify-center">
                    <ResilientImage
                      src={badgeLogoUrl || DEFAULT_BADGE_LOGO_URL}
                      alt="Ceroc logo preview"
                      fallbackLabel="Ceroc"
                      width={625}
                      height={696}
                      className="w-full h-full object-contain"
                    />
                  </div>
                  <div className="flex-1 w-full space-y-2">
                    <label
                      htmlFor="badge-logo-url"
                      className="block text-xs font-semibold text-neutral-300"
                    >
                      Approved logo image URL (rendered without stretching or recolouring)
                    </label>
                    <div className="flex flex-wrap gap-2">
                      <input
                        id="badge-logo-url"
                        type="url"
                        value={badgeLogoUrl.startsWith('data:') ? '' : badgeLogoUrl}
                        onChange={(e) => setBadgeLogoUrl(e.target.value)}
                        placeholder={
                          badgeLogoUrl.startsWith('data:')
                            ? 'Uploaded logo ready'
                            : 'Paste logo URL or upload'
                        }
                        className="flex-1 min-w-[200px] h-10 px-3 rounded-lg bg-[#0E0E12] border border-white/15 text-xs text-white focus:outline-none focus:border-[#F87B03]"
                      />
                      <label className="inline-flex items-center gap-1.5 h-10 px-3.5 rounded-lg bg-white/10 hover:bg-white/15 text-xs font-semibold text-white cursor-pointer transition-colors">
                        <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                        Upload logo
                        <input
                          type="file"
                          accept={ACCEPTED_PHOTO_TYPES}
                          onChange={handleBadgeUpload}
                          className="sr-only"
                        />
                      </label>
                      <button
                        type="button"
                        onClick={() => setBadgeLogoUrl(DEFAULT_BADGE_LOGO_URL)}
                        className="h-10 px-3 rounded-lg bg-white/5 hover:bg-white/10 text-xs font-semibold text-neutral-300 hover:text-white transition-colors cursor-pointer"
                      >
                        Use default
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              {/* Christmas Trees List */}
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-4">
                  <h3 className="font-display text-2xl uppercase text-white">
                    {editionLabel} Christmas Tree Photos
                  </h3>
                  <button
                    type="button"
                    onClick={handleAddTree}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] rounded-lg bg-white/10 hover:bg-white/15 text-white text-xs font-semibold transition-colors cursor-pointer"
                  >
                    <Plus className="w-4 h-4" aria-hidden="true" />
                    Add tree
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  {trees.map((tree) => {
                    const assignedTeacher = teachers.find(
                      (t) => t.assignedTreeId === tree.id,
                    );
                    const treeSizeLabel = formatImageSizeLabel(tree.photoUrl);
                    return (
                      <div
                        key={tree.id}
                        className="rounded-xl bg-[#1A181D] border border-white/10 p-3.5 flex gap-3.5 items-start"
                      >
                        <div className="w-20 h-24 rounded-lg overflow-hidden bg-black shrink-0">
                          <ResilientImage
                            src={tree.photoUrl}
                            alt={tree.label}
                            fallbackLabel={tree.label}
                            className="w-full h-full object-cover object-center"
                          />
                        </div>
                        <div className="flex-1 min-w-0 space-y-2">
                          <div>
                            <label
                              htmlFor={`tree-label-${tree.id}`}
                              className="block text-[11px] font-semibold text-neutral-300 mb-1"
                            >
                              Card label
                            </label>
                            <input
                              id={`tree-label-${tree.id}`}
                              type="text"
                              value={tree.label}
                              onChange={(e) =>
                                handleTreeField(tree.id, 'label', e.target.value)
                              }
                              className="w-full h-9 px-2.5 rounded-lg bg-[#0E0E12] border border-white/15 text-sm text-white focus:outline-none focus:border-[#F87B03]"
                            />
                          </div>
                          <div>
                            <label
                              htmlFor={`tree-url-${tree.id}`}
                              className="block text-[11px] font-semibold text-neutral-300 mb-1"
                            >
                              Tree image URL
                            </label>
                            <input
                              id={`tree-url-${tree.id}`}
                              type="url"
                              value={tree.photoUrl.startsWith('data:') ? '' : tree.photoUrl}
                              onChange={(e) =>
                                handleTreeField(tree.id, 'photoUrl', e.target.value)
                              }
                              placeholder={treeSizeLabel || 'Paste URL or upload'}
                              className="w-full h-9 px-2.5 rounded-lg bg-[#0E0E12] border border-white/15 text-xs text-white focus:outline-none focus:border-[#F87B03]"
                            />
                          </div>
                          {!assignedTeacher && (
                            <p className="text-[11px] text-[#FFA956]">
                              Unassigned — link to a teacher to include in rounds
                            </p>
                          )}
                          <div className="flex items-center gap-2 pt-0.5">
                            <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-white/10 hover:bg-white/15 text-xs font-semibold text-white cursor-pointer transition-colors">
                              <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                              Upload
                              <input
                                type="file"
                                accept={ACCEPTED_PHOTO_TYPES}
                                onChange={(e) => handleTreePhotoUpload(tree.id, e)}
                                className="sr-only"
                              />
                            </label>
                            <button
                              type="button"
                              onClick={() => handleRemoveTree(tree.id)}
                              aria-label={`Delete ${tree.label}`}
                              className="p-1.5 rounded-md bg-white/5 hover:bg-[#D6336C]/25 text-neutral-300 hover:text-white transition-colors cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" aria-hidden="true" />
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* Publish Live to Everyone (Atomic GitHub Commit preserving BOTH Round 1 & Round 2) */}
          <section
            aria-labelledby="publish-live-heading"
            data-testid="publish-live-section"
            className="rounded-xl bg-[#1A1418] border border-[#F87B03]/35 p-4 sm:p-5 space-y-3"
          >
            <div className="flex items-start justify-between gap-3 flex-wrap">
              <div>
                <h3
                  id="publish-live-heading"
                  className="font-display text-2xl uppercase text-white flex items-center gap-2"
                >
                  <Globe className="w-5 h-5 text-[#F87B03]" aria-hidden="true" />
                  Publish Live to Everyone
                </h3>
                <p className="text-xs text-neutral-300 mt-1 leading-relaxed">
                  Saves BOTH <strong className="text-white">Round 2 ({roundDrafts.round2.teachers.length} pairs)</strong> and{' '}
                  <strong className="text-white">Round 1 ({roundDrafts.round1.teachers.length} pairs)</strong>{' '}
                  (default landing: <span className="text-[#FFA956]">{formatEditionDisplayLabel(defaultRound)}</span>) to{' '}
                  <span data-testid="publish-repo-target" className="text-[#FFD180] font-semibold">
                    {repoTarget.fullName}
                  </span>{' '}
                  (<code className="text-neutral-200">{repoTarget.branch}</code>) in one atomic commit.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-3 items-end">
              <div>
                <label
                  htmlFor="github-pat-input"
                  className="block text-xs font-semibold text-neutral-200 mb-1"
                >
                  GitHub Fine-Grained Personal Access Token
                </label>
                <div className="relative">
                  <input
                    id="github-pat-input"
                    data-testid="github-token-input"
                    type={showToken ? 'text' : 'password'}
                    autoComplete="off"
                    spellCheck={false}
                    value={githubToken}
                    onChange={(e) => setGithubToken(e.target.value)}
                    placeholder="github_pat_... (Contents: Read & write on this repo)"
                    disabled={isPublishing}
                    className="w-full h-11 pl-3 pr-10 rounded-lg bg-[#0D0C10] border border-white/15 text-xs sm:text-sm text-white placeholder:text-neutral-500 focus:outline-none focus:border-[#F87B03] disabled:opacity-50"
                  />
                  <button
                    type="button"
                    onClick={() => setShowToken((prev) => !prev)}
                    aria-label={showToken ? 'Hide GitHub token' : 'Show GitHub token'}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-md flex items-center justify-center text-neutral-400 hover:text-white cursor-pointer"
                  >
                    {showToken ? (
                      <EyeOff className="w-4 h-4" aria-hidden="true" />
                    ) : (
                      <Eye className="w-4 h-4" aria-hidden="true" />
                    )}
                  </button>
                </div>
                <p className="text-[11px] text-neutral-400 mt-1">
                  Held strictly in temporary memory while this window is open—never stored in cookies or browser storage.
                </p>
              </div>

              <button
                type="button"
                onClick={handlePublishLive}
                disabled={isPublishing}
                data-testid="publish-live-btn"
                className="inline-flex items-center justify-center gap-2 h-11 px-5 rounded-lg bg-[#F87B03] hover:bg-[#FFA956] text-black font-bold text-xs sm:text-sm transition-colors cursor-pointer whitespace-nowrap disabled:opacity-60 disabled:cursor-not-allowed sm:mb-5"
              >
                {isPublishing ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                    Publishing…
                  </>
                ) : (
                  <>
                    <Globe className="w-4 h-4" aria-hidden="true" />
                    Publish Live to Site
                  </>
                )}
              </button>
            </div>

            <label className="inline-flex items-center gap-2 text-xs text-neutral-300 cursor-pointer">
              <input
                type="checkbox"
                checked={includeOgPreview}
                onChange={(e) => setIncludeOgPreview(e.target.checked)}
                disabled={isPublishing}
                className="w-3.5 h-3.5 accent-[#F87B03] rounded cursor-pointer"
              />
              <span>
                Also update 1200x630 social link preview banner (
                <code className="text-[#FFD180]">og:image</code>) from{' '}
                {formatEditionDisplayLabel(defaultRound)}
              </span>
            </label>

            {publishProgressState && (
              <div
                role="status"
                data-testid="publish-progress-panel"
                className="rounded-lg bg-black/50 border border-[#F87B03]/45 p-3 space-y-2"
              >
                <div className="flex items-center justify-between gap-2 text-xs font-semibold text-[#FFD180]">
                  <span className="inline-flex items-center gap-2">
                    <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0 text-[#F87B03]" aria-hidden="true" />
                    <span>{publishProgressState.stepMessage}</span>
                  </span>
                  <span className="tabular-nums text-[#FFA956]">
                    {publishProgressState.percent}%
                  </span>
                </div>
                <div
                  role="progressbar"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={publishProgressState.percent}
                  aria-label={publishProgressState.stepMessage}
                  className="w-full h-2 rounded-full bg-white/10 overflow-hidden"
                >
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-[#D6336C] via-[#F87B03] to-[#FFD180] transition-all duration-200"
                    style={{ width: `${publishProgressState.percent}%` }}
                  />
                </div>
              </div>
            )}

            {publishResult && (
              <div
                role="status"
                data-testid="publish-success-banner"
                className="rounded-lg bg-emerald-950/50 border border-emerald-500/50 px-4 py-3 space-y-1.5 text-xs text-emerald-100"
              >
                <div className="flex items-center gap-2 font-semibold text-emerald-300">
                  <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>
                    Committed Round 2 ({publishResult.round2Count ?? 0} pairs) &amp; Round 1 (
                    {publishResult.round1Count ?? 0} pairs)
                    {publishResult.uploadedFilesCount > 0
                      ? ` + ${publishResult.uploadedFilesCount} compressed photo${
                          publishResult.uploadedFilesCount === 1 ? '' : 's'
                        }`
                      : ''}{' '}
                    to {publishResult.repoFullName}!
                  </span>
                </div>
                <p className="text-emerald-100/90">
                  {publishResult.ogImageUpdated
                    ? `Updated the live 1200x630 social share preview banner & index.html (${repoTarget.publicBaseUrl}). `
                    : ''}
                  GitHub Pages is rebuilding automatically and will be live in 1–2 minutes.
                </p>
                <div className="flex flex-wrap items-center gap-4 pt-1">
                  <a
                    href={publishResult.commitUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 font-semibold text-[#FFD180] hover:underline"
                  >
                    View commit ({publishResult.commitSha.slice(0, 7)})
                    <ExternalLink className="w-3 h-3" aria-hidden="true" />
                  </a>
                  <a
                    href={publishResult.actionsUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 font-semibold text-[#FFA956] hover:underline"
                  >
                    Watch deploy progress
                    <ExternalLink className="w-3 h-3" aria-hidden="true" />
                  </a>
                </div>
              </div>
            )}
          </section>
        </div>

        {/* Footer */}
        <div className="shrink-0 flex items-center justify-between gap-3 px-5 py-4 border-t border-white/10 bg-[#100F13] flex-wrap">
          <span className="text-xs text-neutral-400">
            &ldquo;Save &amp; play&rdquo; previews both rounds in this tab; &ldquo;Publish Live to Site&rdquo; updates everyone.
          </span>
          <div className="flex items-center gap-3 ml-auto">
            <button
              type="button"
              onClick={onClose}
              disabled={isPublishing}
              className="px-4 py-2.5 min-h-[44px] rounded-lg bg-white/10 hover:bg-white/15 text-sm font-semibold text-white transition-colors cursor-pointer disabled:opacity-40"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSave}
              disabled={isPublishing}
              className="px-5 py-2.5 min-h-[44px] rounded-lg bg-[#D6336C] hover:bg-[#b82759] text-sm font-semibold text-white transition-colors cursor-pointer disabled:opacity-40"
            >
              Save &amp; play
            </button>
          </div>
        </div>
      </div>

      <BulkCluesModal
        isOpen={isBulkCluesOpen}
        edition={editingEdition}
        teachers={teachers}
        onClose={() => setIsBulkCluesOpen(false)}
        onApplyClues={handleApplyBulkClues}
      />
    </div>
  );
}
