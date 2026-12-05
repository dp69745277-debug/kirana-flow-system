import { createClient } from '@supabase/supabase-js';

const FALLBACK_URL = 'https://csfcnektkkxgzvinjayn.supabase.co';
const FALLBACK_ANON =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImNzZmNuZWt0a2t4Z3p2aW5qYXluIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTI4NTI3MzIsImV4cCI6MjEwODQyODczMn0.YBcjf1vZTshtgJO_bBt6ctio8FR-wa-SuAZBpdrxYd8';

const supabaseUrl = (import.meta.env.VITE_SUPABASE_URL as string | undefined) || FALLBACK_URL;
const supabaseAnonKey =
  (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined) || FALLBACK_ANON;

export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
    storageKey: 'vf_partner_auth_token',
  },
});
