import { getSupabaseClient } from "../../../core/configuration/supabaseClient";
import { assertTenantContext } from "../../../shared/services/tenantQuery";

export type WebsiteThemePreset =
  | "classic_navy"
  | "emerald_polytechnic"
  | "royal_indigo"
  | "heritage_maroon"
  | "slate_modern";

export interface InstitutionWebsiteConfig {
  theme_preset: WebsiteThemePreset;
  hero_badge: string;
  hero_title: string;
  hero_subtitle: string;
  hero_image_url: string;
  motto: string;
  about_text: string;
  vision: string;
  mission: string;
  principal_message: string;
  show_programmes: boolean;
  show_admissions_cta: boolean;
  show_announcements: boolean;
}

export const WEBSITE_THEME_PRESETS: Record<
  WebsiteThemePreset,
  { label: string; primaryColor: string; secondaryColor: string; accentColor: string }
> = {
  classic_navy: { label: "Classic TVET Navy", primaryColor: "#1E3A8A", secondaryColor: "#0F172A", accentColor: "#0284C7" },
  emerald_polytechnic: { label: "Emerald Polytechnic", primaryColor: "#0F766E", secondaryColor: "#134E4A", accentColor: "#10B981" },
  royal_indigo: { label: "Royal Academic Indigo", primaryColor: "#3730A3", secondaryColor: "#1E1B4B", accentColor: "#6366F1" },
  heritage_maroon: { label: "Heritage Maroon & Gold", primaryColor: "#881337", secondaryColor: "#4C0519", accentColor: "#D97706" },
  slate_modern: { label: "Slate Technical Modern", primaryColor: "#1E293B", secondaryColor: "#020617", accentColor: "#0EA5E9" },
};

export const DEFAULT_WEBSITE_CONFIG: InstitutionWebsiteConfig = {
  theme_preset: "classic_navy",
  hero_badge: "Accredited Technical & Vocational Training",
  hero_title: "Skills for Industry, Innovation & Career Excellence",
  hero_subtitle:
    "Competency-based education and hands-on technical training accredited for modern industry.",
  hero_image_url: "",
  motto: "Skills, Integrity & Excellence",
  about_text:
    "We equip trainees with practical competencies, industrial attachment experience, and recognized national qualifications.",
  vision: "To be a premier centre of excellence in competency-based technical and vocational training.",
  mission: "Deliver market-driven training, applied innovation, and holistic learner development.",
  principal_message: "Welcome to our institution. Explore our accredited programmes and apply online.",
  show_programmes: true,
  show_admissions_cta: true,
  show_announcements: true,
};

export interface PublicInstitutionSiteBundle {
  institution: {
    id: string;
    code: string;
    slug: string;
    name: string;
    short_name: string | null;
    education_model: string;
    logo_url: string | null;
    primary_color: string;
    secondary_color: string;
    accent_color: string;
    email: string;
    phone: string;
    county: string | null;
    physical_address: string | null;
    tvet_cdacc_code: string | null;
    website_config: InstitutionWebsiteConfig;
  };
  campuses: Array<{ id: string; name: string; county: string | null; address: string | null; is_main: boolean }>;
  departments: Array<{ id: string; code: string; name: string; description: string | null }>;
  programmes: Array<{ id: string; code: string; name: string; level: string; duration_months: number; is_cbet: boolean }>;
  intakes: Array<{ id: string; name: string; reporting_date: string }>;
  announcements: Array<{ id: string; title: string; body: string; published_at: string }>;
}

export async function fetchPublicInstitutionWebsite(slug: string): Promise<PublicInstitutionSiteBundle> {
  const client = getSupabaseClient();
  const { data: inst, error } = await client
    .from("institutions")
    .select("*")
    .eq("slug", slug)
    .eq("status", "active")
    .single();

  if (error || !inst) {
    throw new Error(`Institution website '${slug}' was not found or is not active.`);
  }

  const [campusesRes, deptsRes, progsRes, intakesRes, annRes] = await Promise.all([
    client.from("campuses").select("id, name, county, address, is_main").eq("tenant_id", inst.id),
    client.from("departments").select("id, code, name, description").eq("tenant_id", inst.id).eq("is_active", true),
    client
      .from("programmes")
      .select("id, code, name, level, duration_months, is_cbet")
      .eq("tenant_id", inst.id)
      .eq("is_active", true),
    client.from("intakes").select("id, name, reporting_date").eq("tenant_id", inst.id).eq("is_open", true),
    client
      .from("announcements")
      .select("id, title, body, published_at")
      .eq("tenant_id", inst.id)
      .eq("audience_scope", "institution")
      .order("published_at", { ascending: false })
      .limit(5),
  ]);

  return {
    institution: {
      ...inst,
      primary_color: inst.primary_color ?? "#1E3A8A",
      secondary_color: inst.secondary_color ?? "#0F172A",
      accent_color: inst.accent_color ?? "#0284C7",
      website_config: {
        ...DEFAULT_WEBSITE_CONFIG,
        ...((inst.website_config as Partial<InstitutionWebsiteConfig>) ?? {}),
      },
    },
    campuses: campusesRes.data ?? [],
    departments: deptsRes.data ?? [],
    programmes: progsRes.data ?? [],
    intakes: intakesRes.data ?? [],
    announcements: annRes.data ?? [],
  };
}

export async function listActivePublicInstitutions(): Promise<
  Array<{ id: string; code: string; slug: string; name: string; county: string | null; education_model: string }>
> {
  const client = getSupabaseClient();
  const { data, error } = await client
    .from("institutions")
    .select("id, code, slug, name, county, education_model")
    .eq("status", "active")
    .order("name", { ascending: true });
  if (error) return [];
  return data ?? [];
}

export async function updateInstitutionWebsiteAndTheme(params: {
  tenantId: string;
  logoUrl?: string;
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  websiteConfig: InstitutionWebsiteConfig;
}): Promise<void> {
  assertTenantContext(params.tenantId);
  const client = getSupabaseClient();
  const { error } = await client
    .from("institutions")
    .update({
      logo_url: params.logoUrl ?? null,
      primary_color: params.primaryColor,
      secondary_color: params.secondaryColor,
      accent_color: params.accentColor,
      website_config: params.websiteConfig,
      updated_at: new Date().toISOString(),
    })
    .eq("id", params.tenantId);

  if (error) throw new Error(error.message);
}

export async function updateInstitutionDocumentDetails(input: {
  tenantId: string;
  postalAddress: string;
  physicalAddress: string;
  email: string;
  phone: string;
}): Promise<void> {
  assertTenantContext(input.tenantId);
  if (!input.postalAddress.trim() || !input.email.trim() || !input.phone.trim()) {
    throw new Error("A P.O. Box, official email, and contact number are required for document letterheads.");
  }
  const { error } = await getSupabaseClient()
    .from("institutions")
    .update({
      postal_address: input.postalAddress.trim() || null,
      physical_address: input.physicalAddress.trim() || null,
      email: input.email.trim().toLowerCase(),
      phone: input.phone.trim(),
      updated_at: new Date().toISOString(),
    })
    .eq("id", input.tenantId);
  if (error) throw new Error(error.message);
}
