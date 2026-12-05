import { getSupabaseClient } from "../../../core/configuration/supabaseClient";
import { assertTenantContext } from "../../../shared/services/tenantQuery";
import type { OpenLibraryBook } from "../../../../supabase/functions/_shared/openLibrary";

export interface LibraryBookRow {
  id: string;
  isbn: string | null;
  title: string;
  author: string;
  publisher: string | null;
  category: string;
  publication_year: number | null;
  is_digital: boolean;
  digital_url: string | null;
  total_copies: number;
  available_copies: number;
  reserved_copies: number;
  waiting_reservations: number;
  subtitle?: string | null;
  edition_label?: string | null;
  language_codes?: string[];
  subjects?: string[];
  description?: string | null;
  open_library_work_id?: string | null;
  open_library_edition_id?: string | null;
  external_cover_url?: string | null;
  metadata_provider?: string | null;
  metadata_retrieved_at?: string | null;
  number_of_pages?: number | null;
  first_published_year?: number | null;
}

export interface LibraryBookDuplicateRow {
  book_id: string;
  title: string;
  author: string;
  isbn: string | null;
  open_library_edition_id: string | null;
  match_reason: string;
}

export interface LibraryCopyRow {
  id: string;
  book_id: string;
  title: string;
  barcode: string;
  accession_number: string;
  status: "available" | "borrowed" | "reserved" | "lost" | "damaged" | "under_repair" | "under_processing" | "withdrawn" | "archived";
  condition: "new" | "good" | "fair" | "poor" | "damaged";
  branch_id: string;
  branch_name: string;
  shelf_location: string | null;
  rack_location: string | null;
  classification_number: string | null;
  acquisition_date: string | null;
  acquisition_method: "purchase" | "donation" | "transfer" | "other";
  acquisition_reference: string | null;
  supplier_or_donor: string | null;
  acquisition_price_kes: number | null;
  funding_source: string | null;
  department_relevance: string[];
  programme_relevance: string[];
  resource_category: string | null;
  borrower_admission_number: string | null;
  last_transaction_at: string | null;
  last_verified_at: string | null;
  reserved_for_admission: string | null;
}

export interface LibraryBranchRow {
  id: string;
  branch_code: string;
  name: string;
  address: string;
  is_active: boolean;
}

export interface LibraryStocktakeRow {
  id: string;
  branch_id: string;
  branch_name: string;
  title: string;
  status: "in_progress" | "pending_review" | "approved" | "rejected" | "cancelled";
  started_at: string;
  completed_at: string | null;
  expected_count: number;
  verified_count: number;
  missing_count: number;
  damaged_count: number;
  unrecorded_count: number;
  misplaced_count: number;
  location_mismatch_count: number;
}

export interface LibraryStocktakeScanRow {
  id: string;
  barcode: string;
  accession_number: string | null;
  title: string | null;
  scan_result: "verified" | "duplicate" | "unrecorded" | "misplaced" | "unexpected";
  scanned_at: string;
}

export interface LibraryStocktakeSummary {
  stocktake_id: string;
  expected: number;
  verified: number;
  missing: number;
  damaged: number;
  unrecorded: number;
  misplaced: number;
  location_mismatches: number;
}

export interface StudentLibraryBook {
  id: string;
  title: string;
  author: string;
  publisher: string | null;
  category: string;
  isbn: string | null;
  edition_label: string | null;
  external_cover_url: string | null;
  description: string | null;
  publication_year: number | null;
  language_codes: string[];
  subjects: string[];
  available_copies: number;
  total_copies: number;
}

export interface StudentLibraryLoan {
  id: string;
  book_id: string;
  due_date: string;
  borrowed_at: string;
  returned_at: string | null;
  fine_amount_kes: number;
  fine_due_kes: number;
  fine_paid: boolean;
  renewal_count: number;
  barcode: string;
  accession_number: string;
  title: string;
  overdue_days: number;
  renewal_request_status: string;
}

export interface StudentLibraryReservation {
  id: string;
  book_id: string;
  title: string;
  status: "waiting" | "ready";
  created_at: string;
  ready_at: string | null;
  accession_number: string | null;
  barcode: string | null;
}

export interface StudentLibraryDashboard {
  books: StudentLibraryBook[];
  loans: StudentLibraryLoan[];
  reservations: StudentLibraryReservation[];
}

export interface LibraryRenewalRequest {
  id: string;
  loan_id: string;
  copy_id: string;
  book_title: string;
  barcode: string;
  admission_number: string;
  student_name: string;
  request_note: string;
  status: "requested" | "approved" | "rejected" | "cancelled";
  requested_at: string;
}

export interface LibraryAccessionResult {
  id: string;
  book_id: string;
  accession_number: string;
  barcode: string;
}

export interface LibraryStudentRow {
  student_id: string;
  admission_number: string;
  first_name: string;
  last_name: string;
}

export interface LibraryLoanRow {
  id: string;
  copy_id: string;
  book_title: string;
  barcode: string;
  student_id: string | null;
  admission_number: string | null;
  first_name: string | null;
  last_name: string | null;
  borrowed_at: string;
  due_date: string;
  returned_at: string | null;
  fine_amount_kes: number;
  fine_due_kes: number;
  fine_paid: boolean;
  fine_payment_reference: string | null;
  overdue_days: number;
}

export interface LibraryReservationRow {
  id: string;
  book_id: string;
  book_title: string;
  student_id: string;
  admission_number: string;
  first_name: string;
  last_name: string;
  reserved_copy_id: string | null;
  status: "waiting" | "ready" | "fulfilled" | "cancelled";
  created_at: string;
  ready_at: string | null;
}

export interface LibrarySettings {
  standard_loan_days: number;
  fine_per_day_kes: number;
}

async function libraryRows<T>(
  tenantId: string,
  functionName: string,
  extraParams: Record<string, unknown> = {}
): Promise<T[]> {
  assertTenantContext(tenantId);
  const { data, error } = await getSupabaseClient().rpc(functionName, {
    p_tenant_id: tenantId,
    ...extraParams,
  });
  if (error) throw new Error(error.message);
  return (data ?? []) as T[];
}

async function libraryMutation<T>(
  tenantId: string,
  functionName: string,
  extraParams: Record<string, unknown> = {}
): Promise<T> {
  assertTenantContext(tenantId);
  const { data, error } = await getSupabaseClient().rpc(functionName, {
    p_tenant_id: tenantId,
    ...extraParams,
  });
  if (error) throw new Error(error.message);
  return data as T;
}

async function libraryId(
  tenantId: string,
  functionName: string,
  extraParams: Record<string, unknown>
): Promise<string> {
  const result = await libraryMutation<unknown>(tenantId, functionName, extraParams);
  if (typeof result !== "string") throw new Error(`${functionName} returned no record ID.`);
  return result;
}

export const listLibraryBooks = (tenantId: string) =>
  libraryRows<LibraryBookRow>(tenantId, "list_library_catalogue_with_metadata");

export const listLibraryCopies = (tenantId: string) =>
  libraryRows<LibraryCopyRow>(tenantId, "list_library_copy_register");

export const listLibraryBranches = (tenantId: string) =>
  libraryRows<LibraryBranchRow>(tenantId, "list_library_branches");

export const listLibraryStocktakes = (tenantId: string) =>
  libraryRows<LibraryStocktakeRow>(tenantId, "list_library_stocktakes");

export const listLibraryStocktakeScans = (tenantId: string, stocktakeId: string) =>
  libraryRows<LibraryStocktakeScanRow>(tenantId, "list_library_stocktake_scans", {
    p_stocktake_id: stocktakeId,
  });

export const listLibraryRenewalRequests = (tenantId: string) =>
  libraryRows<LibraryRenewalRequest>(tenantId, "list_library_renewal_requests");

export async function getStudentLibraryDashboard(tenantId: string): Promise<StudentLibraryDashboard> {
  const dashboard = await libraryMutation<unknown>(tenantId, "get_student_library_dashboard");
  if (typeof dashboard !== "object" || dashboard === null || Array.isArray(dashboard)) {
    throw new Error("Student library returned an invalid response.");
  }
  const response = dashboard as Record<string, unknown>;
  if (!Array.isArray(response.books) || !Array.isArray(response.loans) || !Array.isArray(response.reservations)) {
    throw new Error("Student library returned an invalid response.");
  }
  return {
    books: response.books as StudentLibraryBook[],
    loans: response.loans as StudentLibraryLoan[],
    reservations: response.reservations as StudentLibraryReservation[],
  };
}

export function reserveLibraryBookForSelf(tenantId: string, bookId: string): Promise<string> {
  return libraryId(tenantId, "reserve_library_book_self", { p_book_id: bookId });
}

export async function cancelOwnLibraryReservation(tenantId: string, reservationId: string): Promise<void> {
  await libraryMutation<null>(tenantId, "cancel_library_reservation_self", {
    p_reservation_id: reservationId,
  });
}

export function requestLibraryLoanRenewal(
  tenantId: string,
  loanId: string,
  note: string
): Promise<string> {
  return libraryId(tenantId, "request_library_loan_renewal", {
    p_loan_id: loanId,
    p_request_note: note.trim(),
  });
}
export const listLibraryStudents = (tenantId: string) =>
  libraryRows<LibraryStudentRow>(tenantId, "list_library_students");

export const listLibraryLoans = (tenantId: string) =>
  libraryRows<LibraryLoanRow>(tenantId, "list_library_loans");

export const listLibraryReservations = (tenantId: string) =>
  libraryRows<LibraryReservationRow>(tenantId, "list_library_reservations");

export async function getLibrarySettings(tenantId: string): Promise<LibrarySettings> {
  const [settings] = await libraryRows<LibrarySettings>(tenantId, "get_library_settings");
  if (!settings) throw new Error("Library settings were not returned for this institution.");
  return settings;
}

export async function decideLibraryLoanRenewal(
  tenantId: string,
  requestId: string,
  decision: "approved" | "rejected",
  note: string
): Promise<void> {
  await libraryMutation<null>(tenantId, "decide_library_loan_renewal", {
    p_request_id: requestId,
    p_decision: decision,
    p_note: note.trim() || null,
  });
}

export function createLibraryBook(tenantId: string, input: {
  isbn: string;
  title: string;
  author: string;
  publisher: string;
  category: string;
  publicationYear: number | null;
  isDigital: boolean;
  digitalUrl: string;
}): Promise<string> {
  return libraryId(tenantId, "create_library_book", {
    p_isbn: input.isbn || null,
    p_title: input.title,
    p_author: input.author,
    p_publisher: input.publisher || null,
    p_category: input.category,
    p_publication_year: input.publicationYear,
    p_is_digital: input.isDigital,
    p_digital_url: input.digitalUrl || null,
  });
}

export function findLibraryBookDuplicates(
  tenantId: string,
  input: { isbn: string; editionId: string | null; title: string; author: string }
): Promise<LibraryBookDuplicateRow[]> {
  return libraryRows<LibraryBookDuplicateRow>(tenantId, "find_library_book_duplicates", {
    p_isbn: input.isbn || null,
    p_open_library_edition_id: input.editionId,
    p_title: input.title,
    p_author: input.author,
  });
}

export function createLibraryBookFromOpenLibrary(tenantId: string, input: {
  isbn: string;
  title: string;
  author: string;
  publisher: string;
  category: string;
  publicationYear: number | null;
  metadata: OpenLibraryBook;
}): Promise<string> {
  return libraryId(tenantId, "create_library_book_from_open_library", {
    p_isbn: input.isbn || null,
    p_title: input.title,
    p_author: input.author,
    p_publisher: input.publisher || null,
    p_category: input.category,
    p_publication_year: input.publicationYear,
    p_metadata: input.metadata,
  });
}

export function addLibraryCopy(tenantId: string, bookId: string, barcode: string): Promise<string> {
  return libraryId(tenantId, "add_library_copy", {
    p_book_id: bookId,
    p_barcode: barcode,
  });
}

export async function createLibraryBranch(
  tenantId: string,
  input: { code: string; name: string; address: string }
): Promise<string> {
  return libraryId(tenantId, "create_library_branch", {
    p_branch_code: input.code.trim(),
    p_name: input.name.trim(),
    p_address: input.address.trim(),
  });
}

export async function registerLibraryCopies(tenantId: string, input: {
  bookId: string;
  count: number;
  branchId: string;
  shelfLocation: string;
  rackLocation: string;
  classificationNumber: string;
  acquisitionDate: string | null;
  acquisitionMethod: "purchase" | "donation" | "transfer" | "other";
  acquisitionReference: string;
  supplierOrDonor: string;
  acquisitionPriceKes: number | null;
  fundingSource: string;
  departmentRelevance: string[];
  programmeRelevance: string[];
  resourceCategory: string;
  condition: "new" | "good" | "fair" | "poor" | "damaged";
}): Promise<LibraryAccessionResult[]> {
  const result = await libraryMutation<unknown>(tenantId, "register_library_copies", {
    p_book_id: input.bookId,
    p_count: input.count,
    p_branch_id: input.branchId,
    p_shelf_location: input.shelfLocation.trim() || null,
    p_rack_location: input.rackLocation.trim() || null,
    p_classification_number: input.classificationNumber.trim() || null,
    p_acquisition_date: input.acquisitionDate || null,
    p_acquisition_method: input.acquisitionMethod,
    p_acquisition_reference: input.acquisitionReference.trim() || null,
    p_supplier_or_donor: input.supplierOrDonor.trim() || null,
    p_acquisition_price_kes: input.acquisitionPriceKes,
    p_funding_source: input.fundingSource.trim() || null,
    p_department_relevance: input.departmentRelevance,
    p_programme_relevance: input.programmeRelevance,
    p_resource_category: input.resourceCategory.trim() || null,
    p_condition: input.condition,
  });
  if (!Array.isArray(result) || result.some((copy) =>
    typeof copy !== "object" || copy === null
      || typeof (copy as Record<string, unknown>).id !== "string"
      || typeof (copy as Record<string, unknown>).accession_number !== "string"
      || typeof (copy as Record<string, unknown>).barcode !== "string"
  )) {
    throw new Error("register_library_copies returned an invalid accession list.");
  }
  return result as LibraryAccessionResult[];
}

export function startLibraryStocktake(tenantId: string, branchId: string, title: string): Promise<string> {
  return libraryId(tenantId, "start_library_stocktake", {
    p_branch_id: branchId,
    p_title: title.trim(),
  });
}

export async function scanLibraryStocktakeCopy(
  tenantId: string,
  stocktakeId: string,
  barcode: string,
  observedShelfLocation: string
): Promise<{ result: LibraryStocktakeScanRow["scan_result"]; barcode: string; accession_number: string | null; title: string | null }> {
  const result = await libraryMutation<unknown>(tenantId, "scan_library_stocktake_copy", {
    p_stocktake_id: stocktakeId,
    p_barcode: barcode.trim(),
    p_observed_shelf_location: observedShelfLocation.trim() || null,
  });
  if (typeof result !== "object" || result === null || Array.isArray(result)) {
    throw new Error("Stocktake scan returned an invalid response.");
  }
  const response = result as Record<string, unknown>;
  if (!["verified", "duplicate", "unrecorded", "misplaced", "unexpected"].includes(String(response.result)) ||
      typeof response.barcode !== "string" ||
      !(response.accession_number === null || typeof response.accession_number === "string") ||
      !(response.title === null || typeof response.title === "string")) {
    throw new Error("Stocktake scan returned an invalid response.");
  }
  return {
    result: response.result as LibraryStocktakeScanRow["scan_result"],
    barcode: response.barcode,
    accession_number: response.accession_number,
    title: response.title,
  };
}

export async function completeLibraryStocktake(tenantId: string, stocktakeId: string): Promise<LibraryStocktakeSummary> {
  const result = await libraryMutation<unknown>(tenantId, "complete_library_stocktake", {
    p_stocktake_id: stocktakeId,
  });
  if (typeof result !== "object" || result === null || Array.isArray(result)) {
    throw new Error("Stocktake completion returned an invalid summary.");
  }
  const summary = result as Record<string, unknown>;
  const fields = ["expected", "verified", "missing", "damaged", "unrecorded", "misplaced", "location_mismatches"];
  if (typeof summary.stocktake_id !== "string" ||
      fields.some((field) => typeof summary[field] !== "number" || !Number.isInteger(summary[field]))) {
    throw new Error("Stocktake completion returned an invalid summary.");
  }
  const count = (field: string) => {
    const value = summary[field];
    if (typeof value !== "number" || !Number.isInteger(value)) {
      throw new Error("Stocktake completion returned an invalid summary.");
    }
    return value;
  };
  return {
    stocktake_id: summary.stocktake_id,
    expected: count("expected"),
    verified: count("verified"),
    missing: count("missing"),
    damaged: count("damaged"),
    unrecorded: count("unrecorded"),
    misplaced: count("misplaced"),
    location_mismatches: count("location_mismatches"),
  };
}

export async function decideLibraryStocktake(
  tenantId: string,
  stocktakeId: string,
  decision: "approved" | "rejected",
  note: string
): Promise<{ stocktake_id: string; decision: "approved" | "rejected"; copies_marked_lost: number }> {
  const result = await libraryMutation<unknown>(tenantId, "decide_library_stocktake", {
    p_stocktake_id: stocktakeId,
    p_decision: decision,
    p_note: note.trim() || null,
  });
  if (typeof result !== "object" || result === null || Array.isArray(result)) {
    throw new Error("Stocktake review returned an invalid response.");
  }
  const response = result as Record<string, unknown>;
  if (typeof response.stocktake_id !== "string" ||
      response.decision !== decision ||
      typeof response.copies_marked_lost !== "number" ||
      !Number.isInteger(response.copies_marked_lost) ||
      response.copies_marked_lost < 0) {
    throw new Error("Stocktake review returned an invalid response.");
  }
  return {
    stocktake_id: response.stocktake_id,
    decision,
    copies_marked_lost: response.copies_marked_lost,
  };
}

export async function checkoutLibraryCopy(
  tenantId: string,
  copyId: string,
  studentId: string
): Promise<string> {
  return libraryId(tenantId, "checkout_library_copy", {
    p_copy_id: copyId,
    p_student_id: studentId,
  });
}

export async function returnLibraryCopy(tenantId: string, loanId: string): Promise<void> {
  await libraryMutation<null>(tenantId, "return_library_copy", { p_loan_id: loanId });
}

export async function updateLibraryCopyCondition(
  tenantId: string,
  copyId: string,
  status: "available" | "lost" | "damaged"
): Promise<void> {
  await libraryMutation<null>(tenantId, "update_library_copy_condition", {
    p_copy_id: copyId,
    p_status: status,
  });
}

export function reserveLibraryBook(tenantId: string, bookId: string, studentId: string): Promise<string> {
  return libraryId(tenantId, "reserve_library_book", {
    p_book_id: bookId,
    p_student_id: studentId,
  });
}

export async function cancelLibraryReservation(tenantId: string, reservationId: string): Promise<void> {
  await libraryMutation<null>(tenantId, "cancel_library_reservation", {
    p_reservation_id: reservationId,
  });
}

export async function markLibraryFinePaid(
  tenantId: string,
  loanId: string,
  paymentReference: string
): Promise<void> {
  await libraryMutation<null>(tenantId, "mark_library_fine_paid", {
    p_loan_id: loanId,
    p_payment_reference: paymentReference,
  });
}

export async function updateLibrarySettings(
  tenantId: string,
  settings: LibrarySettings
): Promise<void> {
  await libraryMutation<null>(tenantId, "update_library_settings", {
    p_standard_loan_days: settings.standard_loan_days,
    p_fine_per_day_kes: settings.fine_per_day_kes,
  });
}
