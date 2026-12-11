import {
  Check,
  RotateCcw,
  Share2,
  SlidersHorizontal,
  Sparkles,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type DragEvent,
} from 'react';
import { AmbientBackdrop, HeaderFairyLights } from './components/AmbientBackdrop';
import { ResilientImage } from './components/ResilientImage';
import { ResultsModal } from './components/ResultsModal';
import { Snowfall } from './components/Snowfall';
import { TeacherCard } from './components/TeacherCard';
import { TreeCard } from './components/TreeCard';
import { TreeLightboxModal } from './components/TreeLightboxModal';

const HostPasscodeModal = lazy(() =>
  import('./components/HostPasscodeModal').then((m) => ({
    default: m.HostPasscodeModal,
  })),
);
const ManageTeachersModal = lazy(() =>
  import('./components/ManageTeachersModal').then((m) => ({
    default: m.ManageTeachersModal,
  })),
);
import {
  createInitialRoundState,
  loadSavedRoundProgress,
  roundReducer,
  saveRoundProgress,
  type RoundAction,
} from './game/matchLogic';
import {
  createDefaultMultiRoundConfig,
  DEFAULT_BADGE_LOGO_URL,
} from './game/sampleRoster';
import {
  GameEditionId,
  MultiRoundGameConfig,
  PersonalBests,
  RosterConfig,
  RoundState,
  TeacherEntry,
} from './game/types';
import {
  loadHostSessionUnlocked,
  resolveEditionFromUrl,
  saveHostSessionUnlocked,
  shouldOpenHostGateFromUrl,
} from './utils/hostGate';
import {
  computeNextPersonalBests,
  formatEditionDisplayLabel,
  loadPersonalBests,
  savePersonalBests,
} from './utils/shareScore';
import { playTone, triggerHaptic } from './utils/sound';

const WRONG_BOUNCE_DURATION_MS = 900;

interface MultiRoundAction {
  edition: GameEditionId;
  action: RoundAction;
}

function multiRoundReducer(
  state: Record<GameEditionId, RoundState>,
  payload: MultiRoundAction,
): Record<GameEditionId, RoundState> {
  const current = state[payload.edition];
  const next = roundReducer(current, payload.action);
  if (next === current) return state;
  return {
    ...state,
    [payload.edition]: next,
  };
}

function getEditionProgressSummary(roundState: RoundState): {
  paired: number;
  total: number;
  isComplete: boolean;
} {
  const total = roundState.shuffledTeachers.length;
  const locked = Object.keys(roundState.lockedMatches).length;
  const draft = Object.keys(roundState.draftPlacements).length;
  return {
    paired: locked + draft,
    total,
    isComplete: roundState.isComplete,
  };
}

export default function App() {
  const [gameConfig, setGameConfig] = useState<MultiRoundGameConfig>(() =>
    createDefaultMultiRoundConfig(),
  );

  const [activeEdition, setActiveEdition] = useState<GameEditionId>(() =>
    typeof window !== 'undefined'
      ? resolveEditionFromUrl(window.location.search, gameConfig.defaultRound)
      : gameConfig.defaultRound,
  );

  const [roundsByEdition, dispatchMulti] = useReducer(
    multiRoundReducer,
    gameConfig,
    (cfg) => ({
      round1: loadSavedRoundProgress('round1', cfg.rounds.round1),
      round2: loadSavedRoundProgress('round2', cfg.rounds.round2),
    }),
  );

  const roster = gameConfig.rounds[activeEdition];
  const round = roundsByEdition[activeEdition];

  const dispatch = useCallback(
    (action: RoundAction, editionOverride: GameEditionId = activeEdition) => {
      dispatchMulti({ edition: editionOverride, action });
    },
    [activeEdition],
  );

  const [draggedTeacherId, setDraggedTeacherId] = useState<string | null>(null);
  const [dragOverTreeId, setDragOverTreeId] = useState<string | null>(null);

  // Muted-by-default Web Audio chime toggle
  const [isSoundEnabled, setIsSoundEnabled] = useState(false);
  // Subtle falling snow background toggle
  const [isSnowEnabled, setIsSnowEnabled] = useState(true);

  // Tree photo lightbox
  const [inspectedTreeId, setInspectedTreeId] = useState<string | null>(null);
  const lightboxOpenerRef = useRef<HTMLButtonElement | null>(null);

  // Results & Share Modal + Local Device Personal Bests (scoped per edition)
  const [isResultsOpen, setIsResultsOpen] = useState(false);
  const [bestsByEdition, setBestsByEdition] = useState<
    Record<GameEditionId, PersonalBests>
  >(() => ({
    round1: loadPersonalBests('round1'),
    round2: loadPersonalBests('round2'),
  }));
  const [isNewBest, setIsNewBest] = useState(false);
  const scoredEditionsRef = useRef<Record<GameEditionId, boolean>>({
    round1: roundsByEdition.round1.isComplete,
    round2: roundsByEdition.round2.isComplete,
  });

  // Hidden URL-only Host / Admin gate (?admin=1, ?host=1, ?edit=roster, #admin, #host, #staff)
  const [isHostUnlocked, setIsHostUnlocked] = useState<boolean>(() =>
    loadHostSessionUnlocked(),
  );
  const [isPasscodeOpen, setIsPasscodeOpen] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    const triggered = shouldOpenHostGateFromUrl(
      window.location.search,
      window.location.hash,
    );
    return triggered && !loadHostSessionUnlocked();
  });
  const [isManageOpen, setIsManageOpen] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    const triggered = shouldOpenHostGateFromUrl(
      window.location.search,
      window.location.hash,
    );
    return triggered && loadHostSessionUnlocked();
  });

  // Listen for hashchange so appending #admin / #host / #staff opens the prompt immediately
  useEffect(() => {
    const handleHashChange = () => {
      if (shouldOpenHostGateFromUrl(window.location.search, window.location.hash)) {
        if (loadHostSessionUnlocked() || isHostUnlocked) {
          setIsHostUnlocked(true);
          setIsManageOpen(true);
        } else {
          setIsPasscodeOpen(true);
        }
      }
    };
    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, [isHostUnlocked]);

  // Persist independent board progress per edition in localStorage (zero PII)
  useEffect(() => {
    saveRoundProgress('round1', roundsByEdition.round1);
    saveRoundProgress('round2', roundsByEdition.round2);
  }, [roundsByEdition]);

  // Double-tap submit guard for Check My Matches on slower mobile webviews
  const [isCheckDebouncing, setIsCheckDebouncing] = useState(false);
  const submitCheckLockRef = useRef(false);
  const checkDebounceTimerRef = useRef<number | null>(null);

  const totalPairs = round.shuffledTeachers.length;
  const lockedCount = Object.keys(round.lockedMatches).length;
  const draftCount = Object.keys(round.draftPlacements).length;
  const pairedCount = lockedCount + draftCount;
  const isResolvingBounce = Object.keys(round.bouncingWrongTrees).length > 0;
  const canCheckMatches =
    totalPairs > 0 &&
    pairedCount === totalPairs &&
    !round.isComplete &&
    !isResolvingBounce &&
    !isCheckDebouncing;

  useEffect(() => {
    document.body.dataset.state = round.isComplete ? 'gameover' : 'playing';
    document.body.dataset.edition = activeEdition;
  }, [round.isComplete, activeEdition]);

  // Tactile haptics + gated Web Audio chime feedback on gameplay actions
  useEffect(() => {
    if (round.lastOutcome !== 'none') {
      triggerHaptic(round.lastOutcome);
      playTone(round.lastOutcome, isSoundEnabled);
    }
  }, [
    round.lastOutcome,
    round.roundAttempts,
    round.draftPlacements,
    isSoundEnabled,
  ]);

  // Bounce wrong guesses back to the unassigned tray after ~900ms while preserving locked matches
  useEffect(() => {
    if (!isResolvingBounce) return;
    const bounceEdition = activeEdition;
    const timerId = window.setTimeout(() => {
      dispatchMulti({ edition: bounceEdition, action: { type: 'CLEAR_BOUNCED_TREES' } });
    }, WRONG_BOUNCE_DURATION_MS);

    return () => window.clearTimeout(timerId);
  }, [isResolvingBounce, activeEdition]);

  // Record per-edition personal bests & open ResultsModal cleanly after winning celebration settles
  useEffect(() => {
    if (!round.isComplete) {
      scoredEditionsRef.current[activeEdition] = false;
      return;
    }
    if (scoredEditionsRef.current[activeEdition]) return;
    scoredEditionsRef.current[activeEdition] = true;

    const completedEdition = activeEdition;
    setBestsByEdition((prevMap) => {
      const prev = prevMap[completedEdition];
      const { next, isNewBest: beaten } = computeNextPersonalBests(prev, round);
      savePersonalBests(next, completedEdition);
      setIsNewBest(beaten);
      return {
        ...prevMap,
        [completedEdition]: next,
      };
    });

    const timerId = window.setTimeout(() => {
      setIsResultsOpen(true);
    }, 650);

    return () => window.clearTimeout(timerId);
  }, [round, activeEdition]);

  // Escape clears active teacher selection when no overlay dialog is open
  useEffect(() => {
    const anyOverlayOpen =
      Boolean(inspectedTreeId) || isResultsOpen || isPasscodeOpen || isManageOpen;
    if (anyOverlayOpen || !round.selectedTeacherId) return;

    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        dispatch({ type: 'SELECT_TEACHER', teacherId: null });
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [
    inspectedTreeId,
    isResultsOpen,
    isPasscodeOpen,
    isManageOpen,
    round.selectedTeacherId,
    dispatch,
  ]);

  const lockedTeacherIds = useMemo(
    () => new Set(Object.values(round.lockedMatches)),
    [round.lockedMatches],
  );

  const placedTreeByTeacherId = useMemo(() => {
    const map: Record<string, string> = {};
    for (const [treeId, teacherId] of Object.entries(round.draftPlacements)) {
      const tree = round.shuffledTrees.find((tr) => tr.id === treeId);
      if (tree) {
        map[teacherId] = tree.label;
      }
    }
    return map;
  }, [round.draftPlacements, round.shuffledTrees]);

  const teachersById = useMemo(() => {
    const map: Record<string, TeacherEntry> = {};
    for (const t of round.shuffledTeachers) {
      map[t.id] = t;
    }
    return map;
  }, [round.shuffledTeachers]);

  const { pairNumberByTreeId, pairNumberByTeacherId } = useMemo(() => {
    const treeNums: Record<string, number> = {};
    const teacherNums: Record<string, number> = {};
    let index = 1;
    for (const [treeId, teacherId] of Object.entries(round.draftPlacements)) {
      treeNums[treeId] = index;
      teacherNums[teacherId] = index;
      index += 1;
    }
    return { pairNumberByTreeId: treeNums, pairNumberByTeacherId: teacherNums };
  }, [round.draftPlacements]);

  const selectedTeacher = round.selectedTeacherId
    ? teachersById[round.selectedTeacherId]
    : undefined;

  const startNewRound = (
    edition: GameEditionId = activeEdition,
    nextRoster: RosterConfig = gameConfig.rounds[edition],
  ) => {
    if (checkDebounceTimerRef.current !== null) {
      window.clearTimeout(checkDebounceTimerRef.current);
      checkDebounceTimerRef.current = null;
    }
    submitCheckLockRef.current = false;
    setIsCheckDebouncing(false);
    setDraggedTeacherId(null);
    setDragOverTreeId(null);
    setIsResultsOpen(false);
    setIsNewBest(false);
    scoredEditionsRef.current[edition] = false;
    dispatchMulti({ edition, action: { type: 'RESET_ROUND', roster: nextRoster } });
  };

  const handleSelectEdition = (nextEdition: GameEditionId) => {
    if (nextEdition === activeEdition) {
      setIsResultsOpen(false);
      return;
    }
    if (Object.keys(roundsByEdition[activeEdition].bouncingWrongTrees).length > 0) {
      dispatchMulti({
        edition: activeEdition,
        action: { type: 'CLEAR_BOUNCED_TREES' },
      });
    }
    if (checkDebounceTimerRef.current !== null) {
      window.clearTimeout(checkDebounceTimerRef.current);
      checkDebounceTimerRef.current = null;
    }
    submitCheckLockRef.current = false;
    setIsCheckDebouncing(false);
    setDraggedTeacherId(null);
    setDragOverTreeId(null);
    setInspectedTreeId(null);
    setIsResultsOpen(false);
    setIsNewBest(false);
    setActiveEdition(nextEdition);

    if (typeof window !== 'undefined') {
      try {
        const url = new URL(window.location.href);
        url.searchParams.set('round', nextEdition === 'round1' ? '1' : '2');
        window.history.replaceState({}, '', url.toString());
      } catch {
        // Ignore history errors in restricted environments
      }
    }
  };

  useEffect(() => {
    return () => {
      if (checkDebounceTimerRef.current !== null) {
        window.clearTimeout(checkDebounceTimerRef.current);
      }
    };
  }, []);

  const handleSubmitCheck = () => {
    if (!canCheckMatches || submitCheckLockRef.current) return;
    submitCheckLockRef.current = true;
    setIsCheckDebouncing(true);
    dispatch({ type: 'SUBMIT_CHECK' });
    if (checkDebounceTimerRef.current !== null) {
      window.clearTimeout(checkDebounceTimerRef.current);
    }
    checkDebounceTimerRef.current = window.setTimeout(() => {
      submitCheckLockRef.current = false;
      setIsCheckDebouncing(false);
      checkDebounceTimerRef.current = null;
    }, 450);
  };

  const handleSelectTeacher = (teacherId: string) => {
    dispatch({ type: 'SELECT_TEACHER', teacherId });
  };

  const handleSelectTree = (treeId: string) => {
    if (round.isComplete || isResolvingBounce || round.lockedMatches[treeId]) return;

    if (round.selectedTeacherId) {
      dispatch({
        type: 'PAIR_TEACHER_TREE',
        teacherId: round.selectedTeacherId,
        treeId,
      });
      return;
    }

    if (round.draftPlacements[treeId]) {
      dispatch({ type: 'SELECT_TEACHER', teacherId: round.draftPlacements[treeId] });
    }
  };

  const handleInspectTree = (treeId: string, opener: HTMLButtonElement) => {
    lightboxOpenerRef.current = opener;
    setInspectedTreeId(treeId);
  };

  const handleCloseLightbox = () => {
    setInspectedTreeId(null);
    window.requestAnimationFrame(() => {
      lightboxOpenerRef.current?.focus();
    });
  };

  const handleDragStart = (e: DragEvent<HTMLElement>, teacherId: string) => {
    if (round.isComplete || isResolvingBounce || lockedTeacherIds.has(teacherId)) {
      e.preventDefault();
      return;
    }
    e.dataTransfer.setData('text/plain', teacherId);
    e.dataTransfer.effectAllowed = 'move';
    setDraggedTeacherId(teacherId);
    if (round.selectedTeacherId !== teacherId) {
      dispatch({ type: 'SELECT_TEACHER', teacherId });
    }
  };

  const handleDragEnd = () => {
    setDraggedTeacherId(null);
    setDragOverTreeId(null);
  };

  const handleDragOverTree = (e: DragEvent<HTMLDivElement>, treeId: string) => {
    if (round.isComplete || isResolvingBounce || round.lockedMatches[treeId]) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (dragOverTreeId !== treeId) {
      setDragOverTreeId(treeId);
    }
  };

  const handleDragLeaveTree = (treeId: string) => {
    if (dragOverTreeId === treeId) {
      setDragOverTreeId(null);
    }
  };

  const handleDropOnTree = (e: DragEvent<HTMLDivElement>, treeId: string) => {
    e.preventDefault();
    const teacherId = e.dataTransfer.getData('text/plain') || draggedTeacherId;
    setDraggedTeacherId(null);
    setDragOverTreeId(null);
    if (
      teacherId &&
      !round.isComplete &&
      !isResolvingBounce &&
      !round.lockedMatches[treeId]
    ) {
      dispatch({ type: 'PAIR_TEACHER_TREE', teacherId, treeId });
    }
  };

  const handleSaveGameConfig = (nextConfig: MultiRoundGameConfig) => {
    setGameConfig(nextConfig);
    startNewRound('round1', nextConfig.rounds.round1);
    startNewRound('round2', nextConfig.rounds.round2);
  };

  const handlePasscodeUnlock = () => {
    saveHostSessionUnlocked(true);
    setIsHostUnlocked(true);
    setIsPasscodeOpen(false);
    setIsManageOpen(true);
  };

  const handleLockHost = () => {
    saveHostSessionUnlocked(false);
    setIsHostUnlocked(false);
    setIsManageOpen(false);
  };

  const activeEditionLabel = formatEditionDisplayLabel(activeEdition);
  const round2Summary = getEditionProgressSummary(roundsByEdition.round2);
  const round1Summary = getEditionProgressSummary(roundsByEdition.round1);

  const progressText = round.isComplete
    ? `All ${totalPairs} of ${totalPairs} matched`
    : `${pairedCount} of ${totalPairs} trees paired`;

  const checkFeedbackBannerText = useMemo(() => {
    if (round.isComplete || !round.lastCheckSummary) return null;
    const { totalLocked, newlyLocked, missedCount } = round.lastCheckSummary;
    const teacherNoun = missedCount === 1 ? 'teacher is' : 'teachers are';

    if (totalLocked === 0) {
      return "0 locked in this round — everyone’s back in the tray, give them another shuffle!";
    }
    if (newlyLocked > 0) {
      return `Nice try! You locked in ${totalLocked} of ${totalPairs}! The ${missedCount} incorrect ${teacherNoun} back in the tray — pair them up and check again.`;
    }
    return `Nice try! ${totalLocked} of ${totalPairs} stay locked in — the ${missedCount} incorrect ${teacherNoun} back in the tray, pair them up and check again.`;
  }, [round.isComplete, round.lastCheckSummary, totalPairs]);

  const liveAnnouncement = useMemo(() => {
    if (round.isComplete) {
      return `${activeEditionLabel}: All ${totalPairs} matched in ${round.roundAttempts} ${
        round.roundAttempts === 1 ? 'round' : 'rounds'
      }.`;
    }
    if (checkFeedbackBannerText && isResolvingBounce) {
      return checkFeedbackBannerText;
    }
    if (round.lastOutcome === 'place') {
      return `Teacher paired. ${pairedCount} of ${totalPairs} trees paired.`;
    }
    if (selectedTeacher) {
      return `Selected ${selectedTeacher.name}. Choose an open Christmas tree to pair.`;
    }
    return '';
  }, [
    activeEditionLabel,
    round.isComplete,
    round.roundAttempts,
    round.lastOutcome,
    totalPairs,
    checkFeedbackBannerText,
    isResolvingBounce,
    pairedCount,
    selectedTeacher,
  ]);

  const teacherGridCols =
    totalPairs <= 2 || totalPairs === 4
      ? 'grid-cols-2'
      : 'grid-cols-3 lg:grid-cols-3';

  const treeGridCols =
    totalPairs <= 2 || totalPairs === 4
      ? 'grid-cols-2'
      : totalPairs >= 7
        ? 'grid-cols-2 sm:grid-cols-3 xl:grid-cols-4'
        : 'grid-cols-2 sm:grid-cols-3';

  return (
    <div className="relative min-h-screen bg-[#09090C] text-white flex flex-col">
      <AmbientBackdrop />
      <Snowfall enabled={isSnowEnabled} />

      {/* Unlocked Admin Floating Re-open Pill (100% invisible to regular players) */}
      {isHostUnlocked && (
        <button
          type="button"
          onClick={() => setIsManageOpen(true)}
          data-testid="floating-admin-edit-btn"
          className="fixed top-3 right-3 z-40 inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[38px] rounded-full bg-[#1C1218]/95 border border-[#F87B03]/70 text-xs font-bold text-[#FFD180] hover:bg-[#D6336C] hover:text-white hover:border-[#D6336C] shadow-[0_6px_22px_rgba(0,0,0,0.65)] transition-colors cursor-pointer"
        >
          <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
          Admin: Edit Rounds
        </button>
      )}

      {/* Screen-reader live match feedback */}
      <div aria-live="polite" className="sr-only">
        {liveAnnouncement}
      </div>

      {/* Clean Single-Row Player Header with delicate fairy-light dots and warm shimmer divider */}
      <header className="relative z-10 pt-3 sm:pt-2.5">
        <HeaderFairyLights />

        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-3 sm:py-3.5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-4 sm:gap-5 min-w-0">
            {/* Official Ceroc logo kept untouched with generous breathing room */}
            <div className="h-12 sm:h-14 w-auto px-0.5 shrink-0 flex items-center justify-center">
              <ResilientImage
                src={gameConfig.badgeLogoUrl || DEFAULT_BADGE_LOGO_URL}
                alt="Ceroc logo"
                fallbackLabel="Ceroc"
                width={625}
                height={696}
                className="h-12 sm:h-14 w-auto object-contain"
              />
            </div>

            <div className="min-w-0">
              <h1 className="font-display text-2xl sm:text-4xl lg:text-[42px] uppercase leading-[0.95] text-white text-balance [text-shadow:0_0_24px_rgba(248,123,3,0.38),0_2px_10px_rgba(255,209,128,0.18)]">
                Match The Teacher To Their Christmas Tree
              </h1>
              <p className="text-xs sm:text-sm font-medium text-[#FFA956] mt-1">
                Tap a teacher then tap their Christmas tree, or drag portraits on desktop.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-2.5 shrink-0 flex-wrap">
            <button
              type="button"
              onClick={() => setIsSnowEnabled((prev) => !prev)}
              aria-pressed={isSnowEnabled}
              aria-label={isSnowEnabled ? 'Turn falling snow off' : 'Turn falling snow on'}
              data-testid="snow-toggle"
              className={`min-h-[44px] px-3 rounded-lg border text-xs font-semibold tracking-wide inline-flex items-center justify-center transition-colors cursor-pointer whitespace-nowrap ${
                isSnowEnabled
                  ? 'bg-[#171316] border-[rgba(255,215,160,0.22)] text-[#FFD180] hover:text-white hover:border-[#FFD180]/50'
                  : 'bg-[#121013] border-white/10 text-neutral-400 hover:text-neutral-200 hover:border-white/25'
              }`}
            >
              {isSnowEnabled ? 'SNOW: ON' : 'SNOW: OFF'}
            </button>

            <button
              type="button"
              onClick={() => setIsSoundEnabled((prev) => !prev)}
              aria-pressed={isSoundEnabled}
              aria-label={isSoundEnabled ? 'Mute sound effects' : 'Enable sound effects'}
              data-testid="sound-toggle"
              className={`min-w-[44px] min-h-[44px] px-3 rounded-lg border text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                isSoundEnabled
                  ? 'bg-[#221814] border-[#F87B03] text-[#FFA956]'
                  : 'bg-[#171316] border-[rgba(255,215,160,0.16)] text-neutral-300 hover:text-white hover:border-[#FFA956]/40'
              }`}
            >
              {isSoundEnabled ? (
                <Volume2 className="w-4 h-4 text-[#F87B03]" aria-hidden="true" />
              ) : (
                <VolumeX className="w-4 h-4" aria-hidden="true" />
              )}
              <span className="hidden sm:inline">
                {isSoundEnabled ? 'Sound on' : 'Muted'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => startNewRound(activeEdition, roster)}
              className="inline-flex items-center gap-2 px-4 py-2 min-h-[44px] rounded-lg bg-white text-black hover:bg-[#FFD180] text-xs sm:text-sm font-bold transition-colors cursor-pointer whitespace-nowrap shadow-[0_0_18px_rgba(255,209,128,0.18)]"
            >
              <RotateCcw className="w-4 h-4" aria-hidden="true" />
              Play again
            </button>
          </div>
        </div>

        {/* Crisp white divider with warm champagne-gold / orange festive shimmer underline */}
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="h-[1px] w-full bg-gradient-to-r from-white/15 via-white/75 to-white/15" />
          <div className="header-gold-shimmer h-[2px] w-2/3 sm:w-1/2 mx-auto bg-gradient-to-r from-transparent via-[#FFD180]/90 via-[#F87B03]/85 to-transparent" />
        </div>
      </header>

      {/* Main Content */}
      <main className="relative z-10 flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-4 sm:py-5 pb-24 sm:pb-8 space-y-5">
        {/* Edition Selector Tabs (Round 2 default left with NEW badge + Round 1 right) */}
        <nav aria-label="Game editions" className="flex items-center justify-center sm:justify-start">
          <div
            role="tablist"
            aria-label="Choose game round"
            data-testid="edition-switcher"
            className="w-full sm:w-auto inline-grid grid-cols-2 sm:inline-flex items-center gap-1.5 p-1.5 rounded-xl bg-[#141013] border border-[rgba(255,215,160,0.22)] shadow-[0_6px_26px_rgba(0,0,0,0.45)]"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeEdition === 'round2'}
              data-testid="edition-tab-round2"
              onClick={() => handleSelectEdition('round2')}
              className={`min-h-[42px] px-3.5 sm:px-5 py-2 rounded-lg text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 transition-all cursor-pointer whitespace-nowrap ${
                activeEdition === 'round2'
                  ? 'bg-gradient-to-r from-[#D6336C] to-[#b82759] text-white shadow-[0_0_20px_rgba(214,51,108,0.45)]'
                  : 'text-neutral-300 hover:text-white hover:bg-white/5'
              }`}
            >
              <span>Round 2</span>
              <span
                className={`px-1.5 py-0.5 rounded-full text-[9px] sm:text-[10px] font-extrabold uppercase tracking-wider leading-none ${
                  activeEdition === 'round2'
                    ? 'bg-[#FFD180] text-black'
                    : 'bg-[#D6336C]/85 text-white'
                }`}
              >
                NEW
              </span>
              <span
                className={`text-[11px] font-semibold tabular-nums ${
                  round2Summary.isComplete
                    ? 'text-[#4ADE80]'
                    : activeEdition === 'round2'
                      ? 'text-white/85'
                      : 'text-neutral-400'
                }`}
              >
                {round2Summary.isComplete
                  ? '✓'
                  : `${round2Summary.paired}/${round2Summary.total}`}
              </span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeEdition === 'round1'}
              data-testid="edition-tab-round1"
              onClick={() => handleSelectEdition('round1')}
              className={`min-h-[42px] px-3.5 sm:px-5 py-2 rounded-lg text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 transition-all cursor-pointer whitespace-nowrap ${
                activeEdition === 'round1'
                  ? 'bg-[#F87B03] text-black shadow-[0_0_20px_rgba(248,123,3,0.4)]'
                  : 'text-neutral-300 hover:text-white hover:bg-white/5'
              }`}
            >
              <span>Round 1</span>
              <span
                className={`text-[11px] font-semibold tabular-nums ${
                  round1Summary.isComplete
                    ? activeEdition === 'round1'
                      ? 'text-emerald-950'
                      : 'text-[#4ADE80]'
                    : activeEdition === 'round1'
                      ? 'text-black/75'
                      : 'text-neutral-400'
                }`}
              >
                {round1Summary.isComplete
                  ? '✓'
                  : `${round1Summary.paired}/${round1Summary.total}`}
              </span>
            </button>
          </div>
        </nav>

        {/* Progress & Check Action Bar (Match All -> Lock Correct -> Retry Incorrect) */}
        <section
          aria-label="Game controls"
          className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3.5 border-b border-[rgba(255,215,160,0.14)]"
        >
          <div className="flex items-center gap-3 text-sm font-semibold tabular-nums flex-wrap">
            <span
              data-testid="progress-counter"
              className="inline-flex items-center gap-1.5 text-[#FFD180]"
            >
              <span aria-hidden="true" className="text-[#D6336C]">✦</span>
              {activeEditionLabel} · {progressText}
            </span>

            {round.roundAttempts > 0 && (
              <>
                <span aria-hidden="true" className="text-neutral-600">
                  ·
                </span>
                <span
                  data-testid="round-attempt-counter"
                  className="text-xs sm:text-sm font-semibold text-white"
                >
                  {round.isComplete
                    ? `Solved in ${round.roundAttempts} ${
                        round.roundAttempts === 1 ? 'round' : 'rounds'
                      }`
                    : `Attempt ${round.roundAttempts + 1} · ${lockedCount} locked`}
                </span>
              </>
            )}

            {!round.isComplete && totalPairs > 0 && round.roundAttempts === 0 && (
              <>
                <span aria-hidden="true" className="text-neutral-600 hidden sm:inline">
                  ·
                </span>
                <span className="text-xs sm:text-sm font-medium text-neutral-300">
                  {pairedCount < totalPairs
                    ? `Pair all ${totalPairs} teachers to unlock Check My Matches`
                    : 'All paired — tap Check My Matches!'}
                </span>
              </>
            )}
          </div>

          {!round.isComplete && (
            <button
              type="button"
              data-testid="check-matches-btn"
              onClick={handleSubmitCheck}
              disabled={!canCheckMatches}
              className={`px-5 py-2.5 min-h-[44px] rounded-lg text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap self-start sm:self-auto ${
                canCheckMatches
                  ? 'bg-[#F87B03] hover:bg-[#FFA956] text-black cursor-pointer shadow-[0_0_22px_rgba(248,123,3,0.38)]'
                  : 'bg-[#1D181B] text-neutral-400 border border-white/10 cursor-not-allowed'
              }`}
            >
              {isResolvingBounce || isCheckDebouncing ? (
                <span>Checking matches...</span>
              ) : (
                <>
                  <Check className="w-4 h-4" aria-hidden="true" />
                  <span>Check My Matches</span>
                </>
              )}
            </button>
          )}
        </section>

        {/* Encouraging Multi-Round Check Feedback Banner */}
        {checkFeedbackBannerText && (
          <section
            aria-live="polite"
            data-testid="check-feedback-banner"
            className={`rounded-xl border px-4 py-3 flex items-center gap-3 text-sm font-medium transition-colors ${
              round.lastCheckSummary && round.lastCheckSummary.totalLocked > 0
                ? 'bg-[#171A16] border-[#FFD180]/40 text-white shadow-[0_0_20px_rgba(248,123,3,0.14)]'
                : 'bg-[#1D1216] border-[#D6336C]/50 text-[#FFD5E4] shadow-[0_0_20px_rgba(214,51,108,0.16)]'
            }`}
          >
            <Sparkles
              className={`w-4 h-4 shrink-0 ${
                round.lastCheckSummary && round.lastCheckSummary.totalLocked > 0
                  ? 'text-[#F87B03]'
                  : 'text-[#D6336C]'
              }`}
              aria-hidden="true"
            />
            <span>{checkFeedbackBannerText}</span>
          </section>
        )}

        {/* Inline Summary Banner (when round is complete and ResultsModal was dismissed to inspect board) */}
        {round.isComplete && (
          <section
            aria-live="polite"
            data-testid="round-summary"
            className="rounded-xl bg-[#161D17] border border-[#22C55E]/45 shadow-[0_0_28px_rgba(34,197,94,0.18)] px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
          >
            <div>
              <h2 className="font-display text-3xl uppercase leading-none text-[#FFD180] tabular-nums">
                ✦ {activeEditionLabel} · All {totalPairs} Matched
              </h2>
              <p className="text-sm text-neutral-200 mt-1 tabular-nums">
                {round.roundAttempts === 1
                  ? 'First-Try Showstopper! Every teacher matched cleanly in 1 round.'
                  : `Solved in ${round.roundAttempts} rounds — every tree’s story is unlocked below.`}
              </p>
            </div>
            <div className="flex items-center gap-2.5 flex-wrap shrink-0">
              <button
                type="button"
                onClick={() => setIsResultsOpen(true)}
                className="inline-flex items-center gap-2 px-5 py-2.5 min-h-[44px] rounded-lg bg-[#D6336C] hover:bg-[#b82759] text-white text-sm font-bold transition-colors cursor-pointer whitespace-nowrap"
              >
                <Share2 className="w-4 h-4" aria-hidden="true" />
                Share score
              </button>
              <button
                type="button"
                onClick={() => startNewRound(activeEdition, roster)}
                data-start="true"
                className="px-5 py-2.5 min-h-[44px] rounded-lg bg-[#F87B03] hover:bg-[#FFA956] text-black text-sm font-bold transition-colors cursor-pointer whitespace-nowrap"
              >
                Play again
              </button>
            </div>
          </section>
        )}

        {totalPairs === 0 ? (
          <section className="rounded-xl bg-[#16161B] border border-white/10 p-8 text-center space-y-3">
            <h2 className="font-display text-3xl uppercase text-white">
              No Pairs Ready Yet
            </h2>
            <p className="text-sm text-neutral-300">
              Check back soon once the Ceroc host publishes this edition&rsquo;s festive lineup!
            </p>
          </section>
        ) : (
          /* Responsive Matching Grid: Teachers + Christmas Trees */
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-7 items-start">
            {/* Teachers Column */}
            <section aria-labelledby="teachers-heading" className="lg:col-span-5 space-y-3">
              <div className="flex items-baseline justify-between gap-2">
                <h2
                  id="teachers-heading"
                  className="font-display text-2xl sm:text-3xl uppercase text-white whitespace-nowrap shrink-0"
                >
                  Teachers
                </h2>
                <span className="text-xs text-neutral-400 text-right truncate">
                  {selectedTeacher
                    ? `Placing: ${selectedTeacher.name}`
                    : lockedCount > 0 && !round.isComplete
                      ? `${totalPairs - lockedCount} left to match`
                      : 'Tap or drag a portrait'}
                </span>
              </div>

              <div className={`grid gap-2.5 sm:gap-3 ${teacherGridCols}`}>
                {round.shuffledTeachers.map((teacher) => (
                  <TeacherCard
                    key={teacher.id}
                    teacher={teacher}
                    isSelected={round.selectedTeacherId === teacher.id}
                    isMatched={lockedTeacherIds.has(teacher.id)}
                    isInteractionBlocked={round.isComplete || isResolvingBounce}
                    placedTreeLabel={placedTreeByTeacherId[teacher.id]}
                    pairNumber={pairNumberByTeacherId[teacher.id]}
                    onSelect={handleSelectTeacher}
                    onDragStart={handleDragStart}
                    onDragEnd={handleDragEnd}
                  />
                ))}
              </div>
            </section>

            {/* Christmas Trees Column */}
            <section aria-labelledby="trees-heading" className="lg:col-span-7 space-y-3">
              <div className="flex items-baseline justify-between gap-2">
                <h2
                  id="trees-heading"
                  className="font-display text-2xl sm:text-3xl uppercase text-white whitespace-nowrap shrink-0"
                >
                  Christmas Trees
                </h2>
                <span className="text-xs text-[#FFA956]/85 text-right truncate">
                  {!round.isComplete && pairedCount < totalPairs
                    ? `Pair all ${totalPairs} · Tap zoom to inspect`
                    : 'Tap zoom to inspect ornaments'}
                </span>
              </div>

              <div className={`grid gap-3.5 sm:gap-4 ${treeGridCols}`}>
                {round.shuffledTrees.map((tree) => {
                  const lockedTeacherId = round.lockedMatches[tree.id];
                  const draftTeacherId = round.draftPlacements[tree.id];
                  return (
                    <TreeCard
                      key={tree.id}
                      tree={tree}
                      canAcceptSelection={Boolean(round.selectedTeacherId)}
                      isDragTarget={dragOverTreeId === tree.id}
                      isInteractionBlocked={round.isComplete || isResolvingBounce}
                      matchedTeacher={
                        lockedTeacherId ? teachersById[lockedTeacherId] : undefined
                      }
                      placedTeacher={
                        !lockedTeacherId && draftTeacherId
                          ? teachersById[draftTeacherId]
                          : undefined
                      }
                      bouncingWrong={round.bouncingWrongTrees[tree.id]}
                      pairNumber={pairNumberByTreeId[tree.id]}
                      onSelectTree={handleSelectTree}
                      onInspectTree={handleInspectTree}
                      onRemovePlaced={(id) =>
                        dispatch({ type: 'REMOVE_PLACED', treeId: id })
                      }
                      onDragStartPlaced={handleDragStart}
                      onDragEndPlaced={handleDragEnd}
                      onDragOver={handleDragOverTree}
                      onDragLeave={handleDragLeaveTree}
                      onDrop={handleDropOnTree}
                    />
                  );
                })}
              </div>
            </section>
          </div>
        )}
      </main>

      {/* Reassuring Privacy Footer (Zero Admin/Host Controls Visible to Public Players) */}
      <footer className="relative z-10 border-t border-[rgba(255,215,160,0.1)]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-4 text-xs text-neutral-400">
          <div className="space-y-0.5">
            <div className="font-medium text-neutral-300">
              {gameConfig.seasonTitle || 'Ceroc Christmas Party Game'}
            </div>
            <p className="text-neutral-400 leading-relaxed">
              No accounts or personal data are collected or stored on any server, and no ad or tracking cookies are used.
            </p>
          </div>
        </div>
      </footer>

      {/* Mobile One-Thumb Sticky Placing / Ready-to-Check Prompt (no backdrop-blur for smooth mobile performance) */}
      {selectedTeacher ? (
        <div
          data-testid="mobile-placing-bar"
          className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-[#171215] border-t-2 border-[#D6336C] shadow-[0_-6px_24px_rgba(0,0,0,0.6)] px-4 py-2.5 flex items-center justify-between gap-3"
        >
          <p className="text-xs leading-snug font-semibold text-white">
            Placing: <span className="text-[#FFD180]">{selectedTeacher.name}</span> — tap an open tree or tap again to cancel
          </p>
          <button
            type="button"
            onClick={() => dispatch({ type: 'SELECT_TEACHER', teacherId: null })}
            className="px-3.5 py-2 min-h-[40px] rounded-lg bg-white/10 hover:bg-white/20 text-xs font-semibold text-white shrink-0 cursor-pointer"
          >
            Cancel
          </button>
        </div>
      ) : (
        canCheckMatches && (
          <div
            data-testid="mobile-check-bar"
            className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-[#171215] border-t-2 border-[#F87B03] shadow-[0_-6px_24px_rgba(0,0,0,0.6)] px-4 py-2.5 flex items-center justify-between gap-3"
          >
            <p className="text-xs leading-snug font-semibold text-white">
              All <span className="text-[#FFD180]">{totalPairs} trees</span> paired!
            </p>
            <button
              type="button"
              onClick={handleSubmitCheck}
              disabled={!canCheckMatches}
              className="px-4 py-2 min-h-[40px] rounded-lg bg-[#F87B03] hover:bg-[#FFA956] disabled:opacity-60 text-xs font-bold text-black shrink-0 cursor-pointer"
            >
              Check My Matches
            </button>
          </div>
        )
      )}

      {/* Full-Screen Tree Ornament Lightbox */}
      <TreeLightboxModal
        trees={round.shuffledTrees}
        activeTreeId={inspectedTreeId}
        onSelectTreeId={setInspectedTreeId}
        onClose={handleCloseLightbox}
      />

      {/* Multi-Round Victory Share & Personal Bests Modal */}
      <ResultsModal
        isOpen={isResultsOpen}
        edition={activeEdition}
        round={round}
        personalBests={bestsByEdition[activeEdition]}
        isNewBest={isNewBest}
        onClose={() => setIsResultsOpen(false)}
        onPlayAgain={() => startNewRound(activeEdition, roster)}
        onSwitchEdition={handleSelectEdition}
      />

      {/* Lazy-Loaded Secret-URL-Only Host Gate & Multi-Round Management Modals */}
      <Suspense fallback={null}>
        {isPasscodeOpen && (
          <HostPasscodeModal
            isOpen={isPasscodeOpen}
            onClose={() => setIsPasscodeOpen(false)}
            onUnlock={handlePasscodeUnlock}
          />
        )}
        {isManageOpen && (
          <ManageTeachersModal
            isOpen={isManageOpen}
            gameConfig={gameConfig}
            initialEdition={activeEdition}
            onClose={() => setIsManageOpen(false)}
            onSave={handleSaveGameConfig}
            onLockHost={handleLockHost}
          />
        )}
      </Suspense>
    </div>
  );
}
