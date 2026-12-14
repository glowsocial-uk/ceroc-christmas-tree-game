import { FileText, Sparkles, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { GameEditionId, TeacherEntry } from '../game/types';
import {
  applyBulkCluesToTeachers,
  parseBulkCluesText,
} from '../utils/bulkRosterImport';
import { formatEditionDisplayLabel } from '../utils/shareScore';

interface BulkCluesModalProps {
  isOpen: boolean;
  edition: GameEditionId;
  teachers: TeacherEntry[];
  onClose: () => void;
  onApplyClues: (
    updatedTeachers: TeacherEntry[],
    matchedCount: number,
    unmatchedNames: string[],
  ) => void;
}

export function BulkCluesModal({
  isOpen,
  edition,
  teachers,
  onClose,
  onApplyClues,
}: BulkCluesModalProps) {
  const [rawText, setRawText] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setRawText('');
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKey, true);
    return () => window.removeEventListener('keydown', handleKey, true);
  }, [isOpen, onClose]);

  const preview = useMemo(() => {
    const parsedLines = parseBulkCluesText(rawText);
    const result = applyBulkCluesToTeachers(teachers, rawText);
    return {
      parsedCount: parsedLines.length,
      ...result,
    };
  }, [teachers, rawText]);

  if (!isOpen) return null;

  const editionLabel = formatEditionDisplayLabel(edition);

  const handleApply = () => {
    if (preview.parsedCount === 0) return;
    onApplyClues(
      preview.updatedTeachers,
      preview.matchedCount,
      preview.unmatchedNames,
    );
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="bulk-clues-modal-title"
      data-testid="bulk-clues-modal"
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/80 p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-xl rounded-2xl bg-[#161318] border border-[#F87B03]/45 shadow-[0_24px_80px_rgba(0,0,0,0.8)] overflow-hidden flex flex-col max-h-[88dvh]">
        <div className="shrink-0 px-5 py-4 border-b border-white/10 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <FileText className="w-5 h-5 text-[#F87B03]" aria-hidden="true" />
            <div>
              <h3
                id="bulk-clues-modal-title"
                className="font-display text-2xl uppercase leading-none text-white"
              >
                Bulk Paste Clues · {editionLabel}
              </h3>
              <p className="text-xs text-neutral-300 mt-0.5">
                Auto-fill unlocked festive tree clues across matching teachers in one go.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close bulk clues helper"
            className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg text-neutral-300 hover:text-white hover:bg-white/10 cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4 space-y-3.5">
          <div>
            <label
              htmlFor="bulk-clues-textarea"
              className="block text-xs font-semibold text-neutral-200 mb-1.5"
            >
              Paste one teacher per line (<code className="text-[#FFD180]">Teacher Name: Tree description</code>)
            </label>
            <textarea
              id="bulk-clues-textarea"
              data-testid="bulk-clues-textarea"
              rows={7}
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
              placeholder={`Dan Akers: Topped with a giant silver disco ball star!\nGreg & Lynn: White frost branches and warm amber lights.\nLyndsey: Pink baubles inspired by Ceroc freestyle nights.`}
              className="w-full p-3 rounded-xl bg-[#0D0B10] border border-white/15 text-xs sm:text-sm text-white placeholder:text-neutral-500 focus:outline-none focus:border-[#F87B03] leading-relaxed"
            />
          </div>

          <div className="rounded-lg bg-[#1F171A] border border-white/10 px-3.5 py-2.5 text-xs space-y-1">
            {preview.parsedCount === 0 ? (
              <p className="text-neutral-400">
                Active teachers in {editionLabel}:{' '}
                <span className="text-neutral-200 font-medium">
                  {teachers.map((t) => t.name || 'Unnamed').join(', ')}
                </span>
              </p>
            ) : (
              <>
                <p className="text-[#FFD180] font-semibold flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-[#F87B03]" aria-hidden="true" />
                  Ready to match {preview.matchedCount} of {preview.parsedCount} pasted{' '}
                  {preview.parsedCount === 1 ? 'clue' : 'clues'} in {editionLabel}
                </p>
                {preview.unmatchedNames.length > 0 && (
                  <p className="text-[#FF8BB4]">
                    Unmatched names: {preview.unmatchedNames.join(', ')}
                  </p>
                )}
              </>
            )}
          </div>
        </div>

        <div className="shrink-0 px-5 py-3.5 border-t border-white/10 bg-[#100F13] flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 min-h-[40px] rounded-lg bg-white/10 hover:bg-white/15 text-xs sm:text-sm font-semibold text-white cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleApply}
            disabled={preview.matchedCount === 0}
            data-testid="apply-bulk-clues-btn"
            className="px-4 py-2 min-h-[40px] rounded-lg bg-[#F87B03] hover:bg-[#FFA956] disabled:opacity-50 disabled:cursor-not-allowed text-xs sm:text-sm font-bold text-black cursor-pointer"
          >
            Apply Clues ({preview.matchedCount})
          </button>
        </div>
      </div>
    </div>
  );
}
