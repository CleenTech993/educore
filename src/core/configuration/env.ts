export type DeploymentMode = "cloud" | "self_hosted";

export interface AppEnvironment {
  deploymentMode: DeploymentMode;
  appName: string;
  defaultCountry: string;
  defaultCurrency: string;
  supabaseUrl: string;
  supabaseAnonKey: string;
  isSupabaseConfigured: boolean;
}

export function getAppEnvironment(): AppEnvironment {
  const mode = (import.meta.env.VITE_DEPLOYMENT_MODE as DeploymentMode | undefined) ?? "cloud";
  const supabaseUrl = (import.meta.env.VITE_SUPABASE_URL as string | undefined) ?? "";
  const supabaseAnonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined) ?? "";

  const isSupabaseConfigured =
    Boolean(supabaseUrl) &&
    Boolean(supabaseAnonKey) &&
    !supabaseUrl.includes("your-project-ref");

  return {
    deploymentMode: mode,
    appName: (import.meta.env.VITE_APP_NAME as string | undefined) ?? "EduCore IMS",
    defaultCountry: (import.meta.env.VITE_DEFAULT_COUNTRY as string | undefined) ?? "KE",
    defaultCurrency: (import.meta.env.VITE_DEFAULT_CURRENCY as string | undefined) ?? "KES",
    supabaseUrl,
    supabaseAnonKey,
    isSupabaseConfigured,
  };
}
