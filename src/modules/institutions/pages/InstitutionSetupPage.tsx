import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { ExternalLink, Palette } from "lucide-react";
import { useAuth } from "../../../core/auth/AuthContext";
import { ModuleGate } from "../../../shared/components/ModuleGate";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Input,
  Label,
  Select,
} from "../../../shared/components/ui";
import { DataTable } from "../../../shared/components/DataTable";
import { ErrorState, LoadingState, SuccessBanner } from "../../../shared/components/PageStates";
import { InstitutionImageField } from "../components/InstitutionImageField";
import { OrganizationStructureManager } from "../components/OrganizationStructureManager";
import {
  createDepartment,
  createFacility,
  listCampuses,
  listDepartments,
  listFacilities,
  type DepartmentRow,
  type FacilityRow,
} from "../services/institutionService";
import {
  DEFAULT_WEBSITE_CONFIG,
  fetchPublicInstitutionWebsite,
  updateInstitutionDocumentDetails,
  updateInstitutionWebsiteAndTheme,
  WEBSITE_THEME_PRESETS,
  type WebsiteThemePreset,
} from "../services/institutionWebsiteService";

const deptSchema = z.object({
  code: z.string().min(2).max(20),
  name: z.string().min(3).max(120),
  description: z.string().optional(),
});

const facilitySchema = z.object({
  code: z.string().min(2).max(24),
  name: z.string().min(3).max(120),
  campus_id: z.string().uuid(),
  facility_type: z.enum(["classroom", "workshop", "laboratory", "lecture_hall", "exam_room", "computer_lab"]),
  capacity: z.coerce.number().int().min(1).max(1000),
});

export function InstitutionSetupPage() {
  const { session, reloadSession } = useAuth();
  const membership = session?.activeMembership;
  const tenantId = membership?.tenantId ?? "";
  const slug = membership?.institution.slug ?? "";
  const queryClient = useQueryClient();
  const [feedback, setFeedback] = useState<string | null>(null);

  const campusesQuery = useQuery({ queryKey: ["campuses", tenantId], queryFn: () => listCampuses(tenantId), enabled: Boolean(tenantId) });
  const deptsQuery = useQuery({ queryKey: ["departments", tenantId], queryFn: () => listDepartments(tenantId), enabled: Boolean(tenantId) });
  const facilitiesQuery = useQuery({ queryKey: ["facilities", tenantId], queryFn: () => listFacilities(tenantId), enabled: Boolean(tenantId) });
  const siteQuery = useQuery({ queryKey: ["public-site", slug], queryFn: () => fetchPublicInstitutionWebsite(slug), enabled: Boolean(slug) });

  const [themePreset, setThemePreset] = useState<WebsiteThemePreset>("classic_navy");
  const [primaryColor, setPrimaryColor] = useState(membership?.institution.branding.primaryColor ?? "#1E3A8A");
  const [secondaryColor, setSecondaryColor] = useState(membership?.institution.branding.secondaryColor ?? "#0F172A");
  const [accentColor, setAccentColor] = useState(membership?.institution.branding.accentColor ?? "#0284C7");
  const [logoUrl, setLogoUrl] = useState(membership?.institution.branding.logoUrl ?? "");
  const [postalAddress, setPostalAddress] = useState(membership?.institution.postalAddress ?? "");
  const [physicalAddress, setPhysicalAddress] = useState(membership?.institution.physicalAddress ?? "");
  const [contactEmail, setContactEmail] = useState(membership?.institution.email ?? "");
  const [contactPhone, setContactPhone] = useState(membership?.institution.phone ?? "");
  const [motto, setMotto] = useState(DEFAULT_WEBSITE_CONFIG.motto);
  const [heroBadge, setHeroBadge] = useState(DEFAULT_WEBSITE_CONFIG.hero_badge);
  const [heroTitle, setHeroTitle] = useState(DEFAULT_WEBSITE_CONFIG.hero_title);
  const [heroSubtitle, setHeroSubtitle] = useState(DEFAULT_WEBSITE_CONFIG.hero_subtitle);
  const [heroImageUrl, setHeroImageUrl] = useState(DEFAULT_WEBSITE_CONFIG.hero_image_url);
  const [aboutText, setAboutText] = useState(DEFAULT_WEBSITE_CONFIG.about_text);
  const [vision, setVision] = useState(DEFAULT_WEBSITE_CONFIG.vision);
  const [mission, setMission] = useState(DEFAULT_WEBSITE_CONFIG.mission);
  const [principalMsg, setPrincipalMsg] = useState(DEFAULT_WEBSITE_CONFIG.principal_message);
  const [showProgrammes, setShowProgrammes] = useState(DEFAULT_WEBSITE_CONFIG.show_programmes);
  const [showAdmissionsCta, setShowAdmissionsCta] = useState(DEFAULT_WEBSITE_CONFIG.show_admissions_cta);
  const [showAnnouncements, setShowAnnouncements] = useState(DEFAULT_WEBSITE_CONFIG.show_announcements);

  useEffect(() => {
    const inst = siteQuery.data?.institution;
    if (!inst) return;
    setPrimaryColor(inst.primary_color);
    setSecondaryColor(inst.secondary_color);
    setAccentColor(inst.accent_color);
    setLogoUrl(inst.logo_url ?? "");
    setThemePreset(inst.website_config.theme_preset);
    setMotto(inst.website_config.motto);
    setHeroBadge(inst.website_config.hero_badge);
    setHeroTitle(inst.website_config.hero_title);
    setHeroSubtitle(inst.website_config.hero_subtitle);
    setHeroImageUrl(inst.website_config.hero_image_url);
    setAboutText(inst.website_config.about_text);
    setVision(inst.website_config.vision);
    setMission(inst.website_config.mission);
    setPrincipalMsg(inst.website_config.principal_message);
    setShowProgrammes(inst.website_config.show_programmes);
    setShowAdmissionsCta(inst.website_config.show_admissions_cta);
    setShowAnnouncements(inst.website_config.show_announcements);
  }, [siteQuery.data]);

  useEffect(() => {
    setPostalAddress(membership?.institution.postalAddress ?? "");
    setPhysicalAddress(membership?.institution.physicalAddress ?? "");
    setContactEmail(membership?.institution.email ?? "");
    setContactPhone(membership?.institution.phone ?? "");
  }, [membership?.institution.id]);

  const deptForm = useForm<z.infer<typeof deptSchema>>({ resolver: zodResolver(deptSchema) });
  const facForm = useForm<z.infer<typeof facilitySchema>>({ resolver: zodResolver(facilitySchema), defaultValues: { facility_type: "workshop", capacity: 30 } });

  const addDept = useMutation({
    mutationFn: (vals: z.infer<typeof deptSchema>) => createDepartment(tenantId, vals),
    onSuccess: () => {
      setFeedback("Department created.");
      deptForm.reset();
      void queryClient.invalidateQueries({ queryKey: ["departments", tenantId] });
    },
  });

  const addFacility = useMutation({
    mutationFn: (vals: z.infer<typeof facilitySchema>) => createFacility(tenantId, vals),
    onSuccess: () => {
      setFeedback("Classroom / Workshop / Lab registered.");
      facForm.reset();
      void queryClient.invalidateQueries({ queryKey: ["facilities", tenantId] });
    },
  });

  const saveWebsiteMutation = useMutation({
    mutationFn: () =>
      updateInstitutionWebsiteAndTheme({
        tenantId,
        logoUrl: logoUrl || undefined,
        primaryColor,
        secondaryColor,
        accentColor,
        websiteConfig: {
          ...DEFAULT_WEBSITE_CONFIG,
          theme_preset: themePreset,
          hero_badge: heroBadge,
          hero_title: heroTitle,
          hero_subtitle: heroSubtitle,
          hero_image_url: heroImageUrl.trim(),
          motto,
          about_text: aboutText,
          vision,
          mission,
          principal_message: principalMsg,
          show_programmes: showProgrammes,
          show_admissions_cta: showAdmissionsCta,
          show_announcements: showAnnouncements,
        },
      }),
    onSuccess: async () => {
      setFeedback("School website theme & content updated.");
      await queryClient.invalidateQueries({ queryKey: ["public-site", slug] });
      await reloadSession();
    },
  });

  const saveDocumentDetailsMutation = useMutation({
    mutationFn: () => updateInstitutionDocumentDetails({
      tenantId,
      postalAddress,
      physicalAddress,
      email: contactEmail,
      phone: contactPhone,
    }),
    onSuccess: async () => {
      setFeedback("School document letterhead details updated.");
      await reloadSession();
    },
  });

  const applyPreset = (preset: WebsiteThemePreset) => {
    setThemePreset(preset);
    const p = WEBSITE_THEME_PRESETS[preset];
    setPrimaryColor(p.primaryColor);
    setSecondaryColor(p.secondaryColor);
    setAccentColor(p.accentColor);
  };

  return (
    <ModuleGate moduleCode="institutions" moduleTitle="Institution Setup">
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold">Institution Structure, Website &amp; Theme Customizer</h1>
            <p className="text-xs text-slate-500">
              Customize your public school website, theme colors, departments, campuses, workshops &amp; classrooms.
            </p>
          </div>
          {slug && (
            <Link to={`/i/${slug}`} target="_blank" rel="noopener noreferrer">
              <Button variant="outline" size="sm">
                <ExternalLink className="h-3.5 w-3.5" /> View Live School Website (/i/{slug})
              </Button>
            </Link>
          )}
        </div>

        {feedback && <SuccessBanner message={feedback} />}
        {saveWebsiteMutation.error && (
          <ErrorState error={saveWebsiteMutation.error instanceof Error ? saveWebsiteMutation.error.message : "Failed to save school website changes."} />
        )}
        {saveDocumentDetailsMutation.error && (
          <ErrorState error={saveDocumentDetailsMutation.error instanceof Error ? saveDocumentDetailsMutation.error.message : "Failed to save school letterhead details."} />
        )}
        {siteQuery.error && (
          <ErrorState error={siteQuery.error instanceof Error ? siteQuery.error.message : "Failed to load school website settings."} />
        )}
        {(campusesQuery.error || deptsQuery.error || facilitiesQuery.error) && (
          <ErrorState error="Failed to load institutional structure records." />
        )}

        {/* Website & Theme Customizer */}
        <ModuleGate moduleCode="institutions" requiredPermission="institution.settings.update" moduleTitle="School Website Customizer">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Palette className="h-4 w-4 text-blue-700" />
              School Website &amp; Theme Customizer
            </CardTitle>
            <CardDescription>
              Public URL: <code className="font-mono">/i/{slug}</code> • Customize the content, images, theme and visible sections, then preview the public site. Student Login:{" "}
              <code className="font-mono">/i/{slug}/student-login</code> • Staff Login:{" "}
              <code className="font-mono">/{slug}/</code>
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <Label>Theme Preset</Label>
              <Select value={themePreset} onChange={(e) => applyPreset(e.target.value as WebsiteThemePreset)}>
                {Object.entries(WEBSITE_THEME_PRESETS).map(([code, preset]) => (
                  <option key={code} value={code}>{preset.label}</option>
                ))}
              </Select>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div>
                <Label>Primary</Label>
                <Input type="color" value={primaryColor} onChange={(e) => setPrimaryColor(e.target.value)} className="h-9 p-1" />
              </div>
              <div>
                <Label>Secondary</Label>
                <Input type="color" value={secondaryColor} onChange={(e) => setSecondaryColor(e.target.value)} className="h-9 p-1" />
              </div>
              <div>
                <Label>Accent</Label>
                <Input type="color" value={accentColor} onChange={(e) => setAccentColor(e.target.value)} className="h-9 p-1" />
              </div>
            </div>
            <InstitutionImageField
              id="institution-logo-file"
              label="Institution Logo"
              kind="logo"
              tenantId={tenantId}
              value={logoUrl}
              onChange={setLogoUrl}
            />
            <div className="sm:col-span-2 lg:col-span-3">
              <InstitutionImageField
                id="website-hero-image-file"
                label="Website Hero Image"
                kind="hero"
                tenantId={tenantId}
                value={heroImageUrl}
                onChange={setHeroImageUrl}
              />
            </div>
            <div>
              <Label>School Motto</Label>
              <Input value={motto} onChange={(e) => setMotto(e.target.value)} />
            </div>
            <div>
              <Label>Hero Badge</Label>
              <Input value={heroBadge} onChange={(e) => setHeroBadge(e.target.value)} />
            </div>
            <div>
              <Label>Hero Headline</Label>
              <Input value={heroTitle} onChange={(e) => setHeroTitle(e.target.value)} />
            </div>
            <div className="sm:col-span-2 lg:col-span-3">
              <Label>Hero Subtitle</Label>
              <Input value={heroSubtitle} onChange={(e) => setHeroSubtitle(e.target.value)} />
            </div>
            <div>
              <Label>About Summary</Label>
              <textarea
                value={aboutText}
                onChange={(e) => setAboutText(e.target.value)}
                rows={3}
                className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
              />
            </div>
            <div>
              <Label>Vision Statement</Label>
              <textarea
                value={vision}
                onChange={(e) => setVision(e.target.value)}
                rows={3}
                className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
              />
            </div>
            <div>
              <Label>Mission Statement</Label>
              <textarea
                value={mission}
                onChange={(e) => setMission(e.target.value)}
                rows={3}
                className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
              />
            </div>
            <div className="sm:col-span-2 lg:col-span-3">
              <Label>Principal&apos;s Welcome Message</Label>
              <textarea
                value={principalMsg}
                onChange={(e) => setPrincipalMsg(e.target.value)}
                rows={3}
                className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
              />
            </div>
            <div className="sm:col-span-2 lg:col-span-3">
              <p className="mb-2 text-xs font-semibold text-slate-700">Visible website sections</p>
              <div className="flex flex-wrap gap-x-6 gap-y-3 rounded-lg bg-slate-50 p-4">
                <label className="inline-flex items-center gap-2 text-xs">
                  <input type="checkbox" checked={showProgrammes} onChange={(e) => setShowProgrammes(e.target.checked)} />
                  Show programmes
                </label>
                <label className="inline-flex items-center gap-2 text-xs">
                  <input type="checkbox" checked={showAdmissionsCta} onChange={(e) => setShowAdmissionsCta(e.target.checked)} />
                  Show admissions buttons
                </label>
                <label className="inline-flex items-center gap-2 text-xs">
                  <input type="checkbox" checked={showAnnouncements} onChange={(e) => setShowAnnouncements(e.target.checked)} />
                  Show public notices
                </label>
              </div>
            </div>
            <div className="sm:col-span-2 lg:col-span-3">
              <Button onClick={() => saveWebsiteMutation.mutate()} disabled={saveWebsiteMutation.isPending}>
                {saveWebsiteMutation.isPending ? "Saving Website Theme..." : "Save Website & Theme"}
              </Button>
            </div>
          </CardContent>
        </Card>
        </ModuleGate>

        <ModuleGate moduleCode="institutions" requiredPermission="institution.settings.update" moduleTitle="Document Letterhead">
          <Card>
            <CardHeader>
              <CardTitle>Generated document letterhead</CardTitle>
              <CardDescription>
                These details appear with the school logo on admission letters, fee receipts, transcripts, printed reports, and student ID cards.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form
                className="grid gap-4 sm:grid-cols-2"
                onSubmit={(event) => {
                  event.preventDefault();
                  saveDocumentDetailsMutation.mutate();
                }}
              >
                <div className="space-y-1">
                  <Label htmlFor="institution-postal-address">P.O. Box</Label>
                  <Input
                    id="institution-postal-address"
                    value={postalAddress}
                    onChange={(event) => setPostalAddress(event.target.value)}
                    required
                    maxLength={160}
                    placeholder="12345-00100, Nairobi"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="institution-physical-address">Physical address</Label>
                  <Input
                    id="institution-physical-address"
                    value={physicalAddress}
                    onChange={(event) => setPhysicalAddress(event.target.value)}
                    maxLength={500}
                    placeholder="Street, town, county"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="institution-document-email">Official email</Label>
                  <Input
                    id="institution-document-email"
                    type="email"
                    value={contactEmail}
                    onChange={(event) => setContactEmail(event.target.value)}
                    required
                    maxLength={180}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="institution-document-phone">Official contact number</Label>
                  <Input
                    id="institution-document-phone"
                    type="tel"
                    value={contactPhone}
                    onChange={(event) => setContactPhone(event.target.value)}
                    required
                    maxLength={40}
                  />
                </div>
                <Button
                  type="submit"
                  className="sm:col-span-2 sm:justify-self-start"
                  disabled={saveDocumentDetailsMutation.isPending || !tenantId}
                >
                  {saveDocumentDetailsMutation.isPending ? "Saving letterhead..." : "Save document letterhead"}
                </Button>
              </form>
            </CardContent>
          </Card>
        </ModuleGate>

        {(campusesQuery.isLoading || deptsQuery.isLoading) ? (
          <LoadingState />
        ) : (
          <ModuleGate moduleCode="institutions" requiredPermission="institution.structure.manage" moduleTitle="Institution Structure">
          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle>Departments</CardTitle>
                <CardDescription>Academic and technical training departments.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <form onSubmit={deptForm.handleSubmit((v) => addDept.mutate(v))} className="grid gap-3 sm:grid-cols-3">
                  <div>
                    <Label>Dept Code</Label>
                    <Input {...deptForm.register("code")} placeholder="ICT" />
                  </div>
                  <div className="sm:col-span-2">
                    <Label>Department Name</Label>
                    <Input {...deptForm.register("name")} placeholder="Computing & Informatics" />
                  </div>
                  <div className="sm:col-span-3">
                    <Button type="submit" size="sm" disabled={addDept.isPending}>Add Department</Button>
                  </div>
                </form>

                <DataTable<DepartmentRow>
                  data={deptsQuery.data ?? []}
                  columns={[
                    { key: "code", header: "Code", render: (d) => <span className="font-mono font-semibold">{d.code}</span> },
                    { key: "name", header: "Name", render: (d) => d.name },
                  ]}
                  pageSize={5}
                />
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Classrooms, Workshops &amp; Laboratories</CardTitle>
                <CardDescription>Physical rooms used for timetabling and examinations.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <form onSubmit={facForm.handleSubmit((v) => addFacility.mutate(v))} className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <Label>Campus</Label>
                    <Select {...facForm.register("campus_id")}>
                      <option value="">Select campus...</option>
                      {(campusesQuery.data ?? []).map((c) => (
                        <option key={c.id} value={c.id}>{c.name}</option>
                      ))}
                    </Select>
                  </div>
                  <div>
                    <Label>Room Type</Label>
                    <Select {...facForm.register("facility_type")}>
                      <option value="workshop">Workshop</option>
                      <option value="laboratory">Laboratory</option>
                      <option value="computer_lab">Computer Lab</option>
                      <option value="classroom">Classroom</option>
                      <option value="lecture_hall">Lecture Hall</option>
                      <option value="exam_room">Exam Room</option>
                    </Select>
                  </div>
                  <div>
                    <Label>Code</Label>
                    <Input {...facForm.register("code")} placeholder="WKS-ELEC-1" />
                  </div>
                  <div>
                    <Label>Name &amp; Capacity</Label>
                    <div className="flex gap-2">
                      <Input {...facForm.register("name")} placeholder="Electrical Workshop 1" />
                      <Input type="number" className="w-20" {...facForm.register("capacity")} />
                    </div>
                  </div>
                  <div className="sm:col-span-2">
                    <Button type="submit" size="sm" disabled={addFacility.isPending}>Register Facility</Button>
                  </div>
                </form>

                <DataTable<FacilityRow>
                  data={facilitiesQuery.data ?? []}
                  columns={[
                    { key: "code", header: "Code", render: (f) => <span className="font-mono">{f.code}</span> },
                    { key: "name", header: "Name", render: (f) => f.name },
                    { key: "type", header: "Type", render: (f) => <Badge tone="info">{f.facility_type}</Badge> },
                    { key: "cap", header: "Cap", render: (f) => f.capacity },
                  ]}
                  pageSize={5}
                />
              </CardContent>
            </Card>
          </div>
          <div className="mt-6">
            <OrganizationStructureManager tenantId={tenantId} />
          </div>
          </ModuleGate>
        )}
      </div>
    </ModuleGate>
  );
}
