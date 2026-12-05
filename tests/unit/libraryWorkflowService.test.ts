import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  cancelOwnLibraryReservation,
  decideLibraryStocktake,
  getStudentLibraryDashboard,
  requestLibraryLoanRenewal,
  reserveLibraryBookForSelf,
} from "../../src/modules/library/services/libraryService";
import { getSupabaseClient } from "../../src/core/configuration/supabaseClient";

vi.mock("../../src/core/configuration/supabaseClient", () => ({
  getSupabaseClient: vi.fn(),
}));

describe("library service workflows", () => {
  const rpc = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getSupabaseClient).mockReturnValue({ rpc } as never);
    rpc.mockResolvedValue({ data: [], error: null });
  });

  it("loads the current student's library dashboard without accepting an arbitrary student id", async () => {
    rpc.mockResolvedValueOnce({
      data: { books: [], loans: [], reservations: [] },
      error: null,
    });
    await expect(getStudentLibraryDashboard("tenant-1")).resolves.toEqual({
      books: [],
      loans: [],
      reservations: [],
    });
    expect(rpc).toHaveBeenCalledWith("get_student_library_dashboard", {
      p_tenant_id: "tenant-1",
    });
  });

  it("uses self-scoped reservation and renewal RPCs and cancels only by reservation id", async () => {
    rpc.mockResolvedValue({ data: "record-id", error: null });
    await reserveLibraryBookForSelf("tenant-1", "book-1");
    expect(rpc).toHaveBeenLastCalledWith("reserve_library_book_self", {
      p_tenant_id: "tenant-1",
      p_book_id: "book-1",
    });

    await cancelOwnLibraryReservation("tenant-1", "reservation-1");
    expect(rpc).toHaveBeenLastCalledWith("cancel_library_reservation_self", {
      p_tenant_id: "tenant-1",
      p_reservation_id: "reservation-1",
    });

    await requestLibraryLoanRenewal("tenant-1", "loan-1", "Exam week");
    expect(rpc).toHaveBeenLastCalledWith("request_library_loan_renewal", {
      p_tenant_id: "tenant-1",
      p_loan_id: "loan-1",
      p_request_note: "Exam week",
    });
  });

  it("rejects malformed self-service responses and missing tenant context", async () => {
    rpc.mockResolvedValueOnce({ data: { books: [] }, error: null });
    await expect(getStudentLibraryDashboard("tenant-1")).rejects.toThrow("invalid response");
    await expect(reserveLibraryBookForSelf("", "book-1")).rejects.toThrow("Active tenant context is required");
    expect(rpc).toHaveBeenCalledTimes(1);
  });

  it("submits a stocktake decision with a validated review result", async () => {
    rpc.mockResolvedValueOnce({
      data: { stocktake_id: "stocktake-1", decision: "approved", copies_marked_lost: 2 },
      error: null,
    });
    await expect(
      decideLibraryStocktake("tenant-1", "stocktake-1", "approved", "Verified report")
    ).resolves.toEqual({
      stocktake_id: "stocktake-1",
      decision: "approved",
      copies_marked_lost: 2,
    });
    expect(rpc).toHaveBeenCalledWith("decide_library_stocktake", {
      p_tenant_id: "tenant-1",
      p_stocktake_id: "stocktake-1",
      p_decision: "approved",
      p_note: "Verified report",
    });
  });
});
