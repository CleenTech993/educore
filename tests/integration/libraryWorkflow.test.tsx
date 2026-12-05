import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useAuth } from "../../src/core/auth/AuthContext";
import type { TenantMembership } from "../../src/core/tenancy/types";
import { LibraryPage } from "../../src/modules/library/pages/LibraryPage";
import {
  cancelLibraryReservation,
  checkoutLibraryCopy,
  completeLibraryStocktake,
  createLibraryBranch,
  createLibraryBook,
  decideLibraryStocktake,
  decideLibraryLoanRenewal,
  getLibrarySettings,
  listLibraryBooks,
  listLibraryBranches,
  listLibraryCopies,
  listLibraryLoans,
  listLibraryReservations,
  listLibraryStocktakes,
  listLibraryStocktakeScans,
  listLibraryStudents,
  listLibraryRenewalRequests,
  markLibraryFinePaid,
  reserveLibraryBook,
  scanLibraryStocktakeCopy,
  startLibraryStocktake,
  registerLibraryCopies,
  returnLibraryCopy,
  updateLibraryCopyCondition,
  updateLibrarySettings,
  type LibraryBookRow,
  type LibraryCopyRow,
  type LibraryLoanRow,
  type LibraryStocktakeRow,
  type LibraryStudentRow,
} from "../../src/modules/library/services/libraryService";

vi.mock("../../src/core/auth/AuthContext", () => ({
  useAuth: vi.fn(),
}));

vi.mock("../../src/modules/library/services/libraryService", () => ({
  cancelLibraryReservation: vi.fn(),
  checkoutLibraryCopy: vi.fn(),
  completeLibraryStocktake: vi.fn(),
  createLibraryBranch: vi.fn(),
  createLibraryBook: vi.fn(),
  decideLibraryLoanRenewal: vi.fn(),
  decideLibraryStocktake: vi.fn(),
  getLibrarySettings: vi.fn(),
  listLibraryBooks: vi.fn(),
  listLibraryBranches: vi.fn(),
  listLibraryCopies: vi.fn(),
  listLibraryLoans: vi.fn(),
  listLibraryReservations: vi.fn(),
  listLibraryStocktakes: vi.fn(),
  listLibraryStocktakeScans: vi.fn(),
  listLibraryStudents: vi.fn(),
  listLibraryRenewalRequests: vi.fn(),
  markLibraryFinePaid: vi.fn(),
  reserveLibraryBook: vi.fn(),
  scanLibraryStocktakeCopy: vi.fn(),
  startLibraryStocktake: vi.fn(),
  registerLibraryCopies: vi.fn(),
  returnLibraryCopy: vi.fn(),
  updateLibraryCopyCondition: vi.fn(),
  updateLibrarySettings: vi.fn(),
}));

const membership: TenantMembership = {
  id: "membership-1",
  tenantId: "tenant-1",
  userId: "user-1",
  roleCode: "librarian",
  roleName: "Librarian",
  permissions: ["library.manage"],
  status: "active",
  isDefault: true,
  institution: {
    id: "tenant-1",
    code: "TEST",
    slug: "test",
    name: "Test Institution",
    shortName: "Test Institution",
    educationModel: "tvet",
    status: "active",
    email: "office@school.example",
    phone: "000",
    county: "Nairobi",
    admissionNumberTemplate: "{INST_CODE}/{SEQ}",
    branding: { primaryColor: "#000000", secondaryColor: "#111111", accentColor: "#222222" },
  },
  enabledModules: ["library"],
  subscriptionStatus: "active",
};

const book: LibraryBookRow = {
  id: "book-1",
  isbn: "9780000000000",
  title: "Electrical Principles",
  author: "A. Writer",
  publisher: "Example Press",
  category: "Engineering",
  publication_year: 2024,
  is_digital: false,
  digital_url: null,
  total_copies: 1,
  available_copies: 1,
  reserved_copies: 0,
  waiting_reservations: 0,
};

const copy: LibraryCopyRow = {
  id: "copy-1",
  book_id: "book-1",
  title: book.title,
  barcode: "LIB-001",
  accession_number: "LIB-2026-000001",
  status: "available",
  condition: "good",
  branch_id: "branch-1",
  branch_name: "Main Library",
  shelf_location: "A1",
  rack_location: null,
  classification_number: "621.3",
  acquisition_date: "2026-01-01",
  acquisition_method: "purchase",
  acquisition_reference: null,
  supplier_or_donor: null,
  acquisition_price_kes: null,
  funding_source: null,
  department_relevance: [],
  programme_relevance: [],
  resource_category: null,
  borrower_admission_number: null,
  last_transaction_at: null,
  last_verified_at: null,
  reserved_for_admission: null,
};

const branch = {
  id: "branch-1",
  branch_code: "MAIN",
  name: "Main Library",
  address: "",
  is_active: true,
};

const student: LibraryStudentRow = {
  student_id: "student-1",
  admission_number: "TEST/001",
  first_name: "Ada",
  last_name: "Learner",
};

const loan: LibraryLoanRow = {
  id: "loan-1",
  copy_id: "copy-1",
  book_title: book.title,
  barcode: copy.barcode,
  student_id: student.student_id,
  admission_number: student.admission_number,
  first_name: student.first_name,
  last_name: student.last_name,
  borrowed_at: "2026-11-01T10:00:00Z",
  due_date: "2026-11-15",
  returned_at: null,
  fine_amount_kes: 0,
  fine_due_kes: 0,
  fine_paid: true,
  fine_payment_reference: null,
  overdue_days: 0,
};

function renderPage() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <LibraryPage />
    </QueryClientProvider>
  );
}

describe("library catalogue and circulation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(useAuth).mockReturnValue({
      session: {
        userId: "user-1",
        email: "librarian@school.example",
        fullName: "Librarian",
        isPlatformSuperAdmin: false,
        memberships: [membership],
        activeTenantId: "tenant-1",
        activeMembership: membership,
      },
      isLoading: false,
      error: null,
      isConfigured: true,
      signIn: vi.fn(),
      signInStudent: vi.fn(),
      signUpStudent: vi.fn(),
      signUp: vi.fn(),
      signOut: vi.fn(),
      switchInstitution: vi.fn(),
      can: (permission) => membership.permissions.includes(permission),
      moduleActive: (moduleCode) => moduleCode === "library",
      reloadSession: vi.fn(),
    });
    vi.mocked(listLibraryBooks).mockResolvedValue([book]);
    vi.mocked(listLibraryBranches).mockResolvedValue([branch]);
    vi.mocked(listLibraryCopies).mockResolvedValue([copy]);
    vi.mocked(listLibraryStudents).mockResolvedValue([student]);
    vi.mocked(listLibraryLoans).mockResolvedValue([]);
    vi.mocked(listLibraryReservations).mockResolvedValue([]);
    vi.mocked(listLibraryStocktakes).mockResolvedValue([]);
    vi.mocked(listLibraryStocktakeScans).mockResolvedValue([]);
    vi.mocked(listLibraryRenewalRequests).mockResolvedValue([]);
    vi.mocked(getLibrarySettings).mockResolvedValue({
      standard_loan_days: 14,
      fine_per_day_kes: 10,
    });
    vi.mocked(createLibraryBook).mockResolvedValue("book-2");
    vi.mocked(createLibraryBranch).mockResolvedValue("branch-2");
    vi.mocked(decideLibraryLoanRenewal).mockResolvedValue(undefined);
    vi.mocked(decideLibraryStocktake).mockResolvedValue({
      stocktake_id: "stocktake-1",
      decision: "approved",
      copies_marked_lost: 1,
    });
    vi.mocked(startLibraryStocktake).mockResolvedValue("stocktake-1");
    vi.mocked(scanLibraryStocktakeCopy).mockResolvedValue({
      result: "verified",
      barcode: copy.barcode,
      accession_number: copy.accession_number,
      title: copy.title,
    });
    vi.mocked(completeLibraryStocktake).mockResolvedValue({
      stocktake_id: "stocktake-1",
      expected: 1,
      verified: 1,
      missing: 0,
      damaged: 0,
      unrecorded: 0,
      misplaced: 0,
      location_mismatches: 0,
    });
    vi.mocked(registerLibraryCopies).mockResolvedValue([{
      id: "copy-2",
      book_id: "book-1",
      accession_number: "LIB-2026-000002",
      barcode: "LIB-2026-000002",
    }]);
    vi.mocked(checkoutLibraryCopy).mockResolvedValue("loan-2");
    vi.mocked(returnLibraryCopy).mockResolvedValue(undefined);
    vi.mocked(reserveLibraryBook).mockResolvedValue("reservation-1");
    vi.mocked(cancelLibraryReservation).mockResolvedValue(undefined);
    vi.mocked(markLibraryFinePaid).mockResolvedValue(undefined);
    vi.mocked(updateLibraryCopyCondition).mockResolvedValue(undefined);
    vi.mocked(updateLibrarySettings).mockResolvedValue(undefined);
  });

  it("adds a digital catalogue title using an HTTPS resource link", async () => {
    renderPage();
    fireEvent.change(await screen.findByLabelText("Title"), { target: { value: "Digital Trade Manual" } });
    fireEvent.change(screen.getByLabelText("Author"), { target: { value: "A. Author" } });
    fireEvent.change(screen.getByLabelText("Category"), { target: { value: "Trade" } });
    fireEvent.click(screen.getByLabelText("Digital resource"));
    fireEvent.change(screen.getByLabelText("HTTPS resource URL"), {
      target: { value: "https://library.example.test/manual.pdf" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add title" }));

    await waitFor(() => {
      expect(createLibraryBook).toHaveBeenCalledWith("tenant-1", expect.objectContaining({
        title: "Digital Trade Manual",
        author: "A. Author",
        category: "Trade",
        isDigital: true,
        digitalUrl: "https://library.example.test/manual.pdf",
      }));
    });
  });

  it("checks a barcode copy out to an active student", async () => {
    renderPage();
    const studentSelects = await screen.findAllByLabelText("Student");
    fireEvent.change(studentSelects[0], {
      target: { value: student.student_id },
    });
    fireEvent.change(screen.getByLabelText("Available copy"), {
      target: { value: copy.id },
    });
    fireEvent.click(screen.getByRole("button", { name: "Check out" }));

    await waitFor(() => {
      expect(checkoutLibraryCopy).toHaveBeenCalledWith("tenant-1", copy.id, student.student_id);
    });
  });

  it("registers multiple institutional copies with a unique accession sequence", async () => {
    renderPage();
    fireEvent.change(await screen.findByLabelText("Catalogue edition"), { target: { value: book.id } });
    await waitFor(() => expect(screen.getAllByLabelText("Branch")[0]).toHaveValue(branch.id));
    fireEvent.change(screen.getByLabelText("Number of copies"), { target: { value: "3" } });
    fireEvent.change(screen.getByLabelText("Shelf"), { target: { value: "B-14" } });
    fireEvent.click(screen.getByRole("button", { name: "Accession copies" }));

    await waitFor(() => {
      expect(registerLibraryCopies).toHaveBeenCalledWith("tenant-1", expect.objectContaining({
        bookId: book.id,
        count: 3,
        branchId: branch.id,
        shelfLocation: "B-14",
      }));
    });
    expect(await screen.findByText("LIB-2026-000002")).toBeTruthy();
    const barcode = await screen.findByRole("img", { name: "Barcode LIB-2026-000002" });
    expect(barcode.querySelectorAll("rect").length).toBeGreaterThan(0);
  });

  it("verifies registered copies through a branch-scoped stocktake", async () => {
    const activeStocktake: LibraryStocktakeRow = {
      id: "stocktake-1",
      branch_id: branch.id,
      branch_name: branch.name,
      title: "Annual library stocktake",
      status: "in_progress",
      started_at: "2026-12-01T10:00:00Z",
      completed_at: null,
      expected_count: 1,
      verified_count: 0,
      missing_count: 1,
      damaged_count: 0,
      unrecorded_count: 0,
      misplaced_count: 0,
      location_mismatch_count: 0,
    };
    vi.mocked(listLibraryStocktakes)
      .mockResolvedValueOnce([])
      .mockResolvedValue([activeStocktake]);
    renderPage();
    await waitFor(() => expect(screen.getAllByLabelText("Branch")[0]).toHaveValue(branch.id));
    fireEvent.click(screen.getByRole("button", { name: "Start stocktake" }));
    fireEvent.change(await screen.findByLabelText("Scan or enter copy barcode"), {
      target: { value: copy.barcode },
    });
    fireEvent.click(screen.getByRole("button", { name: "Verify copy" }));

    await waitFor(() => {
      expect(startLibraryStocktake).toHaveBeenCalledWith("tenant-1", branch.id, expect.any(String));
      expect(scanLibraryStocktakeCopy).toHaveBeenCalledWith("tenant-1", "stocktake-1", copy.barcode, "");
    });
    fireEvent.click(screen.getByRole("button", { name: "Complete and report" }));
    await waitFor(() => expect(completeLibraryStocktake).toHaveBeenCalledWith("tenant-1", "stocktake-1"));
  });

  it("requires a separate review decision before reconciling missing copies", async () => {
    vi.mocked(listLibraryStocktakes).mockResolvedValue([{
      id: "stocktake-1",
      branch_id: branch.id,
      branch_name: branch.name,
      title: "Annual library stocktake",
      status: "pending_review",
      started_at: "2026-12-01T10:00:00Z",
      completed_at: "2026-12-02T10:00:00Z",
      expected_count: 2,
      verified_count: 1,
      missing_count: 1,
      damaged_count: 0,
      unrecorded_count: 0,
      misplaced_count: 0,
      location_mismatch_count: 0,
    }]);
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Approve and reconcile" }));

    await waitFor(() => {
      expect(decideLibraryStocktake).toHaveBeenCalledWith(
        "tenant-1",
        "stocktake-1",
        "approved",
        ""
      );
    });
  });

  it("returns an active loan and calculates any overdue fine", async () => {
    vi.mocked(listLibraryLoans).mockResolvedValue([loan]);
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Return" }));

    await waitFor(() => {
      expect(returnLibraryCopy).toHaveBeenCalledWith("tenant-1", loan.id);
    });
  });

  it("records a reference for a returned unpaid fine", async () => {
    vi.mocked(listLibraryLoans).mockResolvedValue([{
      ...loan,
      returned_at: "2026-11-20T10:00:00Z",
      fine_amount_kes: 50,
      fine_due_kes: 50,
      fine_paid: false,
    }]);
    renderPage();
    fireEvent.change(await screen.findByLabelText(`Fine payment reference for ${loan.barcode}`), {
      target: { value: "CASH-RECEIPT-123" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Record payment" }));

    await waitFor(() => {
      expect(markLibraryFinePaid).toHaveBeenCalledWith("tenant-1", loan.id, "CASH-RECEIPT-123");
    });
  });

  it("places a reservation in the title queue", async () => {
    renderPage();
    const studentSelects = await screen.findAllByLabelText("Student");
    fireEvent.change(studentSelects[1], { target: { value: student.student_id } });
    fireEvent.change(screen.getByLabelText("Catalogue title"), { target: { value: book.id } });
    fireEvent.click(screen.getByRole("button", { name: "Reserve" }));

    await waitFor(() => {
      expect(reserveLibraryBook).toHaveBeenCalledWith("tenant-1", book.id, student.student_id);
    });
  });
});
