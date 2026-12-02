import { Link, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Award, BookOpen, Building2, GraduationCap, Lock, MapPin, Phone, Users } from "lucide-react";
import { tryGetSupabaseClient } from "../../../core/configuration/supabaseClient";
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle } from "../../../shared/components/ui";
import { ErrorState, LoadingState } from "../../../shared/components/PageStates";
import { formatDateKe } from "../../../shared/utilities/cn";
import { fetchPublicInstitutionWebsite } from "../services/institutionWebsiteService";

export function InstitutionWebsitePage() {
  const { slug = "nairobi-tti" } = useParams();
  const hasDb = Boolean(tryGetSupabaseClient());

  const siteQuery = useQuery({
    queryKey: ["public-site", slug],
    queryFn: () => fetchPublicInstitutionWebsite(slug),
    enabled: hasDb,
  });

  if (!hasDb) {
    return (
      <div className="mx-auto max-w-2xl p-8">
        <ErrorState
          title="Backend Configuration Required"
          error="Configure VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to load live institution websites."
        />
      </div>
    );
  }

  if (siteQuery.isLoading) {
    return (
      <div className="mx-auto max-w-4xl p-8">
        <LoadingState message="Loading institution website..." />
      </div>
    );
  }

  if (siteQuery.error || !siteQuery.data) {
    return (
      <div className="mx-auto max-w-2xl space-y-4 p-8">
        <ErrorState error={siteQuery.error instanceof Error ? siteQuery.error.message : "Institution website not found."} />
        <Link to="/">
          <Button variant="outline">Back to EduCore Directory</Button>
        </Link>
      </div>
    );
  }

  const { institution, campuses, departments, programmes, intakes, announcements } = siteQuery.data;
  const cfg = institution.website_config;

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      {/* Custom Branded School Header */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur dark:border-slate-800 dark:bg-slate-900/95">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6">
          <div className="flex items-center gap-3">
            {institution.logo_url ? (
              <img
                src={institution.logo_url}
                alt={institution.name}
                className="h-10 w-10 rounded-lg object-cover"
              />
            ) : (
              <div
                className="flex h-10 w-10 items-center justify-center rounded-lg font-bold text-white"
                style={{ backgroundColor: institution.primary_color }}
              >
                {institution.code.slice(0, 3)}
              </div>
            )}
            <div>
              <p className="text-sm font-bold text-slate-900 dark:text-white">{institution.name}</p>
              <p className="text-[11px] text-slate-500">{cfg.motto}</p>
            </div>
          </div>

          {/* Separate Portals Navigation */}
          <div className="flex flex-wrap items-center gap-2">
            <Link to={`/apply/${institution.slug}`}>
              <Button size="sm" variant="outline">
                <GraduationCap className="h-3.5 w-3.5" /> Apply Online
              </Button>
            </Link>
            <Link to={`/i/${institution.slug}/student-login`}>
              <Button
                size="sm"
                style={{ backgroundColor: institution.accent_color, color: "#FFFFFF" }}
              >
                <Users className="h-3.5 w-3.5" /> Student Login
              </Button>
            </Link>
            <Link to={`/i/${institution.slug}/admin-login`}>
              <Button
                size="sm"
                style={{ backgroundColor: institution.primary_color, color: "#FFFFFF" }}
              >
                <Lock className="h-3.5 w-3.5" /> Staff &amp; Admin Login
              </Button>
            </Link>
          </div>
        </div>
      </header>

      {/* Institution Custom Hero */}
      <section
        className="py-16 text-white"
        style={{
          background: `linear-gradient(135deg, ${institution.secondary_color} 0%, ${institution.primary_color} 100%)`,
        }}
      >
        <div className="mx-auto grid max-w-7xl gap-8 px-4 sm:px-6 lg:grid-cols-12 lg:items-center">
          <div className="space-y-4 lg:col-span-8">
            <Badge className="bg-white/15 text-white">{cfg.hero_badge}</Badge>
            <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">{cfg.hero_title}</h1>
            <p className="max-w-2xl text-sm text-white/85 sm:text-base">{cfg.hero_subtitle}</p>
            <div className="flex flex-wrap gap-3 pt-2">
              {cfg.show_admissions_cta && (
                <Link to={`/apply/${institution.slug}`}>
                  <Button size="lg" className="bg-white text-slate-900 hover:bg-slate-100">
                    Start Online Admission
                  </Button>
                </Link>
              )}
              <Link to={`/i/${institution.slug}/student-login`}>
                <Button size="lg" variant="outline" className="border-white/40 bg-transparent text-white hover:bg-white/10">
                  Student Self-Service Portal
                </Button>
              </Link>
            </div>
          </div>

          <div className="rounded-xl border border-white/20 bg-white/10 p-5 backdrop-blur lg:col-span-4">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-white/80">Institution Quick Info</h2>
            <dl className="mt-3 space-y-2 text-xs">
              <div className="flex justify-between">
                <dt className="text-white/75">Code</dt>
                <dd className="font-mono font-semibold">{institution.code}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-white/75">County</dt>
                <dd>{institution.county ?? "Kenya"}</dd>
              </div>
              {institution.tvet_cdacc_code && (
                <div className="flex justify-between">
                  <dt className="text-white/75">CDACC Code</dt>
                  <dd className="font-mono">{institution.tvet_cdacc_code}</dd>
                </div>
              )}
              <div className="flex justify-between">
                <dt className="text-white/75">Open Intakes</dt>
                <dd>{intakes.length > 0 ? intakes.map((i) => i.name).join(", ") : "Check Admissions"}</dd>
              </div>
            </dl>
          </div>
        </div>
      </section>

      {/* About, Vision & Mission */}
      <section className="mx-auto max-w-7xl px-4 py-12 sm:px-6">
        <div className="grid gap-6 lg:grid-cols-3">
          <Card>
            <CardHeader>
              <CardTitle>About {institution.short_name ?? institution.name}</CardTitle>
              <CardDescription>Principal&apos;s Welcome</CardDescription>
            </CardHeader>
            <CardContent className="space-y-2 text-xs text-slate-600 dark:text-slate-300">
              <p>{cfg.about_text}</p>
              <p className="italic text-slate-500">&ldquo;{cfg.principal_message}&rdquo;</p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Our Vision</CardTitle>
            </CardHeader>
            <CardContent className="text-xs text-slate-600 dark:text-slate-300">{cfg.vision}</CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Our Mission</CardTitle>
            </CardHeader>
            <CardContent className="text-xs text-slate-600 dark:text-slate-300">{cfg.mission}</CardContent>
          </Card>
        </div>
      </section>

      {/* Programmes & Departments */}
      {cfg.show_programmes && (
        <section className="border-y border-slate-200 bg-white py-12 dark:border-slate-800 dark:bg-slate-900">
          <div className="mx-auto max-w-7xl px-4 sm:px-6">
            <div className="mb-6 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-xl font-bold">Accredited Academic &amp; TVET Programmes</h2>
                <p className="text-xs text-slate-500">{departments.length} Academic Departments</p>
              </div>
              <Link to={`/apply/${institution.slug}`}>
                <Button size="sm">Apply for Admission</Button>
              </Link>
            </div>

            {programmes.length === 0 ? (
              <p className="text-xs text-slate-500">Programmes will appear here once published by the Academic Registrar.</p>
            ) : (
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {programmes.map((p) => (
                  <Card key={p.id}>
                    <CardHeader className="pb-2">
                      <div className="flex items-center justify-between">
                        <span className="font-mono text-xs font-semibold text-blue-800 dark:text-blue-400">{p.code}</span>
                        <Badge tone={p.is_cbet ? "success" : "info"}>{p.level.replace(/_/g, " ")}</Badge>
                      </div>
                      <CardTitle className="text-sm">{p.name}</CardTitle>
                    </CardHeader>
                    <CardContent className="flex items-center justify-between text-xs text-slate-500">
                      <span className="inline-flex items-center gap-1"><BookOpen className="h-3.5 w-3.5" /> {p.duration_months} months</span>
                      <span className="inline-flex items-center gap-1"><Award className="h-3.5 w-3.5" /> {p.is_cbet ? "CBET" : "Standard"}</span>
                    </CardContent>
                  </Card>
                ))}
              </div>
            )}
          </div>
        </section>
      )}

      {/* Announcements & Campuses */}
      <section className="mx-auto grid max-w-7xl gap-6 px-4 py-12 sm:px-6 lg:grid-cols-2">
        {cfg.show_announcements && (
          <Card>
            <CardHeader>
              <CardTitle>Public Notice Board</CardTitle>
              <CardDescription>Official institutional updates and intake dates.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {announcements.length === 0 ? (
                <p className="text-xs text-slate-500">No public announcements published yet.</p>
              ) : (
                announcements.map((a) => (
                  <div key={a.id} className="rounded border border-slate-200 p-3 text-xs dark:border-slate-800">
                    <div className="flex items-center justify-between font-semibold">
                      <span>{a.title}</span>
                      <span className="text-[11px] text-slate-400">{formatDateKe(a.published_at)}</span>
                    </div>
                    <p className="mt-1 text-slate-600 dark:text-slate-400">{a.body}</p>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        )}

        <Card>
          <CardHeader>
            <CardTitle>Campuses &amp; Contact</CardTitle>
            <CardDescription>{institution.email} • {institution.phone}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-xs">
            {campuses.length === 0 ? (
              <div className="flex items-center gap-2 text-slate-600">
                <MapPin className="h-4 w-4" />
                <span>{institution.physical_address ?? institution.county ?? "Main Campus"}</span>
              </div>
            ) : (
              campuses.map((c) => (
                <div key={c.id} className="flex items-start justify-between rounded border border-slate-200 p-3 dark:border-slate-800">
                  <div>
                    <p className="font-semibold">{c.name}</p>
                    <p className="text-slate-500">{c.address ?? c.county}</p>
                  </div>
                  {c.is_main && <Badge tone="info">Main</Badge>}
                </div>
              ))
            )}
            <div className="flex items-center gap-2 pt-2 text-slate-600 dark:text-slate-400">
              <Phone className="h-4 w-4" /> <span>{institution.phone}</span>
              <span>•</span>
              <Building2 className="h-4 w-4" /> <span>{institution.email}</span>
            </div>
          </CardContent>
        </Card>
      </section>
    </div>
  );
}
