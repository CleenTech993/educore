import { Link, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { tryGetSupabaseClient } from "../../../core/configuration/supabaseClient";
import { Button } from "../../../shared/components/ui";
import { ErrorState, LoadingState } from "../../../shared/components/PageStates";
import { fetchPublicInstitutionWebsite } from "../services/institutionWebsiteService";
import { SchoolWebsiteTemplate } from "./SchoolWebsiteTemplate";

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

  return <SchoolWebsiteTemplate site={siteQuery.data} />;
}
