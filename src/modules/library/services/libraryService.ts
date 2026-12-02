import { fetchTenantRows, insertTenantRow } from "../../../shared/services/tenantQuery";

export interface LibraryBookRow {
  id: string;
  tenant_id: string;
  isbn: string | null;
  title: string;
  author: string;
  category: string;
  is_digital: boolean;
}

export interface LibraryLoanRow {
  id: string;
  tenant_id: string;
  copy_id: string;
  borrower_user_id: string;
  borrowed_at: string;
  due_date: string;
  returned_at: string | null;
  fine_amount_kes: number;
}

export const listLibraryBooks = (tenantId: string) => fetchTenantRows<LibraryBookRow>(tenantId, "library_books");
export const listLibraryLoans = (tenantId: string) =>
  fetchTenantRows<LibraryLoanRow>(tenantId, "library_loans", "*", { column: "borrowed_at", ascending: false });

export const addLibraryBook = (
  tenantId: string,
  input: { title: string; author: string; category: string; isbn?: string; is_digital: boolean }
) => insertTenantRow<LibraryBookRow>(tenantId, "library_books", input);
