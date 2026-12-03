import { getSupabaseClient } from "../../../core/configuration/supabaseClient";
import { assertTenantContext } from "../../../shared/services/tenantQuery";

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
}

export interface LibraryCopyRow {
  id: string;
  book_id: string;
  title: string;
  barcode: string;
  status: "available" | "borrowed" | "reserved" | "lost" | "damaged";
  reserved_for_admission: string | null;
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
  libraryRows<LibraryBookRow>(tenantId, "list_library_catalogue");

export const listLibraryCopies = (tenantId: string) =>
  libraryRows<LibraryCopyRow>(tenantId, "list_library_copies");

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

export function addLibraryCopy(tenantId: string, bookId: string, barcode: string): Promise<string> {
  return libraryId(tenantId, "add_library_copy", {
    p_book_id: bookId,
    p_barcode: barcode,
  });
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
