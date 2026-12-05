import { serve } from "https://deno.land/std@0.224.0/http/server.ts";
import { authenticateRequest, createServiceClient, corsHeaders, jsonResponse } from "../_shared/supabaseAdmin.ts";
import {
  mapOpenLibraryEdition,
  mapOpenLibrarySearchDocument,
  OpenLibraryInputError,
  parseOpenLibraryLookupInput,
  type OpenLibraryLookupResponse,
} from "../_shared/openLibrary.ts";

const OPEN_LIBRARY_ORIGIN = "https://openlibrary.org";
const REQUEST_TIMEOUT_MS = 7000;
const CACHE_TTL_HOURS = 12;

class UpstreamError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly retryAfterSeconds?: number
  ) {
    super(message);
  }
}

function applicationUserAgent(): string {
  const appName = Deno.env.get("OPEN_LIBRARY_APP_NAME")?.trim();
  const contact = Deno.env.get("OPEN_LIBRARY_CONTACT_EMAIL")?.trim();
  if (!appName || !/^[A-Za-z0-9][A-Za-z0-9 ._-]{1,63}$/.test(appName) ||
      !contact || contact.length > 254 ||
      !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(contact)) {
    throw new Error("Open Library application name and contact email are not configured.");
  }
  return `${appName} (${contact})`;
}

async function fetchJson(url: URL, userAgent: string): Promise<unknown> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      headers: { Accept: "application/json", "User-Agent": userAgent },
      signal: controller.signal,
      redirect: "error",
    });
    if (!response.ok) {
      const retryHeader = response.headers.get("Retry-After");
      const retryAfterSeconds = retryHeader && /^\d+$/.test(retryHeader)
        ? Math.min(Number(retryHeader), 3600)
        : undefined;
      throw new UpstreamError(
        response.status === 404 ? "not_found" : "upstream_error",
        response.status,
        retryAfterSeconds
      );
    }
    try {
      return await response.json();
    } catch {
      throw new UpstreamError("invalid_response", 502);
    }
  } catch (error) {
    if (error instanceof UpstreamError) throw error;
    if (controller.signal.aborted) throw new UpstreamError("timeout", 504);
    throw new UpstreamError("unavailable", 502);
  } finally {
    clearTimeout(timeout);
  }
}

async function fetchOptionalJson(url: URL, userAgent: string): Promise<unknown | null> {
  try {
    return await fetchJson(url, userAgent);
  } catch (error) {
    if (error instanceof UpstreamError && error.status === 404) return null;
    throw error;
  }
}

function responseError(
  status: number,
  code: string,
  message: string,
  retryAfterSeconds?: number
): Response {
  return jsonResponse({
    error: {
      code,
      message,
      ...(retryAfterSeconds === undefined ? {} : { retryAfterSeconds }),
    },
  }, status);
}

async function lookup(
  input: ReturnType<typeof parseOpenLibraryLookupInput>,
  userAgent: string
): Promise<OpenLibraryLookupResponse> {
  if (input.type !== "isbn") {
    const url = new URL("/search.json", OPEN_LIBRARY_ORIGIN);
    url.searchParams.set(input.type === "query" ? "q" : input.type, input.query);
    url.searchParams.set("page", String(input.page));
    url.searchParams.set("limit", String(input.pageSize));
    const payload = await fetchJson(url, userAgent);
    if (typeof payload !== "object" || payload === null || Array.isArray(payload)) {
      throw new UpstreamError("invalid_response", 502);
    }
    const data = payload as Record<string, unknown>;
    const docs = Array.isArray(data.docs) ? data.docs : [];
    return {
      queryType: input.type,
      query: input.query,
      page: input.page,
      pageSize: input.pageSize,
      total: Number.isSafeInteger(data.numFound) && (data.numFound as number) >= 0
        ? data.numFound as number
        : 0,
      results: docs
        .slice(0, input.pageSize)
        .map(mapOpenLibrarySearchDocument)
        .filter((book): book is NonNullable<typeof book> => book !== null),
    };
  }

  const editionUrl = new URL(
    `/isbn/${encodeURIComponent(input.query)}.json`,
    OPEN_LIBRARY_ORIGIN
  );
  const edition = await fetchOptionalJson(editionUrl, userAgent);
  if (!edition) {
    return {
      queryType: input.type,
      query: input.query,
      page: 1,
      pageSize: 1,
      total: 0,
      results: [],
    };
  }
  const editionRecord = typeof edition === "object" && edition !== null && !Array.isArray(edition)
    ? edition as Record<string, unknown>
    : null;
  if (!editionRecord) throw new UpstreamError("invalid_response", 502);

  const works = Array.isArray(editionRecord.works) ? editionRecord.works : [];
  const firstWork = works[0];
  const workKey = typeof firstWork === "object" && firstWork !== null &&
      !Array.isArray(firstWork) &&
      typeof (firstWork as Record<string, unknown>).key === "string"
    ? (firstWork as Record<string, unknown>).key as string
    : null;
  const safeWorkId = workKey && /^\/works\/OL[0-9]+W$/.test(workKey)
    ? workKey.slice("/works/".length)
    : null;
  const workUrl = safeWorkId
    ? new URL(`/works/${safeWorkId}.json`, OPEN_LIBRARY_ORIGIN)
    : null;
  const booksUrl = new URL("/api/books", OPEN_LIBRARY_ORIGIN);
  booksUrl.searchParams.set("bibkeys", `ISBN:${input.query}`);
  booksUrl.searchParams.set("format", "json");
  booksUrl.searchParams.set("jscmd", "data");

  const [work, booksResponse] = await Promise.all([
    workUrl ? fetchOptionalJson(workUrl, userAgent) : Promise.resolve(null),
    fetchOptionalJson(booksUrl, userAgent),
  ]);
  const booksRecord = typeof booksResponse === "object" && booksResponse !== null &&
      !Array.isArray(booksResponse)
    ? booksResponse as Record<string, unknown>
    : null;
  const books = booksRecord?.[`ISBN:${input.query}`] ?? null;
  const result = mapOpenLibraryEdition(edition, work, books, input.query);
  if (!result) throw new UpstreamError("invalid_response", 502);
  return {
    queryType: input.type,
    query: input.query,
    page: 1,
    pageSize: 1,
    total: 1,
    results: [result],
  };
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") {
    return responseError(405, "method_not_allowed", "Use POST for Open Library lookups.");
  }

  let authenticated: Awaited<ReturnType<typeof authenticateRequest>>;
  try {
    authenticated = await authenticateRequest(req);
  } catch (error) {
    const detail = error instanceof Error ? error.message : "";
    if (/authorization|unauthorized/i.test(detail)) {
      return responseError(401, "unauthorized", "Sign in to search Open Library.");
    }
    return responseError(503, "service_unavailable", "The lookup service is unavailable.");
  }
  const { userClient } = authenticated;

  const tenantId = req.headers.get("x-tenant-id")?.trim() ?? "";
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(tenantId)) {
    return responseError(400, "invalid_tenant", "Select an active institution before searching.");
  }
  const { error: accessError } = await userClient.rpc("assert_library_open_library_access", {
    p_tenant_id: tenantId,
  });
  if (accessError) {
    return responseError(403, "permission_denied", "Library metadata search access is required.");
  }

  let input: ReturnType<typeof parseOpenLibraryLookupInput>;
  try {
    const contentLength = Number(req.headers.get("Content-Length") ?? 0);
    if (contentLength > 8192) {
      return responseError(413, "request_too_large", "The request is too large.");
    }
    input = parseOpenLibraryLookupInput(await req.json());
  } catch (error) {
    const message = error instanceof OpenLibraryInputError
      ? error.message
      : "Send a valid JSON request.";
    return responseError(400, "invalid_request", message);
  }

  let userAgent: string;
  try {
    userAgent = applicationUserAgent();
  } catch {
    return responseError(503, "configuration_error", "The lookup service is not configured.");
  }

  let serviceClient: ReturnType<typeof createServiceClient>;
  try {
    serviceClient = createServiceClient();
  } catch {
    return responseError(503, "cache_unavailable", "The lookup service is not configured.");
  }
  const cacheKey = `${input.type}:${input.query.toLowerCase()}:${input.page}:${input.pageSize}`;
  const { data: cachedRow, error: cacheReadError } = await serviceClient
    .from("library_openlibrary_cache")
    .select("payload")
    .eq("tenant_id", tenantId)
    .eq("cache_key", cacheKey)
    .gt("expires_at", new Date().toISOString())
    .maybeSingle();
  if (cacheReadError) {
    console.error("Open Library cache read failed.", cacheReadError.message);
    return responseError(503, "cache_unavailable", "Open Library lookup cache is unavailable.");
  }
  if (cachedRow) {
    try {
      return jsonResponse(parseOpenLibraryLookupResponse(cachedRow.payload));
    } catch (error) {
      console.error("Discarding invalid cached Open Library response.", error);
      const { error: deleteError } = await serviceClient
        .from("library_openlibrary_cache")
        .delete()
        .eq("tenant_id", tenantId)
        .eq("cache_key", cacheKey);
      if (deleteError) {
        console.error("Invalid Open Library cache entry could not be removed.", deleteError.message);
        return responseError(503, "cache_unavailable", "Open Library lookup cache is unavailable.");
      }
    }
  }

  try {
    const result = await lookup(input, userAgent);
    const { error: cacheWriteError } = await serviceClient
      .from("library_openlibrary_cache")
      .upsert({
        tenant_id: tenantId,
        cache_key: cacheKey,
        payload: result,
        expires_at: new Date(Date.now() + CACHE_TTL_HOURS * 60 * 60 * 1000).toISOString(),
        retrieved_at: new Date().toISOString(),
      }, { onConflict: "tenant_id,cache_key" });
    if (cacheWriteError) {
      console.error("Open Library response could not be cached.", cacheWriteError.message);
      return responseError(503, "cache_unavailable", "Open Library lookup completed, but its result could not be stored.");
    }
    return jsonResponse(result);
  } catch (error) {
    if (error instanceof UpstreamError) {
      if (error.status === 404) {
        return responseError(502, "upstream_error", "Open Library returned an unexpected response.");
      }
      if (error.status === 429) {
        return responseError(
          429,
          "rate_limited",
          "Open Library is receiving too many requests. Please retry shortly.",
          error.retryAfterSeconds
        );
      }
      if (error.status === 504) {
        return responseError(504, "upstream_timeout", "Open Library took too long to respond.");
      }
      return responseError(502, "upstream_error", "Open Library is temporarily unavailable.");
    }
    return responseError(502, "upstream_error", "Open Library is temporarily unavailable.");
  }
});
