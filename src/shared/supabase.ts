import { createClient } from '@supabase/supabase-js';
import { CONFIG } from './config';

// Never run inside another site's frame (clickjacking). The page stops itself.
function framed(): boolean {
  if (window.top === window.self) return false;
  try { return window.top!.location.origin !== location.origin; } catch { return true; }
}
if (framed()) {
  const a = document.createElement('a');
  a.href = location.href; a.target = '_top'; a.rel = 'noopener';
  a.textContent = 'Open this page in its own window';
  document.body.replaceChildren(a);
  throw new Error('Stopped: this page was opened inside another site.');
}

// Its own session store: signing in here does not sign anyone in to Workplace, and the other way round.
export const sb = createClient(CONFIG.supabaseUrl, CONFIG.supabaseKey, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, storageKey: 'uinmgm-backend-auth' },
});

export function errText(e: unknown): string {
  if (!e) return '';
  if (typeof e === 'string') return e;
  const m = (e as { message?: string }).message;
  return m || String(e);
}

export async function rpc<T = unknown>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await sb.rpc(fn, args);
  if (error) throw error;
  return data as T;
}
