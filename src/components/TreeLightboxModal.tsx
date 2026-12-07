import { ChevronLeft, ChevronRight, X, ZoomIn, ZoomOut } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { TreeEntry } from '../game/types';
import { formatFestiveTreeLabel } from '../utils/assetPaths';
import { ResilientImage } from './ResilientImage';

interface TreeLightboxModalProps {
  trees: TreeEntry[];
  activeTreeId: string | null;
  onSelectTreeId: (treeId: string) => void;
  onClose: () => void;
}

export function TreeLightboxModal({
  trees,
  activeTreeId,
  onSelectTreeId,
  onClose,
}: TreeLightboxModalProps) {
  const [zoomed, setZoomed] = useState(false);
  const closeButtonRef = useRef<HTMLButtonElement>(null);

  const activeIndex = activeTreeId
    ? trees.findIndex((t) => t.id === activeTreeId)
    : -1;
  const activeTree = activeIndex >= 0 ? trees[activeIndex] : undefined;

  useEffect(() => {
    setZoomed(false);
  }, [activeTreeId]);

  useEffect(() => {
    if (!activeTree) return;
    const frameId = window.requestAnimationFrame(() => {
      closeButtonRef.current?.focus();
    });

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowLeft' && trees.length > 1) {
        const prevIdx = (activeIndex - 1 + trees.length) % trees.length;
        onSelectTreeId(trees[prevIdx].id);
      } else if (e.key === 'ArrowRight' && trees.length > 1) {
        const nextIdx = (activeIndex + 1) % trees.length;
        onSelectTreeId(trees[nextIdx].id);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.cancelAnimationFrame(frameId);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [activeTree, activeIndex, trees, onSelectTreeId, onClose]);

  if (!activeTree) return null;

  const goPrev = () => {
    if (trees.length <= 1) return;
    const prevIdx = (activeIndex - 1 + trees.length) % trees.length;
    onSelectTreeId(trees[prevIdx].id);
  };

  const goNext = () => {
    if (trees.length <= 1) return;
    const nextIdx = (activeIndex + 1) % trees.length;
    onSelectTreeId(trees[nextIdx].id);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="lightbox-tree-title"
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/92 flex flex-col p-3 sm:p-6"
    >
      {/* Top Toolbar */}
      <div
        onClick={(e) => e.stopPropagation()}
        className="max-w-4xl w-full mx-auto flex items-center justify-between gap-3 pb-3 shrink-0"
      >
        <div className="min-w-0">
          <h2
            id="lightbox-tree-title"
            className="font-display text-2xl sm:text-3xl uppercase leading-none text-white truncate flex items-center gap-1.5"
          >
            <span aria-hidden="true" className="text-[#FFD180] text-base leading-none">
              ✦
            </span>
            <span className="truncate">{formatFestiveTreeLabel(activeTree.label)}</span>
          </h2>
          <p className="text-xs text-neutral-300 mt-0.5 tabular-nums">
            {activeIndex + 1} of {trees.length} · Tap photo to{' '}
            {zoomed ? 'fit screen' : 'zoom in on ornaments'}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setZoomed((z) => !z)}
            aria-pressed={zoomed}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[44px] rounded-lg bg-white/10 hover:bg-white/20 text-xs sm:text-sm font-semibold text-white transition-colors cursor-pointer whitespace-nowrap"
          >
            {zoomed ? (
              <>
                <ZoomOut className="w-4 h-4 text-[#FFA956]" aria-hidden="true" />
                Fit view
              </>
            ) : (
              <>
                <ZoomIn className="w-4 h-4 text-[#FFA956]" aria-hidden="true" />
                Zoom 2x
              </>
            )}
          </button>

          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            aria-label="Close tree photo view"
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg bg-white/15 hover:bg-[#D6336C] text-white transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Scrollable/Zoomable Image Stage */}
      <div
        onClick={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
        className="flex-1 min-h-0 max-w-4xl w-full mx-auto relative flex items-center justify-center overflow-auto rounded-2xl bg-[#111115] border border-white/10"
      >
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setZoomed((z) => !z);
          }}
          aria-label={zoomed ? `Zoom out ${activeTree.label}` : `Zoom in on ${activeTree.label}`}
          className={`focus-visible:outline-none ${
            zoomed
              ? 'cursor-zoom-out p-2'
              : 'w-full h-full flex items-center justify-center p-2 cursor-zoom-in'
          }`}
        >
          <ResilientImage
            src={activeTree.photoUrl}
            alt={activeTree.label}
            fallbackLabel={activeTree.label}
            className={
              zoomed
                ? 'w-[180vw] sm:w-[1100px] max-w-none h-auto rounded-xl object-contain'
                : 'max-h-[72vh] supports-[height:100dvh]:max-h-[72dvh] w-auto max-w-full rounded-xl object-contain'
            }
          />
        </button>
      </div>

      {/* Bottom Prev / Next Strip */}
      {trees.length > 1 && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="max-w-4xl w-full mx-auto pt-3 flex items-center justify-between gap-3 shrink-0"
        >
          <button
            type="button"
            onClick={goPrev}
            className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[44px] rounded-lg bg-white/10 hover:bg-white/20 text-xs sm:text-sm font-semibold text-white transition-colors cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" aria-hidden="true" />
            Previous tree
          </button>
          <button
            type="button"
            onClick={goNext}
            className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[44px] rounded-lg bg-white/10 hover:bg-white/20 text-xs sm:text-sm font-semibold text-white transition-colors cursor-pointer"
          >
            Next tree
            <ChevronRight className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  );
}
