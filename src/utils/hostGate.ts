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

export function verifyHostPasscode(input: string): boolean {
  return input.trim().toLowerCase() === HOST_PASSCODE.toLowerCase();
}

export function isAdminTriggerVisibleFromUrl(search: string): boolean {
  const params = new URLSearchParams(search);
  return params.get('admin')?.trim() === '1';
}

export function shouldOpenHostGateFromUrl(search: string, hash: string): boolean {
  const normalizedHash = hash.trim().toLowerCase();
  if (
    normalizedHash === '#host' ||
    normalizedHash === '#staff' ||
    normalizedHash === '#edit-roster'
  ) {
    return true;
  }
  const params = new URLSearchParams(search);
  const hostParam = params.get('host')?.trim().toLowerCase();
  const editParam = params.get('edit')?.trim().toLowerCase();
  return hostParam === '1' || hostParam === 'true' || editParam === 'roster';
}
