import { beforeEach, describe, expect, it, vi } from "vitest";
import { getSupabaseClient } from "../../src/core/configuration/supabaseClient";
import { searchOpenLibrary } from "../../src/modules/library/services/openLibraryService";

vi.mock("../../src/core/configuration/supabaseClient", () => ({
  getSupabaseClient: vi.fn(),
}));

describe("Open Library Edge Function client", () => {
  const invoke = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getSupabaseClient).mockReturnValue({
      functions: { invoke },
    } as never);
    invoke.mockResolvedValue({
      data: { queryType: "query", query: "electrical", page: 1, pageSize: 10, total: 0, results: [] },
      error: null,
    });
  });

  it("passes the active tenant to the authenticated lookup function", async () => {
    await searchOpenLibrary("tenant-1", { type: "query", query: "electrical" });

    expect(invoke).toHaveBeenCalledWith("open-library-lookup", {
      body: { type: "query", query: "electrical", page: 1, pageSize: 10 },
      headers: { "x-tenant-id": "tenant-1" },
    });
  });

  it("rejects a missing tenant before invoking the Edge Function", async () => {
    await expect(searchOpenLibrary("", { type: "title", query: "Book" }))
      .rejects.toThrow("Active tenant context is required");
    expect(invoke).not.toHaveBeenCalled();
  });
});
