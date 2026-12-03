import { useState } from "react";
import { Input, Label } from "../../../shared/components/ui";
import { uploadInstitutionImage } from "../services/institutionAssetService";

interface InstitutionImageFieldProps {
  id: string;
  label: string;
  kind: "logo" | "hero";
  tenantId: string;
  value: string;
  onChange: (value: string) => void;
}

export function InstitutionImageField({
  id,
  label,
  kind,
  tenantId,
  value,
  onChange,
}: InstitutionImageFieldProps) {
  const [isUploading, setIsUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    setIsUploading(true);
    try {
      onChange(await uploadInstitutionImage(tenantId, kind, file));
    } catch (uploadError) {
      setError(uploadError instanceof Error ? uploadError.message : "Image upload failed.");
    } finally {
      setIsUploading(false);
    }
  };

  return (
    <div className="space-y-2">
      <Label htmlFor={`${id}-url`}>{label}</Label>
      <Input
        id={`${id}-url`}
        type="url"
        value={value}
        onChange={(event) => {
          setError(null);
          onChange(event.target.value);
        }}
        placeholder="Paste an HTTPS image link"
      />
      <div className="flex flex-wrap items-center gap-3">
        <Label htmlFor={id}>Choose image from this device</Label>
        <Input
          id={id}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          className="h-auto max-w-sm py-2 text-xs"
          disabled={isUploading || !tenantId}
          onChange={(event) => {
            void handleFile(event.target.files?.[0]);
            event.currentTarget.value = "";
          }}
        />
        <span className="text-[11px] text-slate-500">
          {isUploading ? "Uploading..." : "JPEG, PNG or WebP; up to 5 MB"}
        </span>
      </div>
      {error && <p role="alert" className="text-xs text-red-700">{error}</p>}
      {value && (
        <img
          src={value}
          alt={`${label} preview`}
          referrerPolicy="no-referrer"
          className={kind === "logo" ? "h-16 w-16 rounded border object-contain" : "h-28 w-full rounded border object-cover"}
        />
      )}
    </div>
  );
}
