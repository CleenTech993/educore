import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "../../../core/auth/AuthContext";
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Input } from "../../../shared/components/ui";
import { ErrorState, LoadingState, SuccessBanner } from "../../../shared/components/PageStates";
import { formatDateKe, formatKes } from "../../../shared/utilities/cn";
import {
  cancelOwnLibraryReservation,
  getStudentLibraryDashboard,
  requestLibraryLoanRenewal,
  reserveLibraryBookForSelf,
} from "../services/libraryService";

export function StudentLibraryPanel({ tenantId }: { tenantId: string }) {
  const { moduleActive } = useAuth();
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [feedback, setFeedback] = useState<string | null>(null);
  const query = useQuery({
    queryKey: ["student-library-dashboard", tenantId],
    queryFn: () => getStudentLibraryDashboard(tenantId),
    enabled: Boolean(tenantId && moduleActive("library")),
  });
  const refresh = async () => queryClient.invalidateQueries({ queryKey: ["student-library-dashboard", tenantId] });
  const reserveMutation = useMutation({
    mutationFn: (bookId: string) => reserveLibraryBookForSelf(tenantId, bookId),
    onSuccess: async () => {
      setFeedback("Your library reservation has been added to the queue.");
      await refresh();
    },
  });
  const cancelMutation = useMutation({
    mutationFn: (reservationId: string) => cancelOwnLibraryReservation(tenantId, reservationId),
    onSuccess: async () => {
      setFeedback("Your reservation was cancelled.");
      await refresh();
    },
  });
  const renewalMutation = useMutation({
    mutationFn: (loanId: string) => requestLibraryLoanRenewal(tenantId, loanId, ""),
    onSuccess: async () => {
      setFeedback("Renewal request submitted for librarian review.");
      await refresh();
    },
  });

  const dashboard = query.data;
  const activeBookIds = useMemo(() => new Set([
    ...(dashboard?.loans ?? []).filter((loan) => !loan.returned_at).map((loan) => loan.book_id),
    ...(dashboard?.reservations ?? []).map((reservation) => reservation.book_id),
  ]), [dashboard]);
  const filteredBooks = (dashboard?.books ?? []).filter((book) => {
    const term = search.trim().toLowerCase();
    return !term || [
      book.title, book.author, book.publisher ?? "", book.isbn ?? "",
      book.category, book.subjects.join(" "), book.edition_label ?? "",
    ].join(" ").toLowerCase().includes(term);
  });
  const errors = [query.error, reserveMutation.error, cancelMutation.error, renewalMutation.error]
    .filter((error): error is Error => error instanceof Error);

  if (!moduleActive("library")) {
    return null;
  }
  if (query.isLoading) return <LoadingState message="Loading your library account..." />;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Library services</CardTitle>
        <CardDescription>Search the institutional catalogue, manage your reservations, check due dates and request loan renewals.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {feedback && <SuccessBanner message={feedback} />}
        {errors.map((error, index) => <ErrorState key={`${error.message}-${index}`} error={error.message} />)}
        <div className="grid gap-3 md:grid-cols-[1fr_auto]">
          <Input aria-label="Search library catalogue" placeholder="Search title, author, ISBN, publisher or subject" value={search} onChange={(event) => setSearch(event.target.value)} />
          <p className="self-center text-sm text-slate-500">{filteredBooks.length} titles</p>
        </div>
        <div className="grid gap-3 md:grid-cols-2">
          {filteredBooks.map((book) => {
            const isAlreadyActive = activeBookIds.has(book.id);
            return (
              <article key={book.id} className="flex gap-3 rounded border p-3">
                {book.external_cover_url ? <img src={book.external_cover_url} alt="" className="h-24 w-16 rounded object-cover" loading="lazy" /> : <div className="flex h-24 w-16 items-center justify-center rounded bg-slate-100 text-xs text-slate-500">Book</div>}
                <div className="min-w-0 flex-1">
                  <h3 className="font-medium">{book.title}{book.edition_label ? ` · ${book.edition_label}` : ""}</h3>
                  <p className="text-sm text-slate-600">{book.author}</p>
                  <p className="text-xs text-slate-500">{book.publisher ?? "Publisher not recorded"} · {book.publication_year ?? "Year unknown"} · {book.category}</p>
                  <p className="mt-1 text-xs">{book.available_copies} available of {book.total_copies}</p>
                  <Button
                    className="mt-2"
                    size="sm"
                    variant="outline"
                    disabled={isAlreadyActive || book.total_copies === 0 || reserveMutation.isPending}
                    onClick={() => reserveMutation.mutate(book.id)}
                  >
                    {isAlreadyActive ? "Already borrowed / reserved" : "Reserve"}
                  </Button>
                </div>
              </article>
            );
          })}
          {filteredBooks.length === 0 && <p className="text-sm text-slate-500 md:col-span-2">No catalogue titles match your search.</p>}
        </div>

        <section className="space-y-2 border-t pt-4">
          <h3 className="font-semibold">My reservations</h3>
          {(dashboard?.reservations ?? []).length === 0 ? <p className="text-sm text-slate-500">You have no active reservations.</p> : (dashboard?.reservations ?? []).map((reservation) => (
            <div key={reservation.id} className="flex flex-wrap items-center justify-between gap-2 rounded border p-2 text-sm">
              <span>{reservation.title} · {reservation.status === "ready" ? `Ready for collection (${reservation.accession_number})` : "Waiting in queue"}</span>
              <div className="flex items-center gap-2">
                <Badge tone={reservation.status === "ready" ? "success" : "warning"}>{reservation.status}</Badge>
                <Button size="sm" variant="outline" disabled={cancelMutation.isPending} onClick={() => cancelMutation.mutate(reservation.id)}>Cancel</Button>
              </div>
            </div>
          ))}
        </section>

        <section className="space-y-2 border-t pt-4">
          <h3 className="font-semibold">My borrowing history</h3>
          {(dashboard?.loans ?? []).length === 0 ? <p className="text-sm text-slate-500">No loans recorded.</p> : (dashboard?.loans ?? []).map((loan) => (
            <div key={loan.id} className="flex flex-wrap items-center justify-between gap-3 rounded border p-3 text-sm">
              <div>
                <p className="font-medium">{loan.title}</p>
                <p className="text-xs text-slate-500">Borrowed {formatDateKe(loan.borrowed_at)} · Due {formatDateKe(loan.due_date)} · {loan.accession_number}</p>
                {!loan.returned_at && loan.overdue_days > 0 && <p className="text-xs text-red-700">{loan.overdue_days} days overdue · Estimated fine {formatKes(Number(loan.fine_due_kes))}</p>}
                {loan.returned_at && loan.fine_amount_kes > 0 && <p className="text-xs text-slate-600">{loan.fine_paid ? "Fine paid" : `Outstanding fine ${formatKes(Number(loan.fine_amount_kes))}`}</p>}
              </div>
              {!loan.returned_at && (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={renewalMutation.isPending || loan.renewal_request_status === "requested"}
                  onClick={() => renewalMutation.mutate(loan.id)}
                >
                  {loan.renewal_request_status === "requested" ? "Renewal pending" : "Request renewal"}
                </Button>
              )}
            </div>
          ))}
        </section>
      </CardContent>
    </Card>
  );
}
