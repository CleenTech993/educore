import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { DEFAULT_WEBSITE_CONFIG, type PublicInstitutionSiteBundle } from "../../src/modules/institutions/services/institutionWebsiteService";
import { SchoolWebsiteTemplate } from "../../src/modules/institutions/pages/SchoolWebsiteTemplate";

const sampleSite: PublicInstitutionSiteBundle = {
  institution: {
    id: "tenant-id",
    code: "NORTH",
    slug: "northstar",
    name: "Northstar Technical Institute",
    short_name: "Northstar",
    education_model: "tvet",
    logo_url: null,
    primary_color: "#1E3A8A",
    secondary_color: "#0F172A",
    accent_color: "#0284C7",
    email: "hello@northstar.example",
    phone: "+254700000000",
    county: "Nairobi",
    physical_address: "Nairobi, Kenya",
    tvet_cdacc_code: null,
    website_config: {
      ...DEFAULT_WEBSITE_CONFIG,
      hero_title: "Build your future at Northstar",
      hero_image_url: "https://northstar.example/campus.jpg",
    },
  },
  campuses: [{ id: "campus-id", name: "Main Campus", county: "Nairobi", address: "Nairobi", is_main: true }],
  departments: [{ id: "department-id", code: "ICT", name: "Computing", description: null }],
  programmes: [{ id: "programme-id", code: "DIP-ICT", name: "Diploma in ICT", level: "diploma", duration_months: 24, is_cbet: true }],
  intakes: [{ id: "intake-id", name: "January 2027", reporting_date: "2027-01-05" }],
  announcements: [{ id: "announcement-id", title: "January intake", body: "Applications are open.", published_at: "2026-12-01T00:00:00Z" }],
};

describe("public school website template", () => {
  it("renders institution branding and active academic content", () => {
    render(
      <MemoryRouter>
        <SchoolWebsiteTemplate site={sampleSite} />
      </MemoryRouter>
    );

    expect(screen.getByRole("heading", { name: "Build your future at Northstar" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Our Programmes" })).toBeInTheDocument();
    expect(screen.getByText("Diploma in ICT")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Latest Notices" })).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Northstar Technical Institute learning environment" })).toHaveAttribute(
      "src",
      "https://northstar.example/campus.jpg"
    );
  });

  it("respects the school's configured section visibility", () => {
    const customizedSite: PublicInstitutionSiteBundle = {
      ...sampleSite,
      institution: {
        ...sampleSite.institution,
        website_config: {
          ...sampleSite.institution.website_config,
          show_programmes: false,
          show_admissions_cta: false,
          show_announcements: false,
        },
      },
    };

    render(
      <MemoryRouter>
        <SchoolWebsiteTemplate site={customizedSite} />
      </MemoryRouter>
    );

    expect(screen.queryByRole("heading", { name: "Our Programmes" })).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Latest Notices" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Apply Online" })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Student Login" })).toHaveAttribute(
      "href",
      "/i/northstar/student-login"
    );
    expect(screen.queryByRole("link", { name: "Staff Login" })).not.toBeInTheDocument();
  });
});
