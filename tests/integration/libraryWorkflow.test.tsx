import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useAuth } from "../../src/core/auth/AuthContext";
import type { TenantMembership } from "../../src/core/tenancy/types";
import { LibraryPage } from "../../src/modules/library/pages/LibraryPage";
import {
  addLibraryCopy,
  cancelLibraryReservation,
  checkoutLibraryCopy,
  createLibraryBook,
  getLibrarySettings,
  listLibraryBooks,
  listLibraryCopies,
  listLibraryLoans,
  listLibraryReservations,
  listLibraryStudents,
  markLibraryFinePaid,
  reserveLibraryBook,
  returnLibraryCopy,
  updateLibraryCopyCondition,
  updateLibrarySettings,
  type LibraryBookRow,
  type LibraryCopyRow,
  type LibraryLoanRow,
  type LibraryStudentRow,
} from "../../src/modules/library/services/libraryService";

vi.mock("../../src/core/auth/AuthContext", () => ({
  useAuth: vi.fn(),
}));

vi.mock("../../src/modules/library/services/libraryService", () => ({
  addLibraryCopy: vi.fn(),
  cancelLibraryReservation: vi.fn(),
  checkoutLibraryCopy: vi.fn(),
  createLibraryBook: vi.fn(),
  getLibrarySettings: vi.fn(),
  listLibraryBooks: vi.fn(),
  listLibraryCopies: vi.fn(),
  listLibraryLoans: vi.fn(),
  listLibraryReservations: vi.fn(),
  listLibraryStudents: vi.fn(),
  markLibraryFinePaid: vi.fn(),
  reserveLibraryBook: vi.fn(),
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
  status: "available",
  reserved_for_admission: null,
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
    vi.mocked(listLibraryCopies).mockResolvedValue([copy]);
    vi.mocked(listLibraryStudents).mockResolvedValue([student]);
    vi.mocked(listLibraryLoans).mockResolvedValue([]);
    vi.mocked(listLibraryReservations).mockResolvedValue([]);
    vi.mocked(getLibrarySettings).mockResolvedValue({
      standard_loan_days: 14,
      fine_per_day_kes: 10,
    });
    vi.mocked(createLibraryBook).mockResolvedValue("book-2");
    vi.mocked(addLibraryCopy).mockResolvedValue("copy-2");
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
    const titleSelects = screen.getAllByLabelText("Catalogue title");
    fireEvent.change(studentSelects[1], { target: { value: student.student_id } });
    fireEvent.change(titleSelects[1], { target: { value: book.id } });
    fireEvent.click(screen.getByRole("button", { name: "Reserve" }));

    await waitFor(() => {
      expect(reserveLibraryBook).toHaveBeenCalledWith("tenant-1", book.id, student.student_id);
    });
  });
});
