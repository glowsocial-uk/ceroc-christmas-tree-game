import { ArrowRight, Check, Eye, RotateCcw, Share2, Trophy, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { GameEditionId, PersonalBests, RoundState } from '../game/types';
import {
  buildShareSummary,
  formatEditionDisplayLabel,
  PUBLIC_GAME_URL,
} from '../utils/shareScore';
import { SparkleBurst } from './AmbientBackdrop';

interface ResultsModalProps {
  isOpen: boolean;
  edition: GameEditionId;
  round: RoundState;
  personalBests: PersonalBests;
  isNewBest: boolean;
  onClose: () => void;
  onPlayAgain: () => void;
  onSwitchEdition: (nextEdition: GameEditionId) => void;
}

export function ResultsModal({
  isOpen,
  edition,
  round,
  personalBests,
  isNewBest,
  onClose,
  onPlayAgain,
  onSwitchEdition,
}: ResultsModalProps) {
  const [shareToast, setShareToast] = useState<string | null>(null);
  const [isSharing, setIsSharing] = useState(false);
  const [showManualCopyBox, setShowManualCopyBox] = useState(false);
  const shareButtonRef = useRef<HTMLButtonElement>(null);
  const manualCopyRef = useRef<HTMLTextAreaElement>(null);
  const shareCooldownRef = useRef<number | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setShareToast(null);
    setIsSharing(false);
    setShowManualCopyBox(false);
    const frameId = window.requestAnimationFrame(() => {
      shareButtonRef.current?.focus();
    });
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => {
      window.cancelAnimationFrame(frameId);
      window.removeEventListener('keydown', handleKey);
    };
  }, [isOpen, onClose]);

  useEffect(() => {
    return () => {
      if (shareCooldownRef.current !== null) {
        window.clearTimeout(shareCooldownRef.current);
      }
    };
  }, []);

  if (!isOpen) return null;

  const shareUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}${window.location.pathname}`
      : PUBLIC_GAME_URL;

  const summary = buildShareSummary(round, shareUrl, edition);
  const otherEdition: GameEditionId = edition === 'round2' ? 'round1' : 'round2';
  const otherEditionLabel = formatEditionDisplayLabel(otherEdition);

  const structuredRows: Array<Array<'locked' | 'missed'>> =
    round.roundHistory.length > 0
      ? round.roundHistory.map((entry) => entry.statuses)
      : [
          round.shuffledTrees.map((tree) =>
            round.lockedMatches[tree.id] ? 'locked' : 'missed',
          ),
        ];

  const handleShare = async () => {
    if (isSharing) return;
    setIsSharing(true);

    const releaseDebounce = () => {
      if (shareCooldownRef.current !== null) {
        window.clearTimeout(shareCooldownRef.current);
      }
      shareCooldownRef.current = window.setTimeout(() => {
        setIsSharing(false);
        shareCooldownRef.current = null;
      }, 450);
    };

    try {
      const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
      const isInAppWebView = /\b(FBAN|FBAV|Instagram|Line|Musical_ly|BytedanceWebview)\b/i.test(ua);
      const canNativeShare =
        !isInAppWebView &&
        typeof navigator !== 'undefined' &&
        typeof navigator.share === 'function';

      if (canNativeShare) {
        try {
          await navigator.share({
            title: `Match The Teacher To Their Christmas Tree (${summary.editionLabel})`,
            text: summary.shareText,
          });
          setShareToast('Score ready to share!');
          return;
        } catch (err) {
          if (err instanceof Error && err.name === 'AbortError') {
            return;
          }
          // Fall through to clipboard fallback when native share is blocked or fails
        }
      }

      let copied = false;
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        try {
          await navigator.clipboard.writeText(summary.shareText);
          copied = true;
        } catch {
          copied = false;
        }
      }

      if (!copied) {
        try {
          const textarea = document.createElement('textarea');
          textarea.value = summary.shareText;
          textarea.setAttribute('readonly', '');
          textarea.style.position = 'fixed';
          textarea.style.opacity = '0';
          document.body.appendChild(textarea);
          textarea.focus();
          textarea.select();
          copied = document.execCommand('copy');
          document.body.removeChild(textarea);
        } catch {
          copied = false;
        }
      }

      if (copied) {
        setShowManualCopyBox(false);
        setShareToast('Copied to clipboard! Paste into WhatsApp or Facebook');
      } else {
        setShowManualCopyBox(true);
        setShareToast('Tap the box below to select & copy your score card');
        window.requestAnimationFrame(() => {
          manualCopyRef.current?.focus();
          manualCopyRef.current?.select();
        });
      }
    } finally {
      releaseDebounce();
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="results-modal-title"
      data-testid="results-modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/88 p-3 sm:p-4 overflow-y-auto overscroll-contain"
    >
      <div
        data-testid="results-modal-card"
        className="relative w-full max-w-md max-h-[88vh] supports-[height:100dvh]:max-h-[88dvh] flex flex-col overflow-hidden rounded-2xl bg-[#171215] border border-[#FFD180]/30 shadow-[0_0_52px_rgba(214,51,108,0.24)]"
      >
        <SparkleBurst variant="finale" />

        {/* Pinned Top Header */}
        <div
          data-testid="results-modal-header"
          className="relative z-10 shrink-0 flex items-start justify-between gap-2.5 px-4 sm:px-6 pt-3.5 pb-3 border-b border-white/10 bg-[#171215]"
        >
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 mb-1">
              <p className="inline-flex items-center gap-1 min-[375px]:gap-1.5 text-[9.5px] min-[375px]:text-[11px] font-bold uppercase tracking-[0.06em] min-[375px]:tracking-[0.11em] text-[#FFD180] whitespace-nowrap">
                <span aria-hidden="true" className="text-[#D6336C]">✦</span>
                Ceroc Christmas · {summary.editionLabel}
                <span aria-hidden="true" className="text-[#F87B03]">✦</span>
              </p>
              {isNewBest && (
                <p className="inline-flex items-center gap-1 text-[10px] min-[375px]:text-[11px] font-bold uppercase tracking-wider text-[#FFA956]">
                  <Trophy className="w-3.5 h-3.5 text-[#F87B03]" aria-hidden="true" />
                  New best
                </p>
              )}
            </div>
            <h2
              id="results-modal-title"
              className="font-display text-3xl sm:text-4xl uppercase leading-none text-white [text-shadow:0_0_18px_rgba(248,123,3,0.3)] tabular-nums"
            >
              All {summary.total} Matched
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close results"
            data-testid="results-close-button"
            className="min-w-[40px] min-h-[40px] sm:min-w-[44px] sm:min-h-[44px] flex items-center justify-center rounded-lg bg-white/5 text-neutral-200 hover:text-white hover:bg-white/15 transition-colors cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        {/* Scrollable Middle Body */}
        <div
          data-testid="results-modal-body"
          className="relative z-10 flex-1 min-h-0 overflow-y-auto overscroll-contain [-webkit-overflow-scrolling:touch] px-4 sm:px-6 py-3.5 space-y-3.5"
        >
          <p className="text-xs sm:text-sm text-neutral-200 leading-relaxed">
            {summary.isFirstTry
              ? `${summary.editionLabel} First-Try Showstopper! Every Ceroc teacher paired cleanly to their Christmas tree in 1 round.`
              : `${summary.editionLabel} complete! You locked in all ${summary.total} pairs in ${summary.roundsTaken} rounds. Merry Christmas from Ceroc!`}
          </p>

          {/* Spoiler-Free Multi-Round Wordle-Style Score Card */}
          <div className="rounded-xl bg-[#100D10] border border-[rgba(255,215,160,0.16)] px-2.5 py-3 sm:p-4 space-y-2 text-center">
            <div className="text-xs font-semibold uppercase tracking-wider text-[#FFD180]">
              {summary.editionLabel} Score Card
            </div>
            <div
              data-testid="share-emoji-grid"
              aria-label={`Solved in ${summary.roundsTaken} ${
                summary.roundsTaken === 1 ? 'round' : 'rounds'
              }`}
              className="flex flex-col items-center gap-1.5 py-0.5"
            >
              {structuredRows.map((statuses, idx) => (
                <div
                  key={`round-row-${idx + 1}`}
                  data-testid={`score-round-row-${idx + 1}`}
                  className="flex items-center justify-center gap-1 sm:gap-1.5 flex-nowrap w-full"
                >
                  <span className="text-[10px] font-semibold text-neutral-500 w-5 text-right shrink-0 tabular-nums">
                    R{idx + 1}
                  </span>
                  <div className="flex items-center justify-center gap-[3px] min-[375px]:gap-1 sm:gap-1.5 flex-nowrap">
                    {statuses.map((status, dotIdx) => (
                      <span
                        key={`round-${idx + 1}-dot-${dotIdx + 1}`}
                        aria-hidden="true"
                        className={`w-3.5 h-3.5 min-[375px]:w-4 min-[375px]:h-4 sm:w-5 sm:h-5 rounded-full shrink-0 ${
                          status === 'locked'
                            ? 'bg-[#4ADE80] shadow-[0_0_6px_rgba(74,222,128,0.35)]'
                            : 'bg-[#F87B03]'
                        }`}
                      />
                    ))}
                  </div>
                </div>
              ))}
            </div>
            <div
              data-testid="results-rounds-headline"
              className="text-xs sm:text-sm font-semibold text-[#FFA956] tabular-nums"
            >
              {summary.headline}
            </div>
          </div>

          {/* Device Personal Bests (local-only, scoped per edition, zero PII) */}
          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="rounded-lg bg-[#1F181B] border border-white/5 px-1.5 min-[375px]:px-2 py-2.5 min-w-0">
              <div className="text-[9px] min-[375px]:text-[10px] sm:text-[11px] font-semibold uppercase tracking-normal min-[375px]:tracking-wide text-neutral-400 leading-tight">
                Best Run
              </div>
              <div className="font-display text-xl sm:text-2xl text-white tabular-nums mt-0.5">
                {personalBests.bestScoreLabel}
              </div>
            </div>
            <div className="rounded-lg bg-[#1F181B] border border-white/5 px-1.5 min-[375px]:px-2 py-2.5 min-w-0">
              <div className="text-[9px] min-[375px]:text-[10px] sm:text-[11px] font-semibold uppercase tracking-normal min-[375px]:tracking-wide text-neutral-400 leading-tight">
                Played
              </div>
              <div className="font-display text-xl sm:text-2xl text-white tabular-nums mt-0.5">
                {personalBests.roundsPlayed}
              </div>
            </div>
            <div className="rounded-lg bg-[#1F181B] border border-white/5 px-1.5 min-[375px]:px-2 py-2.5 min-w-0">
              <div className="text-[9px] min-[375px]:text-[10px] sm:text-[11px] font-semibold uppercase tracking-normal min-[375px]:tracking-wide text-neutral-400 leading-tight">
                First-Try Wins
              </div>
              <div className="font-display text-xl sm:text-2xl text-[#FFD180] tabular-nums mt-0.5">
                {personalBests.firstTryWins}
              </div>
            </div>
          </div>
        </div>

        {/* Pinned Bottom Action Footer */}
        <div
          data-testid="results-modal-footer"
          className="relative z-10 shrink-0 px-4 sm:px-6 pt-3 pb-3.5 border-t border-white/10 bg-[#140F12] space-y-2"
        >
          <button
            ref={shareButtonRef}
            type="button"
            onClick={handleShare}
            disabled={isSharing}
            data-testid="share-score-button"
            className="w-full min-h-[44px] px-5 py-2 rounded-xl bg-[#D6336C] hover:bg-[#b82759] disabled:opacity-60 disabled:cursor-wait text-white text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            <Share2 className="w-4 h-4" aria-hidden="true" />
            {isSharing ? 'Sharing…' : 'Share score'}
          </button>

          {showManualCopyBox && (
            <textarea
              ref={manualCopyRef}
              readOnly
              rows={3}
              value={summary.shareText}
              onClick={(e) => e.currentTarget.select()}
              aria-label="Copy your score card text"
              data-testid="share-fallback-textbox"
              className="w-full rounded-lg bg-[#0E0B0D] border border-[#F87B03]/50 p-2 text-xs text-neutral-100 select-all focus:outline-none focus:border-[#FFD180]"
            />
          )}

          {shareToast && (
            <div
              role="status"
              data-testid="share-toast"
              className="rounded-lg bg-[#1D2A1F] border border-[#F87B03]/50 px-3 py-1.5 text-xs font-semibold text-white flex items-center justify-center gap-1.5 text-center"
            >
              <Check className="w-3.5 h-3.5 text-[#FFA956] shrink-0" aria-hidden="true" />
              <span>{shareToast}</span>
            </div>
          )}

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={onClose}
              data-testid="view-board-button"
              className="min-h-[42px] px-3 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-xs sm:text-sm font-semibold text-white inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
            >
              <Eye className="w-4 h-4" aria-hidden="true" />
              View board
            </button>
            <button
              type="button"
              onClick={onPlayAgain}
              data-start="true"
              data-testid="play-again-modal-button"
              className="min-h-[42px] px-3 py-2 rounded-xl bg-[#F87B03] hover:bg-[#FFA956] text-xs sm:text-sm font-bold text-black inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" aria-hidden="true" />
              Play again
            </button>
          </div>

          <button
            type="button"
            onClick={() => onSwitchEdition(otherEdition)}
            data-testid="switch-edition-modal-button"
            className="w-full min-h-[40px] px-4 py-1.5 rounded-xl bg-[#1E171B] hover:bg-[#291F24] border border-[#FFD180]/30 text-xs sm:text-sm font-semibold text-[#FFD180] inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
          >
            <span>Play {otherEditionLabel}</span>
            <ArrowRight className="w-3.5 h-3.5 text-[#F87B03]" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
}
