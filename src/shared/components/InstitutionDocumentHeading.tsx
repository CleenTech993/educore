import { useState } from "react";
import type { Institution } from "../../core/tenancy/types";

interface InstitutionDocumentHeadingProps {
  institution: Institution;
  compact?: boolean;
}

function postalLabel(value: string): string {
  return /p\.?\s*o\.?\s*box/i.test(value) ? value : `P.O. Box ${value}`;
}

export function InstitutionDocumentHeading({
  institution,
  compact = false,
}: InstitutionDocumentHeadingProps) {
  const [failedLogoUrl, setFailedLogoUrl] = useState<string | null>(null);
  const primaryColor = institution.branding.primaryColor || "#1E3A8A";
  const logoUrl = institution.branding.logoUrl;
  const postalAddress = institution.postalAddress?.trim();
  const address = [
    postalAddress ? postalLabel(postalAddress) : "",
    institution.physicalAddress?.trim(),
    institution.county?.trim(),
  ].filter(Boolean).join(" · ");
  const initials = (institution.shortName || institution.name)
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0])
    .join("")
    .toUpperCase();

  return (
    <div
      className={`flex items-center ${compact ? "gap-2" : "gap-4 border-b-2 pb-3"}`}
      style={compact ? undefined : { borderColor: primaryColor }}
    >
      {logoUrl && failedLogoUrl !== logoUrl ? (
        <img
          src={logoUrl}
          alt={`${institution.name} logo`}
          data-institution-logo="true"
          className={`${compact ? "h-8 w-8" : "h-16 w-16"} shrink-0 rounded bg-white object-contain p-0.5`}
          onError={() => setFailedLogoUrl(logoUrl)}
        />
      ) : (
        <div
          aria-label={`${institution.name} logo`}
          className={`${compact ? "h-8 w-8 text-xs" : "h-16 w-16 text-lg"} flex shrink-0 items-center justify-center rounded border-2 bg-white font-bold`}
          style={{ borderColor: primaryColor, color: primaryColor }}
        >
          {initials || institution.code.slice(0, 2)}
        </div>
      )}
      <div className="min-w-0">
        <p
          className={`${compact ? "text-[9px]" : "text-lg"} font-bold uppercase leading-tight`}
          style={{ color: primaryColor }}
        >
          {institution.name}
        </p>
        <p className={`${compact ? "text-[5.5px]" : "text-[9px]"} leading-tight text-slate-600`}>
          {[address, `Email: ${institution.email} · Tel: ${institution.phone}`].filter(Boolean).map((line, index) => (
            <span className="block" key={index}>{line}</span>
          ))}
        </p>
      </div>
    </div>
  );
}
