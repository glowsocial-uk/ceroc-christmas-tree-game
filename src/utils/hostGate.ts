import { GameEditionId } from '../game/types';

// Note: Client-side passcode gating is only a UI convenience to keep host controls
// tucked away from casual players on a static GitHub Pages site. It is NOT
// server-side authentication or security.

const rawEnvPasscode =
  typeof import.meta !== 'undefined'
    ? (import.meta as unknown as { env?: { VITE_HOST_PASSCODE?: string } }).env
        ?.VITE_HOST_PASSCODE
    : undefined;

export const HOST_PASSCODE =
  typeof rawEnvPasscode === 'string' && rawEnvPasscode.trim()
    ? rawEnvPasscode.trim()
    : 'ceroc2026';

export const HOST_SESSION_STORAGE_KEY = 'ceroc_host_unlocked_session_v1';

export function verifyHostPasscode(input: string): boolean {
  return input.trim().toLowerCase() === HOST_PASSCODE.toLowerCase();
}

export function shouldOpenHostGateFromUrl(search: string, hash: string): boolean {
  const normalizedHash = hash.trim().toLowerCase();
  if (
    normalizedHash === '#admin' ||
    normalizedHash === '#host' ||
    normalizedHash === '#staff' ||
    normalizedHash === '#edit-roster'
  ) {
    return true;
  }
  const params = new URLSearchParams(search);
  const adminParam = params.get('admin')?.trim().toLowerCase();
  const hostParam = params.get('host')?.trim().toLowerCase();
  const editParam = params.get('edit')?.trim().toLowerCase();
  return (
    adminParam === '1' ||
    adminParam === 'true' ||
    hostParam === '1' ||
    hostParam === 'true' ||
    editParam === 'roster'
  );
}

export function resolveEditionFromUrl(
  search: string,
  fallbackDefault: GameEditionId = 'round2',
): GameEditionId {
  const params = new URLSearchParams(search);
  const roundParam = (params.get('round') || params.get('edition') || '')
    .trim()
    .toLowerCase();

  if (roundParam === '1' || roundParam === 'round1') {
    return 'round1';
  }
  if (roundParam === '2' || roundParam === 'round2') {
    return 'round2';
  }
  return fallbackDefault;
}

export function loadHostSessionUnlocked(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.sessionStorage.getItem(HOST_SESSION_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function saveHostSessionUnlocked(unlocked: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    if (unlocked) {
      window.sessionStorage.setItem(HOST_SESSION_STORAGE_KEY, '1');
    } else {
      window.sessionStorage.removeItem(HOST_SESSION_STORAGE_KEY);
    }
  } catch {
    // Ignore storage restriction errors
  }
}
