import { createClient } from '@supabase/supabase-js';

// Only the project address and the PUBLISHABLE (anon) key, both public by
// design. What each visitor may read or change is decided by the database's
// row-level security, not by this app. The secret / service_role key must
// never appear here.
const url = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim().replace(/\/rest\/v1\/?$/, '').replace(/\/+$/, '');
const key = (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined)?.trim();

export const configError = !url || !key
  ? 'Missing VITE_SUPABASE_URL or VITE_SUPABASE_PUBLISHABLE_KEY. Copy .env.example to .env and fill in both values.'
  : key.startsWith('sb_secret_')
    ? 'VITE_SUPABASE_PUBLISHABLE_KEY contains a SECRET key. Replace it with the publishable (sb_publishable_…) key.'
    : null;

export const supabase = createClient(url || 'http://invalid.localhost', key || 'missing', {
  auth: { persistSession: true, autoRefreshToken: true },
});
