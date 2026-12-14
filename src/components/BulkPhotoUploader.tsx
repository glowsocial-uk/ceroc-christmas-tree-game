import {
  ChevronDown,
  ChevronUp,
  FileText,
  ImagePlus,
  Loader2,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
} from 'react';
import { GameEditionId, TeacherEntry, TreeEntry } from '../game/types';
import {
  classifyUploadFilename,
  type StagedBulkItem,
} from '../utils/bulkRosterImport';
import { processImageFile } from '../utils/imageProcessor';
import { formatEditionDisplayLabel } from '../utils/shareScore';
import { ResilientImage } from './ResilientImage';

const ACCEPTED_PHOTO_TYPES =
  '.jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp';

interface BulkPhotoUploaderProps {
  edition: GameEditionId;
  placeholderCount: number;
  replacePlaceholders: boolean;
  onChangeReplacePlaceholders: (checked: boolean) => void;
  updateExistingByName: boolean;
  onChangeUpdateExistingByName: (checked: boolean) => void;
  onRemoveAllPlaceholders: () => void;
  onOpenBulkClues: () => void;
  stagedPortraits: StagedBulkItem[];
  stagedTrees: StagedBulkItem[];
  onApplyMixedBatch: (items: StagedBulkItem[]) => void;
  onAddStagedItems: (items: StagedBulkItem[]) => void;
  onRemoveStagedItem: (kind: 'portrait' | 'tree', id: string) => void;
  onClearStagingTray: () => void;
  onSnapTrayPair: (portraitId: string, treeId: string) => string | null;
  quickPairedTeachers: Array<{ teacher: TeacherEntry; tree?: TreeEntry }>;
  onUpdateTeacherField: (
    teacherId: string,
    field: 'name' | 'funFact',
    value: string,
  ) => void;
  disabled?: boolean;
  onStatusMessage: (msg: string) => void;
  onErrorMessage: (msg: string) => void;
}

export function BulkPhotoUploader({
  edition,
  placeholderCount,
  replacePlaceholders,
  onChangeReplacePlaceholders,
  updateExistingByName,
  onChangeUpdateExistingByName,
  onRemoveAllPlaceholders,
  onOpenBulkClues,
  stagedPortraits,
  stagedTrees,
  onApplyMixedBatch,
  onAddStagedItems,
  onRemoveStagedItem,
  onClearStagingTray,
  onSnapTrayPair,
  quickPairedTeachers,
  onUpdateTeacherField,
  disabled = false,
  onStatusMessage,
  onErrorMessage,
}: BulkPhotoUploaderProps) {
  const [isExpanded, setIsExpanded] = useState(true);
  const [isOptimizing, setIsOptimizing] = useState(false);
  const [optimizeProgress, setOptimizeProgress] = useState<string | null>(null);
  const [dragZoneOver, setDragZoneOver] = useState<'mixed' | 'portraits' | 'trees' | null>(
    null,
  );

  // Click-to-pair selection inside Unpaired Staging Tray (supports either portrait or tree first)
  const [selectedPortraitId, setSelectedPortraitId] = useState<string | null>(null);
  const [selectedTreeId, setSelectedTreeId] = useState<string | null>(null);
  const [draggingTrayItem, setDraggingTrayItem] = useState<{
    kind: 'portrait' | 'tree';
    id: string;
  } | null>(null);
  const [trayDropTargetId, setTrayDropTargetId] = useState<string | null>(null);
  const [focusTeacherId, setFocusTeacherId] = useState<string | null>(null);

  const quickInputRefs = useRef<Record<string, HTMLInputElement | null>>({});

  const editionLabel = formatEditionDisplayLabel(edition);
  const totalStaged = stagedPortraits.length + stagedTrees.length;

  const processBatchFiles = async (
    files: FileList | File[],
    mode: 'mixed' | 'portrait' | 'tree',
  ) => {
    const fileArray = Array.from(files).filter((f) => {
      if (f.type && /^image\/(jpeg|jpg|png|webp)$/i.test(f.type)) return true;
      return /\.(jpg|jpeg|png|webp)$/i.test(f.name);
    });

    if (fileArray.length === 0) {
      onErrorMessage('No supported .jpg, .png, or .webp image files were found.');
      return;
    }

    setIsExpanded(true);
    setIsOptimizing(true);
    setOptimizeProgress(
      `Optimizing photos & stripping EXIF location data (0 of ${fileArray.length})…`,
    );

    const processedItems: StagedBulkItem[] = [];
    let failedCount = 0;

    for (let i = 0; i < fileArray.length; i++) {
      const file = fileArray[i];
      setOptimizeProgress(
        `Optimizing photos & stripping EXIF (${i + 1} of ${fileArray.length})…`,
      );
      try {
        const classified = classifyUploadFilename(file.name);
        const role: 'portrait' | 'tree' =
          mode === 'mixed' ? classified.kind : mode;

        const optimized = await processImageFile(file, { role });
        processedItems.push({
          id: `staged-${Date.now().toString(36)}-${i}-${Math.random().toString(36).slice(2, 6)}`,
          kind: role,
          dataUrl: optimized.dataUrl,
          suggestedName:
            mode === 'tree'
              ? ''
              : mode === 'portrait' && !classified.isGenericFilename
                ? classified.displayName
                : mode === 'mixed' && !classified.isGenericFilename
                  ? classified.displayName
                  : '',
          originalFilename: file.name,
          bytes: optimized.bytes,
          width: optimized.width,
          height: optimized.height,
        });
      } catch {
        failedCount += 1;
      }
    }

    setIsOptimizing(false);
    setOptimizeProgress(null);

    if (processedItems.length === 0) {
      onErrorMessage('Could not read the selected photo files. Try .jpg, .png, or .webp.');
      return;
    }

    if (mode === 'mixed') {
      onApplyMixedBatch(processedItems);
    } else {
      onAddStagedItems(processedItems);
      const label = mode === 'portrait' ? 'portraits' : 'tree photos';
      onStatusMessage(
        `${editionLabel}: optimized ${processedItems.length} ${label} (EXIF stripped) and placed into the Unpaired Staging Tray.${
          failedCount > 0 ? ` (${failedCount} skipped)` : ''
        }`,
      );
    }
  };

  const handleInputChange = (
    mode: 'mixed' | 'portrait' | 'tree',
    e: ChangeEvent<HTMLInputElement>,
  ) => {
    const files = e.target.files;
    if (files && files.length > 0) {
      void processBatchFiles(files, mode);
    }
    e.target.value = '';
  };

  const handleDropZone = (
    mode: 'mixed' | 'portrait' | 'tree',
    e: DragEvent<HTMLElement>,
  ) => {
    e.preventDefault();
    e.stopPropagation();
    setDragZoneOver(null);
    if (disabled || isOptimizing) return;
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      void processBatchFiles(e.dataTransfer.files, mode);
    }
  };

  const completeSnap = (portraitId: string, treeId: string) => {
    const newTeacherId = onSnapTrayPair(portraitId, treeId);
    setSelectedPortraitId(null);
    setSelectedTreeId(null);
    setDraggingTrayItem(null);
    setTrayDropTargetId(null);
    if (newTeacherId) {
      setFocusTeacherId(newTeacherId);
      window.requestAnimationFrame(() => {
        quickInputRefs.current[newTeacherId]?.focus();
      });
    }
  };

  const handleClickStagedPortrait = (portraitId: string) => {
    if (disabled) return;
    if (selectedTreeId) {
      completeSnap(portraitId, selectedTreeId);
      return;
    }
    setSelectedPortraitId((prev) => (prev === portraitId ? null : portraitId));
  };

  const handleClickStagedTree = (treeId: string) => {
    if (disabled) return;
    if (selectedPortraitId) {
      completeSnap(selectedPortraitId, treeId);
      return;
    }
    setSelectedTreeId((prev) => (prev === treeId ? null : treeId));
  };

  return (
    <section
      aria-label="Bulk Upload Photos Workspace"
      data-testid="bulk-upload-workspace"
      className="rounded-xl bg-[#191318] border border-[#F87B03]/35 overflow-hidden"
    >
      {/* Header Strip */}
      <div className="px-4 py-3 bg-[#20161B] border-b border-white/10 flex flex-wrap items-center justify-between gap-2.5">
        <button
          type="button"
          onClick={() => setIsExpanded((prev) => !prev)}
          aria-expanded={isExpanded}
          data-testid="toggle-bulk-upload-btn"
          className="inline-flex items-center gap-2 text-left cursor-pointer group"
        >
          <Sparkles className="w-4 h-4 text-[#F87B03] shrink-0" aria-hidden="true" />
          <span className="font-display text-xl sm:text-2xl uppercase text-white tracking-wide group-hover:text-[#FFD180] transition-colors">
            Bulk Upload Photos · {editionLabel}
          </span>
          {totalStaged > 0 && (
            <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-[#D6336C] text-white">
              {totalStaged} staged
            </span>
          )}
          {isExpanded ? (
            <ChevronUp className="w-4 h-4 text-neutral-400" aria-hidden="true" />
          ) : (
            <ChevronDown className="w-4 h-4 text-neutral-400" aria-hidden="true" />
          )}
        </button>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onOpenBulkClues}
            disabled={disabled}
            data-testid="bulk-paste-clues-btn"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] rounded-lg bg-white/10 hover:bg-white/15 text-xs font-semibold text-[#FFD180] transition-colors cursor-pointer disabled:opacity-40 whitespace-nowrap"
          >
            <FileText className="w-3.5 h-3.5" aria-hidden="true" />
            Bulk Paste Clues / Descriptions
          </button>

          {placeholderCount > 0 && (
            <button
              type="button"
              onClick={onRemoveAllPlaceholders}
              disabled={disabled}
              data-testid="remove-placeholders-btn"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] rounded-lg bg-[#D6336C]/20 hover:bg-[#D6336C]/35 border border-[#D6336C]/60 text-xs font-semibold text-[#FFD5E4] transition-colors cursor-pointer disabled:opacity-40 whitespace-nowrap"
            >
              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
              Remove All Placeholders ({placeholderCount})
            </button>
          )}
        </div>
      </div>

      {isExpanded && (
        <div className="p-4 space-y-4">
          {/* Smart Replace Starter Placeholders Banner */}
          {placeholderCount > 0 && (
            <div className="rounded-lg bg-[#241815] border border-[#F87B03]/45 px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <label className="inline-flex items-center gap-2.5 text-xs font-semibold text-white cursor-pointer">
                <input
                  type="checkbox"
                  checked={replacePlaceholders}
                  onChange={(e) => onChangeReplacePlaceholders(e.target.checked)}
                  data-testid="replace-placeholders-checkbox"
                  className="w-4 h-4 accent-[#F87B03] rounded cursor-pointer shrink-0"
                />
                <span>
                  Replace starter placeholder pairs with uploaded pairs{' '}
                  <span className="text-[#FFA956]">
                    ({placeholderCount} starter placeholder{' '}
                    {placeholderCount === 1 ? 'pair' : 'pairs'} active)
                  </span>
                </span>
              </label>
              <span className="text-[11px] text-neutral-300">
                Uncheck to append alongside existing placeholders
              </span>
            </div>
          )}

          {/* Live Browser Photo Optimization & EXIF-Strip Progress */}
          {isOptimizing && optimizeProgress && (
            <div
              role="status"
              data-testid="bulk-optimize-status"
              className="rounded-lg bg-[#141A15] border border-[#F87B03]/55 px-3.5 py-2.5 flex items-center gap-2.5 text-xs font-semibold text-[#FFD180]"
            >
              <Loader2 className="w-4 h-4 animate-spin text-[#F87B03] shrink-0" aria-hidden="true" />
              <span>{optimizeProgress}</span>
            </div>
          )}

          {/* Mode A + Mode B Dual Dropzones */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5">
            {/* Mode A — Smart Auto-Pair Dropzone */}
            <div className="lg:col-span-6 flex flex-col gap-2">
              <label
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragZoneOver('mixed');
                }}
                onDragLeave={() => setDragZoneOver(null)}
                onDrop={(e) => handleDropZone('mixed', e)}
                data-testid="bulk-mode-a-dropzone"
                className={`flex-1 flex flex-col justify-between gap-2 rounded-xl border-2 border-dashed p-4 cursor-pointer transition-colors ${
                  dragZoneOver === 'mixed'
                    ? 'border-[#F87B03] bg-[#F87B03]/15'
                    : 'border-[#F87B03]/50 bg-[#120F14] hover:border-[#FFA956] hover:bg-[#18131A]'
                }`}
              >
                <div className="flex items-start gap-3">
                  <div className="w-9 h-9 rounded-lg bg-[#F87B03]/20 border border-[#F87B03]/45 flex items-center justify-center shrink-0">
                    <Sparkles className="w-4 h-4 text-[#FFA956]" aria-hidden="true" />
                  </div>
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-xs font-bold uppercase tracking-wider text-[#FFA956]">
                        Mode A · Smart Auto-Pair
                      </span>
                    </div>
                    <p className="text-sm font-bold text-white leading-snug">
                      Drop Mixed Named Files (10–30+ photos at once)
                    </p>
                    <p className="text-[11px] text-neutral-300 leading-relaxed">
                      Pairs matching names automatically (e.g.{' '}
                      <span className="text-white">Dan Akers.jpg</span> +{' '}
                      <span className="text-white">Dan Akers Tree.jpg</span>,{' '}
                      <span className="text-white">Greg &amp; Lynn Tree.jpg</span>). Any unmatched photos go straight to the tray below.
                    </p>
                  </div>
                </div>
                <div className="flex items-center justify-between gap-2 pt-1 text-xs font-semibold text-[#FFD180]">
                  <span>Supports .jpg, .png, .webp · Strips EXIF/GPS automatically</span>
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#F87B03] text-black font-bold shrink-0">
                    <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                    Choose files
                  </span>
                </div>
                <input
                  type="file"
                  multiple
                  accept={ACCEPTED_PHOTO_TYPES}
                  disabled={disabled || isOptimizing}
                  onChange={(e) => handleInputChange('mixed', e)}
                  data-testid="bulk-mode-a-input"
                  className="sr-only"
                />
              </label>

              <label className="inline-flex items-center gap-2 text-[11px] font-medium text-neutral-300 cursor-pointer px-1">
                <input
                  type="checkbox"
                  checked={updateExistingByName}
                  onChange={(e) => onChangeUpdateExistingByName(e.target.checked)}
                  data-testid="update-existing-by-name-checkbox"
                  className="w-3.5 h-3.5 accent-[#D6336C] rounded cursor-pointer"
                />
                <span>
                  Update matching existing teachers&rsquo; photos instead of creating duplicate rows
                </span>
              </label>
            </div>

            {/* Mode B — Split Bulk Dropzones (For Raw WhatsApp Filenames) */}
            <div className="lg:col-span-6 flex flex-col gap-2">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 flex-1">
                <label
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragZoneOver('portraits');
                  }}
                  onDragLeave={() => setDragZoneOver(null)}
                  onDrop={(e) => handleDropZone('portrait', e)}
                  data-testid="bulk-portraits-dropzone"
                  className={`flex flex-col justify-between gap-2 rounded-xl border-2 border-dashed p-3.5 cursor-pointer transition-colors ${
                    dragZoneOver === 'portraits'
                      ? 'border-[#D6336C] bg-[#D6336C]/15'
                      : 'border-[#D6336C]/50 bg-[#120F14] hover:border-[#D6336C] hover:bg-[#191218]'
                  }`}
                >
                  <div className="space-y-1">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-[#FF8BB4]">
                      Mode B · Raw Files
                    </span>
                    <p className="text-sm font-bold text-white leading-snug">
                      Bulk Drop Teacher Portraits
                    </p>
                    <p className="text-[11px] text-neutral-300 leading-relaxed">
                      For WhatsApp / IMG filenames. Resized to max 900px, EXIF-free.
                    </p>
                  </div>
                  <span className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-md bg-[#D6336C] text-white text-xs font-bold">
                    <ImagePlus className="w-3.5 h-3.5" aria-hidden="true" />
                    Drop Portraits
                  </span>
                  <input
                    type="file"
                    multiple
                    accept={ACCEPTED_PHOTO_TYPES}
                    disabled={disabled || isOptimizing}
                    onChange={(e) => handleInputChange('portrait', e)}
                    data-testid="bulk-portraits-input"
                    className="sr-only"
                  />
                </label>

                <label
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragZoneOver('trees');
                  }}
                  onDragLeave={() => setDragZoneOver(null)}
                  onDrop={(e) => handleDropZone('tree', e)}
                  data-testid="bulk-trees-dropzone"
                  className={`flex flex-col justify-between gap-2 rounded-xl border-2 border-dashed p-3.5 cursor-pointer transition-colors ${
                    dragZoneOver === 'trees'
                      ? 'border-[#F87B03] bg-[#F87B03]/15'
                      : 'border-white/25 bg-[#120F14] hover:border-[#FFA956] hover:bg-[#18131A]'
                  }`}
                >
                  <div className="space-y-1">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-[#FFD180]">
                      Mode B · Raw Files
                    </span>
                    <p className="text-sm font-bold text-white leading-snug">
                      Bulk Drop Tree Photos
                    </p>
                    <p className="text-[11px] text-neutral-300 leading-relaxed">
                      For WhatsApp / IMG filenames. Resized to max 1200px, EXIF-free.
                    </p>
                  </div>
                  <span className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-md bg-white/15 hover:bg-white/20 text-white text-xs font-bold">
                    <ImagePlus className="w-3.5 h-3.5" aria-hidden="true" />
                    Drop Tree Photos
                  </span>
                  <input
                    type="file"
                    multiple
                    accept={ACCEPTED_PHOTO_TYPES}
                    disabled={disabled || isOptimizing}
                    onChange={(e) => handleInputChange('tree', e)}
                    data-testid="bulk-trees-input"
                    className="sr-only"
                  />
                </label>
              </div>
              <p className="text-[11px] text-neutral-400 px-1">
                Tip: Mix &amp; match anytime — drop raw WhatsApp images here, then click portrait &rarr; tree below to pair in seconds.
              </p>
            </div>
          </div>

          {/* Unpaired Staging Tray (Portraits left, Trees right) */}
          {totalStaged > 0 && (
            <div
              data-testid="unpaired-staging-tray"
              className="rounded-xl bg-[#110E13] border border-white/15 p-3.5 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-2.5">
                <div>
                  <h4 className="font-display text-lg uppercase text-[#FFD180] leading-none">
                    Unpaired Staging Tray ({stagedPortraits.length}{' '}
                    {stagedPortraits.length === 1 ? 'portrait' : 'portraits'} ·{' '}
                    {stagedTrees.length}{' '}
                    {stagedTrees.length === 1 ? 'tree' : 'trees'})
                  </h4>
                  <p className="text-xs text-neutral-300 mt-1">
                    {selectedPortraitId
                      ? 'Portrait selected — now click a Christmas tree on the right to snap them together!'
                      : selectedTreeId
                        ? 'Tree selected — now click a teacher portrait on the left to snap them together!'
                        : 'Click a portrait then click a tree (or drag one onto the other) to snap them into a pair row.'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedPortraitId(null);
                    setSelectedTreeId(null);
                    onClearStagingTray();
                  }}
                  className="px-2.5 py-1.5 rounded-md bg-white/5 hover:bg-white/10 text-xs font-semibold text-neutral-300 hover:text-white cursor-pointer"
                >
                  Clear tray
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Left Column: Staged Portraits */}
                <div className="space-y-2">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-[#FF8BB4]">
                    Unpaired Portraits ({stagedPortraits.length})
                  </div>
                  {stagedPortraits.length === 0 ? (
                    <div className="rounded-lg border border-dashed border-white/10 p-4 text-center text-xs text-neutral-400">
                      All staged portraits paired! Drop more portraits above if needed.
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                      {stagedPortraits.map((portrait) => {
                        const isSelected = selectedPortraitId === portrait.id;
                        const isDropHover =
                          trayDropTargetId === portrait.id &&
                          draggingTrayItem?.kind === 'tree';

                        return (
                          <div
                            key={portrait.id}
                            draggable={!disabled}
                            onDragStart={(e) => {
                              e.dataTransfer.setData(
                                'text/plain',
                                `portrait:${portrait.id}`,
                              );
                              setDraggingTrayItem({ kind: 'portrait', id: portrait.id });
                            }}
                            onDragEnd={() => {
                              setDraggingTrayItem(null);
                              setTrayDropTargetId(null);
                            }}
                            onDragOver={(e) => {
                              if (draggingTrayItem?.kind === 'tree') {
                                e.preventDefault();
                                setTrayDropTargetId(portrait.id);
                              }
                            }}
                            onDragLeave={() => {
                              if (trayDropTargetId === portrait.id) {
                                setTrayDropTargetId(null);
                              }
                            }}
                            onDrop={(e) => {
                              e.preventDefault();
                              const payload = e.dataTransfer.getData('text/plain');
                              const treeId = payload.startsWith('tree:')
                                ? payload.slice(5)
                                : draggingTrayItem?.kind === 'tree'
                                  ? draggingTrayItem.id
                                  : null;
                              if (treeId) {
                                completeSnap(portrait.id, treeId);
                              }
                            }}
                            className={`relative rounded-lg overflow-hidden border transition-all ${
                              isSelected
                                ? 'border-[#D6336C] ring-2 ring-[#D6336C] bg-[#24141B]'
                                : isDropHover
                                  ? 'border-[#F87B03] ring-2 ring-[#F87B03] bg-[#231914]'
                                  : 'border-white/15 bg-[#19151B] hover:border-[#FFA956]/70'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => handleClickStagedPortrait(portrait.id)}
                              data-testid={`staged-portrait-${portrait.id}`}
                              aria-pressed={isSelected}
                              aria-label={
                                portrait.suggestedName
                                  ? `Select portrait ${portrait.suggestedName}`
                                  : `Select portrait ${portrait.originalFilename}`
                              }
                              className="w-full text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F87B03]"
                            >
                              <div className="w-full aspect-[4/4.2] bg-black overflow-hidden">
                                <ResilientImage
                                  src={portrait.dataUrl}
                                  alt={portrait.suggestedName || portrait.originalFilename}
                                  fallbackLabel="Portrait"
                                  className="w-full h-full object-cover object-top"
                                />
                              </div>
                              <div className="px-2 py-1.5 space-y-0.5">
                                <span className="block text-[11px] font-bold text-white truncate">
                                  {portrait.suggestedName || 'Unnamed Portrait'}
                                </span>
                                <span className="block text-[10px] text-neutral-400 truncate">
                                  {portrait.originalFilename}
                                </span>
                              </div>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                if (selectedPortraitId === portrait.id) {
                                  setSelectedPortraitId(null);
                                }
                                onRemoveStagedItem('portrait', portrait.id);
                              }}
                              aria-label={`Discard ${portrait.originalFilename}`}
                              className="absolute top-1 right-1 w-6 h-6 rounded-full bg-black/75 hover:bg-[#D6336C] text-white flex items-center justify-center cursor-pointer"
                            >
                              <X className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Right Column: Staged Trees */}
                <div className="space-y-2">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-[#FFD180]">
                    Unpaired Tree Photos ({stagedTrees.length})
                  </div>
                  {stagedTrees.length === 0 ? (
                    <div className="rounded-lg border border-dashed border-white/10 p-4 text-center text-xs text-neutral-400">
                      All staged tree photos paired! Drop more tree photos above if needed.
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                      {stagedTrees.map((tree) => {
                        const isSelected = selectedTreeId === tree.id;
                        const isDropHover =
                          trayDropTargetId === tree.id &&
                          draggingTrayItem?.kind === 'portrait';

                        return (
                          <div
                            key={tree.id}
                            draggable={!disabled}
                            onDragStart={(e) => {
                              e.dataTransfer.setData('text/plain', `tree:${tree.id}`);
                              setDraggingTrayItem({ kind: 'tree', id: tree.id });
                            }}
                            onDragEnd={() => {
                              setDraggingTrayItem(null);
                              setTrayDropTargetId(null);
                            }}
                            onDragOver={(e) => {
                              if (draggingTrayItem?.kind === 'portrait') {
                                e.preventDefault();
                                setTrayDropTargetId(tree.id);
                              }
                            }}
                            onDragLeave={() => {
                              if (trayDropTargetId === tree.id) {
                                setTrayDropTargetId(null);
                              }
                            }}
                            onDrop={(e) => {
                              e.preventDefault();
                              const payload = e.dataTransfer.getData('text/plain');
                              const portraitId = payload.startsWith('portrait:')
                                ? payload.slice(9)
                                : draggingTrayItem?.kind === 'portrait'
                                  ? draggingTrayItem.id
                                  : null;
                              if (portraitId) {
                                completeSnap(portraitId, tree.id);
                              }
                            }}
                            className={`relative rounded-lg overflow-hidden border transition-all ${
                              isSelected
                                ? 'border-[#F87B03] ring-2 ring-[#F87B03] bg-[#241A13]'
                                : isDropHover
                                  ? 'border-[#D6336C] ring-2 ring-[#D6336C] bg-[#24141B]'
                                  : 'border-white/15 bg-[#19151B] hover:border-[#F87B03]/70'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => handleClickStagedTree(tree.id)}
                              data-testid={`staged-tree-${tree.id}`}
                              aria-pressed={isSelected}
                              aria-label={`Select tree ${tree.originalFilename}`}
                              className="w-full text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F87B03]"
                            >
                              <div className="w-full aspect-[4/4.2] bg-black overflow-hidden">
                                <ResilientImage
                                  src={tree.dataUrl}
                                  alt={tree.originalFilename}
                                  fallbackLabel="Tree"
                                  className="w-full h-full object-cover object-center"
                                />
                              </div>
                              <div className="px-2 py-1.5 space-y-0.5">
                                <span className="block text-[11px] font-bold text-[#FFD180] truncate">
                                  {selectedPortraitId ? 'Click to pair!' : 'Tree Photo'}
                                </span>
                                <span className="block text-[10px] text-neutral-400 truncate">
                                  {tree.originalFilename}
                                </span>
                              </div>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                if (selectedTreeId === tree.id) {
                                  setSelectedTreeId(null);
                                }
                                onRemoveStagedItem('tree', tree.id);
                              }}
                              aria-label={`Discard ${tree.originalFilename}`}
                              className="absolute top-1 right-1 w-6 h-6 rounded-full bg-black/75 hover:bg-[#D6336C] text-white flex items-center justify-center cursor-pointer"
                            >
                              <X className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Newly Snapped Pairs Inline Name Entry Strip (Zero scroll friction while pairing WhatsApp photos) */}
          {quickPairedTeachers.length > 0 && (
            <div
              data-testid="quick-paired-strip"
              className="rounded-xl bg-[#131D16] border border-[#22C55E]/40 p-3.5 space-y-2.5"
            >
              <div className="text-xs font-bold uppercase tracking-wider text-[#4ADE80]">
                Snapped Pairs Ready to Name ({quickPairedTeachers.length})
              </div>
              <div className="space-y-2">
                {quickPairedTeachers.map(({ teacher, tree }) => (
                  <div
                    key={teacher.id}
                    className={`rounded-lg bg-[#101613] border p-2.5 flex flex-col sm:flex-row sm:items-center gap-2.5 ${
                      focusTeacherId === teacher.id
                        ? 'border-[#F87B03]'
                        : 'border-white/10'
                    }`}
                  >
                    <div className="flex items-center gap-2 shrink-0">
                      <div className="w-11 h-12 rounded-md overflow-hidden bg-black border border-white/15">
                        <ResilientImage
                          src={teacher.photoUrl}
                          alt={teacher.name || 'Teacher portrait'}
                          fallbackLabel="Portrait"
                          className="w-full h-full object-cover object-top"
                        />
                      </div>
                      <div className="w-11 h-12 rounded-md overflow-hidden bg-black border border-white/15">
                        {tree && (
                          <ResilientImage
                            src={tree.photoUrl}
                            alt={tree.label}
                            fallbackLabel={tree.label}
                            className="w-full h-full object-cover object-center"
                          />
                        )}
                      </div>
                    </div>

                    <div className="flex-1 grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <div>
                        <label
                          htmlFor={`quick-name-${teacher.id}`}
                          className="sr-only"
                        >
                          Teacher name for newly snapped pair
                        </label>
                        <input
                          ref={(el) => {
                            quickInputRefs.current[teacher.id] = el;
                          }}
                          id={`quick-name-${teacher.id}`}
                          data-testid={`quick-pair-name-input-${teacher.id}`}
                          type="text"
                          value={teacher.name}
                          onChange={(e) =>
                            onUpdateTeacherField(teacher.id, 'name', e.target.value)
                          }
                          placeholder="Type teacher name (e.g. Greg & Lynn)…"
                          className="w-full h-9 px-2.5 rounded-md bg-[#0B0B0E] border border-[#F87B03]/60 text-xs sm:text-sm font-semibold text-white focus:outline-none focus:border-[#FFD180]"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor={`quick-fact-${teacher.id}`}
                          className="sr-only"
                        >
                          Optional tree clue
                        </label>
                        <input
                          id={`quick-fact-${teacher.id}`}
                          type="text"
                          value={teacher.funFact || ''}
                          onChange={(e) =>
                            onUpdateTeacherField(teacher.id, 'funFact', e.target.value)
                          }
                          placeholder="Optional tree clue / hint…"
                          className="w-full h-9 px-2.5 rounded-md bg-[#0B0B0E] border border-white/15 text-xs text-white focus:outline-none focus:border-[#F87B03]"
                        />
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
