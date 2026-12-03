import { getSupabaseClient } from "../../../core/configuration/supabaseClient";
import { assertTenantContext } from "../../../shared/services/tenantQuery";

export async function uploadInstitutionImage(
  tenantId: string,
  kind: "logo" | "hero",
  file: File
): Promise<string> {
  assertTenantContext(tenantId);

  const allowedTypes: Record<string, string> = {
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
  };
  const extension = allowedTypes[file.type];

  if (!extension) {
    throw new Error("Choose a JPEG, PNG, or WebP image.");
  }
  if (file.size > 5 * 1024 * 1024) {
    throw new Error("Image must be 5 MB or smaller.");
  }

  const path = `${tenantId}/${kind}-${crypto.randomUUID()}.${extension}`;
  const client = getSupabaseClient();
  const { error } = await client.storage.from("institution-assets").upload(path, file, {
    cacheControl: "3600",
    contentType: file.type,
    upsert: false,
  });

  if (error) {
    throw new Error(
      error.message.includes("Bucket not found")
        ? "Institution image storage is not configured. Apply migration 0020_institution_asset_storage.sql and enable Supabase Storage."
        : error.message
    );
  }

  return client.storage.from("institution-assets").getPublicUrl(path).data.publicUrl;
}
