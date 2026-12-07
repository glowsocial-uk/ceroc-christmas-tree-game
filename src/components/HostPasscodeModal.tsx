import { X } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { verifyHostPasscode } from '../utils/hostGate';

interface HostPasscodeModalProps {
  isOpen: boolean;
  onClose: () => void;
  onUnlock: () => void;
}

export function HostPasscodeModal({
  isOpen,
  onClose,
  onUnlock,
}: HostPasscodeModalProps) {
  const [passcode, setPasscode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    setPasscode('');
    setError(null);
    const frameId = window.requestAnimationFrame(() => {
      inputRef.current?.focus();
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

  if (!isOpen) return null;

  // Note: Client-side passcode check is solely a UI convenience to keep host
  // tools out of the casual player view on a static site, not server-side auth.
  const handleSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!passcode.trim()) {
      setError('Enter the host passcode.');
      return;
    }
    if (verifyHostPasscode(passcode)) {
      setPasscode('');
      setError(null);
      onUnlock();
    } else {
      setError('Incorrect passcode. Please try again.');
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="host-gate-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 sm:p-4 overflow-y-auto overscroll-contain"
    >
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-sm max-h-[88vh] supports-[height:100dvh]:max-h-[88dvh] overflow-y-auto overscroll-contain rounded-2xl bg-[#141418] border border-white/15 p-5 space-y-4"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2
              id="host-gate-title"
              className="font-display text-3xl uppercase leading-none text-white"
            >
              Host Controls
            </h2>
            <p className="text-xs text-neutral-300 mt-1">
              Enter the host passcode to update photos or pairs for this session.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close prompt"
            className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg text-neutral-300 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div>
          <label
            htmlFor="host-passcode-input"
            className="block text-xs font-semibold text-neutral-300 mb-1.5"
          >
            Host passcode
          </label>
          <input
            ref={inputRef}
            id="host-passcode-input"
            type="password"
            value={passcode}
            onChange={(e) => {
              setPasscode(e.target.value);
              if (error) setError(null);
            }}
            autoComplete="off"
            placeholder="Enter passcode"
            className="w-full h-11 px-3.5 rounded-lg bg-[#0E0E12] border border-white/15 text-sm text-white focus:outline-none focus:border-[#F87B03]"
          />
          {error && (
            <p role="alert" className="text-xs font-medium text-[#FF7AA8] mt-1.5">
              {error}
            </p>
          )}
        </div>

        <div className="flex items-center justify-end gap-2.5 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 min-h-[44px] rounded-lg bg-white/10 hover:bg-white/15 text-xs sm:text-sm font-semibold text-white transition-colors cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            className="px-5 py-2 min-h-[44px] rounded-lg bg-[#D6336C] hover:bg-[#b82759] text-xs sm:text-sm font-semibold text-white transition-colors cursor-pointer"
          >
            Unlock
          </button>
        </div>
      </form>
    </div>
  );
}
