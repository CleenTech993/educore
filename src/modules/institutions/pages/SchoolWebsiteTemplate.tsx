import { Link } from "react-router-dom";
import {
  ArrowRight,
  Award,
  BookOpen,
  Building2,
  CalendarDays,
  CheckCircle2,
  Clock3,
  GraduationCap,
  Landmark,
  Lock,
  MapPin,
  Phone,
  Users,
} from "lucide-react";
import { Badge, Card, CardContent, CardHeader, CardTitle } from "../../../shared/components/ui";
import { formatDateKe } from "../../../shared/utilities/cn";
import type { PublicInstitutionSiteBundle } from "../services/institutionWebsiteService";

function safePublicImageUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  if (value.startsWith("/") && !value.startsWith("//")) return value;
  try {
    const url = new URL(value);
    return url.protocol === "https:" ||
      (url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname))
      ? value
      : null;
  } catch {
    return null;
  }
}

export function SchoolWebsiteTemplate({ site }: { site: PublicInstitutionSiteBundle }) {
  const { institution, campuses, departments, programmes, intakes, announcements } = site;
  const config = institution.website_config;
  const heroImage = safePublicImageUrl(config.hero_image_url);
  const logo = safePublicImageUrl(institution.logo_url);

  const stats = [
    { label: "Programmes", value: programmes.length, icon: <BookOpen className="h-5 w-5" /> },
    { label: "Departments", value: departments.length, icon: <Landmark className="h-5 w-5" /> },
    { label: "Campuses", value: campuses.length, icon: <Building2 className="h-5 w-5" /> },
    { label: "Open intakes", value: intakes.length, icon: <CalendarDays className="h-5 w-5" /> },
  ];

  const features = [
    { title: "Hands-on learning", text: "Build confidence by putting knowledge into practice.", icon: <Award className="h-6 w-6" /> },
    { title: "Expert instruction", text: "Learn with guidance from experienced educators and trainers.", icon: <Users className="h-6 w-6" /> },
    { title: "Career pathways", text: "Develop competencies that connect learning to opportunity.", icon: <ArrowRight className="h-6 w-6" /> },
    { title: "Learner support", text: "Access a welcoming environment focused on your progress.", icon: <CheckCircle2 className="h-6 w-6" /> },
  ];

  return (
    <div className="min-h-screen bg-white text-slate-800">
      <div className="text-xs text-white" style={{ backgroundColor: institution.secondary_color }}>
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-x-6 gap-y-2 px-4 py-2 sm:px-6">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
            <span className="inline-flex items-center gap-1.5"><MapPin className="h-3.5 w-3.5" />{institution.county ?? "Kenya"}</span>
            <a className="hover:underline" href={`mailto:${institution.email}`}>{institution.email}</a>
            <a className="hover:underline" href={`tel:${institution.phone}`}>{institution.phone}</a>
          </div>
          <span className="hidden sm:inline">{config.motto}</span>
        </div>
      </div>

      <header className="sticky top-0 z-30 border-b border-slate-100 bg-white/95 shadow-sm backdrop-blur">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <a href="#home" className="flex min-w-0 items-center gap-3">
            {logo ? (
              <img src={logo} alt={institution.name} className="h-12 w-12 rounded-xl object-cover" />
            ) : (
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl font-bold text-white" style={{ backgroundColor: institution.primary_color }}>
                {institution.code.slice(0, 3)}
              </span>
            )}
            <span className="min-w-0">
              <span className="block truncate text-sm font-bold text-slate-900 sm:text-base">{institution.name}</span>
              <span className="block truncate text-xs text-slate-500">{config.motto}</span>
            </span>
          </a>

          <nav aria-label="School website" className="hidden items-center gap-5 text-sm font-medium text-slate-600 lg:flex">
            <a className="hover:text-slate-950" href="#home">Home</a>
            <a className="hover:text-slate-950" href="#about">About</a>
            {config.show_programmes && <a className="hover:text-slate-950" href="#programmes">Programmes</a>}
            <a className="hover:text-slate-950" href="#campuses">Campuses</a>
            <a className="hover:text-slate-950" href="#contact">Contact</a>
          </nav>

          <div className="flex flex-wrap items-center gap-2">
            {config.show_admissions_cta && (
              <Link
                to={`/apply/${institution.slug}`}
                className="inline-flex h-8 items-center rounded-md px-3 text-xs font-semibold text-white"
                style={{ backgroundColor: institution.accent_color }}
              >
                Apply Online
              </Link>
            )}
            <Link
              to={`/i/${institution.slug}/student-login`}
              className="inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-xs font-semibold text-white"
              style={{ backgroundColor: institution.primary_color }}
            >
              <Users className="h-3.5 w-3.5" /> Student Login
            </Link>
            <Link
              to={`/i/${institution.slug}/admin-login`}
              className="hidden h-8 items-center gap-1.5 rounded-md border border-slate-200 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 sm:inline-flex"
            >
              <Lock className="h-3.5 w-3.5" /> Staff Login
            </Link>
          </div>
          <nav aria-label="Mobile school website" className="flex w-full gap-5 overflow-x-auto whitespace-nowrap pb-1 text-xs font-medium text-slate-600 lg:hidden">
            <a className="hover:text-slate-950" href="#home">Home</a>
            <a className="hover:text-slate-950" href="#about">About</a>
            {config.show_programmes && <a className="hover:text-slate-950" href="#programmes">Programmes</a>}
            <a className="hover:text-slate-950" href="#campuses">Campuses</a>
            <a className="hover:text-slate-950" href="#contact">Contact</a>
          </nav>
        </div>
      </header>

      <main>
        <section
          id="home"
          className="relative overflow-hidden text-white"
          style={{ background: `linear-gradient(115deg, ${institution.secondary_color} 0%, ${institution.primary_color} 72%, ${institution.accent_color} 140%)` }}
        >
          <div className="absolute -right-32 -top-32 h-96 w-96 rounded-full border-[48px] border-white/5" aria-hidden="true" />
          <div className="mx-auto grid max-w-7xl gap-10 px-4 py-14 sm:px-6 sm:py-20 lg:grid-cols-2 lg:items-center lg:py-24">
            <div className="relative z-10 space-y-6">
              <Badge className="border border-white/20 bg-white/10 text-white">{config.hero_badge}</Badge>
              <h1 className="max-w-3xl text-4xl font-extrabold leading-tight tracking-tight sm:text-5xl lg:text-6xl">{config.hero_title}</h1>
              <p className="max-w-2xl text-base leading-7 text-white/80 sm:text-lg">{config.hero_subtitle}</p>
              <div className="flex flex-wrap gap-3 pt-1">
                {config.show_admissions_cta && (
                  <Link to={`/apply/${institution.slug}`} className="inline-flex h-12 items-center gap-2 rounded-md bg-white px-5 text-sm font-bold text-slate-900 shadow-lg transition hover:-translate-y-0.5 hover:bg-slate-100">
                    Explore Admissions <ArrowRight className="h-4 w-4" />
                  </Link>
                )}
                <a href={config.show_programmes ? "#programmes" : "#about"} className="inline-flex h-12 items-center gap-2 rounded-md border border-white/35 bg-white/10 px-5 text-sm font-semibold text-white transition hover:bg-white/20">
                  <BookOpen className="h-4 w-4" /> {config.show_programmes ? "Discover Programmes" : "About the School"}
                </a>
              </div>
              <div className="flex flex-wrap items-center gap-x-5 gap-y-2 pt-3 text-xs text-white/75">
                <span className="inline-flex items-center gap-1.5"><CheckCircle2 className="h-4 w-4" /> Practical learning</span>
                <span className="inline-flex items-center gap-1.5"><CheckCircle2 className="h-4 w-4" /> Career-focused training</span>
              </div>
            </div>

            <div className="relative mx-auto w-full max-w-xl lg:ml-auto">
              <div className="absolute -inset-3 rotate-2 rounded-3xl bg-white/10" aria-hidden="true" />
              <div className="relative min-h-[300px] overflow-hidden rounded-2xl border border-white/20 bg-white/10 shadow-2xl sm:min-h-[380px]">
                {heroImage ? (
                  <img src={heroImage} alt={`${institution.name} learning environment`} className="absolute inset-0 h-full w-full object-cover" />
                ) : (
                  <>
                    <div className="absolute inset-0 bg-gradient-to-br from-white/15 via-transparent to-black/20" />
                    <div className="absolute inset-0 flex items-center justify-center">
                      <div className="flex h-36 w-36 items-center justify-center rounded-full border border-white/20 bg-white/10 shadow-inner backdrop-blur">
                        <GraduationCap className="h-20 w-20 text-white/90" strokeWidth={1.2} />
                      </div>
                    </div>
                  </>
                )}
                <div className="absolute inset-0 bg-gradient-to-t from-slate-950/85 via-slate-950/15 to-transparent" />
                <div className="absolute inset-x-0 bottom-0 p-6 sm:p-8">
                  <p className="text-xs font-semibold uppercase tracking-[0.2em] text-white/70">Learn · Practice · Achieve</p>
                  <p className="mt-2 text-2xl font-bold">{institution.short_name ?? institution.name}</p>
                  <p className="mt-1 text-sm text-white/75">{institution.county ?? "Kenya"} · {institution.education_model.toUpperCase()}</p>
                </div>
                <div className="absolute right-4 top-4 rounded-lg border border-white/20 bg-slate-950/35 px-3 py-2 text-right backdrop-blur">
                  <p className="font-mono text-lg font-bold">{institution.code}</p>
                  <p className="text-[10px] uppercase tracking-wider text-white/70">Institution</p>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section aria-label="Institution overview" className="relative z-10 mx-auto -mt-7 grid max-w-6xl grid-cols-2 gap-3 px-4 sm:grid-cols-4 sm:px-6">
          {stats.map((stat) => (
            <div key={stat.label} className="flex items-center gap-3 rounded-xl border border-slate-100 bg-white p-4 shadow-lg sm:p-5">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-white" style={{ backgroundColor: institution.primary_color }}>{stat.icon}</span>
              <span>
                <span className="block text-xl font-extrabold text-slate-900">{stat.value}</span>
                <span className="text-xs text-slate-500">{stat.label}</span>
              </span>
            </div>
          ))}
        </section>

        <section id="about" className="mx-auto grid max-w-7xl gap-12 px-4 py-20 sm:px-6 lg:grid-cols-2 lg:items-center">
          <div className="relative min-h-[330px] overflow-hidden rounded-2xl bg-slate-100 p-8 sm:min-h-[390px]">
            {heroImage ? (
              <img src={heroImage} alt="" className="absolute inset-0 h-full w-full object-cover" />
            ) : (
              <div className="absolute inset-0 bg-gradient-to-br from-slate-100 via-blue-50 to-slate-200" />
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-slate-950/75 via-transparent to-transparent" />
            <div className="absolute bottom-6 left-6 right-6 rounded-xl border border-white/30 bg-white/90 p-5 shadow-lg backdrop-blur">
              <p className="text-xs font-bold uppercase tracking-[0.16em]" style={{ color: institution.primary_color }}>Welcome to {institution.short_name ?? institution.name}</p>
              <p className="mt-2 text-lg font-semibold leading-snug text-slate-900">&ldquo;{config.principal_message}&rdquo;</p>
            </div>
          </div>
          <div className="space-y-5">
            <p className="text-xs font-bold uppercase tracking-[0.2em]" style={{ color: institution.accent_color }}>About our institution</p>
            <h2 className="text-3xl font-extrabold leading-tight text-slate-900 sm:text-4xl">Build practical skills for a changing world</h2>
            <p className="text-base leading-7 text-slate-600">{config.about_text}</p>
            <div className="grid gap-4 pt-2 sm:grid-cols-2">
              <div className="rounded-xl border-l-4 bg-slate-50 p-4" style={{ borderColor: institution.primary_color }}>
                <h3 className="font-bold text-slate-900">Our Vision</h3>
                <p className="mt-2 text-sm leading-6 text-slate-600">{config.vision}</p>
              </div>
              <div className="rounded-xl border-l-4 bg-slate-50 p-4" style={{ borderColor: institution.accent_color }}>
                <h3 className="font-bold text-slate-900">Our Mission</h3>
                <p className="mt-2 text-sm leading-6 text-slate-600">{config.mission}</p>
              </div>
            </div>
            {config.show_admissions_cta && (
              <Link to={`/apply/${institution.slug}`} className="inline-flex items-center gap-2 pt-2 text-sm font-bold" style={{ color: institution.primary_color }}>
                Learn about admissions <ArrowRight className="h-4 w-4" />
              </Link>
            )}
          </div>
        </section>

        <section className="bg-slate-50 py-16">
          <div className="mx-auto max-w-7xl px-4 sm:px-6">
            <div className="mx-auto mb-10 max-w-2xl text-center">
              <p className="text-xs font-bold uppercase tracking-[0.2em]" style={{ color: institution.accent_color }}>The EduCore difference</p>
              <h2 className="mt-3 text-3xl font-extrabold text-slate-900">Learning that leads somewhere</h2>
              <p className="mt-3 text-sm leading-6 text-slate-600">Supportive teaching, real-world practice and pathways to meaningful work.</p>
            </div>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {features.map((feature) => (
                <div key={feature.title} className="rounded-xl bg-white p-6 shadow-sm transition hover:-translate-y-1 hover:shadow-lg">
                  <span className="flex h-12 w-12 items-center justify-center rounded-lg text-white" style={{ backgroundColor: institution.primary_color }}>{feature.icon}</span>
                  <h3 className="mt-5 font-bold text-slate-900">{feature.title}</h3>
                  <p className="mt-2 text-sm leading-6 text-slate-600">{feature.text}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {config.show_programmes && (
          <section id="programmes" className="py-20">
            <div className="mx-auto max-w-7xl px-4 sm:px-6">
              <div className="mb-9 flex flex-wrap items-end justify-between gap-4">
                <div>
                  <p className="text-xs font-bold uppercase tracking-[0.2em]" style={{ color: institution.accent_color }}>Explore your future</p>
                  <h2 className="mt-2 text-3xl font-extrabold text-slate-900">Our Programmes</h2>
                  <p className="mt-2 text-sm text-slate-600">Choose a learning path that matches your ambition.</p>
                </div>
                {config.show_admissions_cta && (
                  <Link to={`/apply/${institution.slug}`} className="inline-flex items-center gap-2 text-sm font-bold" style={{ color: institution.primary_color }}>
                    View admissions <ArrowRight className="h-4 w-4" />
                  </Link>
                )}
              </div>
              {programmes.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-10 text-center text-sm text-slate-600">
                  Programmes will appear here once they are published by the institution.
                </div>
              ) : (
                <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
                  {programmes.map((program, index) => (
                    <Card key={program.id} className="group overflow-hidden rounded-xl border-slate-100 transition hover:-translate-y-1 hover:shadow-xl">
                      <div className="flex h-32 items-center justify-center text-white" style={{ background: `linear-gradient(135deg, ${institution.primary_color}, ${institution.accent_color})` }}>
                        {index % 3 === 0 ? <BookOpen className="h-12 w-12 opacity-80" /> : index % 3 === 1 ? <Landmark className="h-12 w-12 opacity-80" /> : <GraduationCap className="h-12 w-12 opacity-80" />}
                      </div>
                      <CardHeader className="pb-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-xs font-bold" style={{ color: institution.primary_color }}>{program.code}</span>
                          <Badge tone={program.is_cbet ? "success" : "info"}>{program.level.replace(/_/g, " ")}</Badge>
                        </div>
                        <CardTitle className="pt-2 text-base">{program.name}</CardTitle>
                      </CardHeader>
                      <CardContent className="flex items-center justify-between border-t border-slate-100 text-xs text-slate-500">
                        <span className="inline-flex items-center gap-1.5"><Clock3 className="h-3.5 w-3.5" />{program.duration_months} months</span>
                        <span className="inline-flex items-center gap-1.5"><Award className="h-3.5 w-3.5" />{program.is_cbet ? "CBET" : "Accredited"}</span>
                      </CardContent>
                    </Card>
                  ))}
                </div>
              )}
            </div>
          </section>
        )}

        <section className="border-y border-slate-100 bg-white py-16">
          <div className="mx-auto max-w-7xl px-4 sm:px-6">
            <div className="mb-8">
              <p className="text-xs font-bold uppercase tracking-[0.2em]" style={{ color: institution.accent_color }}>Our community</p>
              <h2 className="mt-2 text-3xl font-extrabold text-slate-900">Departments &amp; Campuses</h2>
            </div>
            <div className="grid gap-8 lg:grid-cols-2">
              <div className="grid content-start gap-3 sm:grid-cols-2">
                {departments.length ? departments.slice(0, 4).map((department) => (
                  <div key={department.id} className="flex items-start gap-3 rounded-xl bg-slate-50 p-4">
                    <span className="rounded-lg p-2 text-white" style={{ backgroundColor: institution.primary_color }}><Landmark className="h-4 w-4" /></span>
                    <div>
                      <p className="text-xs font-bold text-slate-900">{department.name}</p>
                      <p className="mt-1 text-[11px] text-slate-500">{department.code}</p>
                    </div>
                  </div>
                )) : (
                  <div className="rounded-xl bg-slate-50 p-5 text-sm text-slate-500">Department information will be published soon.</div>
                )}
              </div>
              <div id="campuses" className="space-y-3">
                {campuses.length ? campuses.map((campus) => (
                  <div key={campus.id} className="flex items-center justify-between gap-4 rounded-xl border border-slate-100 p-4">
                    <div className="flex items-start gap-3">
                      <MapPin className="mt-0.5 h-5 w-5 shrink-0" style={{ color: institution.accent_color }} />
                      <div>
                        <p className="text-sm font-bold text-slate-900">{campus.name}</p>
                        <p className="mt-1 text-xs text-slate-500">{campus.address ?? campus.county ?? institution.county}</p>
                      </div>
                    </div>
                    {campus.is_main && <Badge tone="info">Main campus</Badge>}
                  </div>
                )) : (
                  <div className="rounded-xl border border-slate-100 p-4 text-sm text-slate-500">
                    <MapPin className="mr-2 inline h-4 w-4" />{institution.physical_address ?? institution.county ?? "Campus details coming soon"}
                  </div>
                )}
              </div>
            </div>
          </div>
        </section>

        {config.show_announcements && (
          <section className="mx-auto max-w-7xl px-4 py-16 sm:px-6">
            <div className="mb-8">
              <p className="text-xs font-bold uppercase tracking-[0.2em]" style={{ color: institution.accent_color }}>Stay informed</p>
              <h2 className="mt-2 text-3xl font-extrabold text-slate-900">Latest Notices</h2>
            </div>
            {announcements.length ? (
              <div className="grid gap-4 md:grid-cols-2">
                {announcements.map((announcement) => (
                  <article key={announcement.id} className="rounded-xl border border-slate-100 bg-white p-5 shadow-sm">
                    <div className="flex items-center gap-2 text-xs font-semibold" style={{ color: institution.accent_color }}>
                      <CalendarDays className="h-4 w-4" />{formatDateKe(announcement.published_at)}
                    </div>
                    <h3 className="mt-3 font-bold text-slate-900">{announcement.title}</h3>
                    <p className="mt-2 text-sm leading-6 text-slate-600">{announcement.body}</p>
                  </article>
                ))}
              </div>
            ) : (
              <p className="rounded-xl bg-slate-50 p-6 text-sm text-slate-500">No public notices have been posted yet.</p>
            )}
          </section>
        )}

        {config.show_admissions_cta && (
          <section className="px-4 pb-16 sm:px-6">
            <div className="mx-auto flex max-w-7xl flex-col items-start justify-between gap-6 rounded-2xl px-6 py-10 text-white sm:flex-row sm:items-center sm:px-10" style={{ background: `linear-gradient(110deg, ${institution.secondary_color}, ${institution.primary_color})` }}>
              <div>
                <p className="text-xs font-bold uppercase tracking-[0.2em] text-white/70">Your next chapter starts here</p>
                <h2 className="mt-2 text-2xl font-extrabold sm:text-3xl">Ready to join {institution.short_name ?? institution.name}?</h2>
                <p className="mt-2 text-sm text-white/75">Explore our programmes and start your application online.</p>
              </div>
              <Link to={`/apply/${institution.slug}`} className="inline-flex h-11 shrink-0 items-center gap-2 rounded-md bg-white px-5 text-sm font-bold text-slate-900 hover:bg-slate-100">
                Apply now <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
          </section>
        )}
      </main>

      <footer id="contact" className="text-white" style={{ backgroundColor: institution.secondary_color }}>
        <div className="mx-auto grid max-w-7xl gap-10 px-4 py-12 sm:px-6 md:grid-cols-3">
          <div>
            <div className="flex items-center gap-3">
              {logo ? <img src={logo} alt="" className="h-10 w-10 rounded-lg object-cover" /> : <GraduationCap className="h-9 w-9" />}
              <div>
                <p className="font-bold">{institution.name}</p>
                <p className="text-xs text-white/60">{config.motto}</p>
              </div>
            </div>
            <p className="mt-4 max-w-sm text-sm leading-6 text-white/70">{config.about_text}</p>
          </div>
          <div>
            <h2 className="font-bold">Explore</h2>
            <div className="mt-4 grid gap-2 text-sm text-white/70">
              <a className="hover:text-white" href="#about">About the institution</a>
              {config.show_programmes && <a className="hover:text-white" href="#programmes">Programmes</a>}
              <a className="hover:text-white" href="#campuses">Campuses</a>
              {config.show_admissions_cta && <Link className="hover:text-white" to={`/apply/${institution.slug}`}>Apply online</Link>}
            </div>
          </div>
          <div>
            <h2 className="font-bold">Contact us</h2>
            <div className="mt-4 space-y-3 text-sm text-white/70">
              <p className="flex items-start gap-2"><MapPin className="mt-0.5 h-4 w-4 shrink-0" />{institution.physical_address ?? institution.county ?? "Kenya"}</p>
              <a className="flex items-center gap-2 hover:text-white" href={`tel:${institution.phone}`}><Phone className="h-4 w-4" />{institution.phone}</a>
              <a className="flex items-center gap-2 hover:text-white" href={`mailto:${institution.email}`}>{institution.email}</a>
            </div>
          </div>
        </div>
        <div className="border-t border-white/10">
          <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-4 text-xs text-white/55 sm:px-6">
            <span>© {new Date().getFullYear()} {institution.name}. All rights reserved.</span>
            <span>Powered by EduCore IMS</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
