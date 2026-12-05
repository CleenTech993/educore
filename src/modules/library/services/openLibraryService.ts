import { getSupabaseClient } from "../../../core/configuration/supabaseClient";
import { assertTenantContext } from "../../../shared/services/tenantQuery";
import {
  parseOpenLibraryLookupInput,
  parseOpenLibraryLookupResponse,
  type OpenLibraryLookupResponse,
  type OpenLibrarySearchField,
} from "../../../../supabase/functions/_shared/openLibrary";

export interface OpenLibraryLookupRequest {
  type: OpenLibrarySearchField;
  query: string;
  page?: number;
  pageSize?: number;
}

export class OpenLibraryLookupError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly status?: number,
    readonly retryAfterSeconds?: number
  ) {
    super(message);
    this.name = "OpenLibraryLookupError";
  }
}

export async function searchOpenLibrary(
  tenantId: string,
  request: OpenLibraryLookupRequest
): Promise<OpenLibraryLookupResponse> {
  assertTenantContext(tenantId);
  const input = parseOpenLibraryLookupInput(request);
  const { data, error } = await getSupabaseClient().functions.invoke<unknown>(
    "open-library-lookup",
    { body: input, headers: { "x-tenant-id": tenantId } }
  );
  if (error) {
    let responseError: Record<string, unknown> | null = null;
    const context = error.context;
    if (context instanceof Response) {
      try {
        const payload: unknown = await context.clone().json();
        if (typeof payload === "object" && payload !== null &&
            typeof (payload as Record<string, unknown>).error === "object") {
          responseError = (payload as { error: Record<string, unknown> }).error;
        }
      } catch {
        responseError = null;
      }
    }
    const code = typeof responseError?.code === "string" ? responseError.code : "lookup_failed";
    const message = typeof responseError?.message === "string"
      ? responseError.message
      : error.message;
    const retryAfterValue = responseError?.retryAfterSeconds;
    const retryAfterSeconds = typeof retryAfterValue === "number" && Number.isInteger(retryAfterValue)
      ? retryAfterValue
      : undefined;
    throw new OpenLibraryLookupError(
      message,
      code,
      context instanceof Response ? context.status : undefined,
      retryAfterSeconds
    );
  }
  return parseOpenLibraryLookupResponse(data);
}
