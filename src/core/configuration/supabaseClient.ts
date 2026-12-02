import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { getAppEnvironment } from "./env";

let clientInstance: SupabaseClient | null = null;

export function getSupabaseClient(): SupabaseClient {
  if (clientInstance) return clientInstance;
  const env = getAppEnvironment();
  if (!env.isSupabaseConfigured) {
    throw new Error(
      "Supabase environment variables (VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY) are not configured. Configure .env for live database operations."
    );
  }
  clientInstance = createClient(env.supabaseUrl, env.supabaseAnonKey, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
    },
  });
  return clientInstance;
}

export function tryGetSupabaseClient(): SupabaseClient | null {
  const env = getAppEnvironment();
  if (!env.isSupabaseConfigured) return null;
  return getSupabaseClient();
}
