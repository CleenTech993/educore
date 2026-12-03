import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BookOpen, ClipboardList, RotateCcw } from "lucide-react";
import { useAuth } from "../../../core/auth/AuthContext";
import { ModuleGate } from "../../../shared/components/ModuleGate";
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Input, KpiCard, Label } from "../../../shared/components/ui";
import { DataTable, type ColumnDef } from "../../../shared/components/DataTable";
import { ErrorState, LoadingState, SuccessBanner } from "../../../shared/components/PageStates";
import { formatDateKe, formatKes } from "../../../shared/utilities/cn";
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
  type LibraryReservationRow,
} from "../services/libraryService";

type CopyCondition = "available" | "lost" | "damaged";

export function LibraryPage() {
  const { session } = useAuth();
  const tenantId = session?.activeTenantId ?? "";
  const queryClient = useQueryClient();
  const [feedback, setFeedback] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [author, setAuthor] = useState("");
  const [publisher, setPublisher] = useState("");
  const [category, setCategory] = useState("");
  const [isbn, setIsbn] = useState("");
  const [publicationYear, setPublicationYear] = useState("");
  const [isDigital, setIsDigital] = useState(false);
  const [digitalUrl, setDigitalUrl] = useState("");
  const [copyBookId, setCopyBookId] = useState("");
  const [copyBarcode, setCopyBarcode] = useState("");
  const [checkoutCopyId, setCheckoutCopyId] = useState("");
  const [checkoutStudentId, setCheckoutStudentId] = useState("");
  const [reservationBookId, setReservationBookId] = useState("");
  const [reservationStudentId, setReservationStudentId] = useState("");
  const [copyConditions, setCopyConditions] = useState<Record<string, CopyCondition>>({});
  const [finePaymentReferences, setFinePaymentReferences] = useState<Record<string, string>>({});
  const [loanDays, setLoanDays] = useState("14");
  const [finePerDay, setFinePerDay] = useState("10");

  const booksQuery = useQuery({
    queryKey: ["library-books", tenantId],
    queryFn: () => listLibraryBooks(tenantId),
    enabled: Boolean(tenantId),
  });
  const copiesQuery = useQuery({
    queryKey: ["library-copies", tenantId],
    queryFn: () => listLibraryCopies(tenantId),
    enabled: Boolean(tenantId),
  });
  const loansQuery = useQuery({
    queryKey: ["library-loans", tenantId],
    queryFn: () => listLibraryLoans(tenantId),
    enabled: Boolean(tenantId),
  });
  const reservationsQuery = useQuery({
    queryKey: ["library-reservations", tenantId],
    queryFn: () => listLibraryReservations(tenantId),
    enabled: Boolean(tenantId),
  });
  const studentsQuery = useQuery({
    queryKey: ["library-students", tenantId],
    queryFn: () => listLibraryStudents(tenantId),
    enabled: Boolean(tenantId),
  });
  const settingsQuery = useQuery({
    queryKey: ["library-settings", tenantId],
    queryFn: () => getLibrarySettings(tenantId),
    enabled: Boolean(tenantId),
  });

  useEffect(() => {
    if (!settingsQuery.data) return;
    setLoanDays(String(settingsQuery.data.standard_loan_days));
    setFinePerDay(String(settingsQuery.data.fine_per_day_kes));
  }, [settingsQuery.data]);

  const refreshLibrary = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["library-books", tenantId] }),
      queryClient.invalidateQueries({ queryKey: ["library-copies", tenantId] }),
      queryClient.invalidateQueries({ queryKey: ["library-loans", tenantId] }),
      queryClient.invalidateQueries({ queryKey: ["library-reservations", tenantId] }),
    ]);
  };

  const createBookMutation = useMutation({
    mutationFn: () => createLibraryBook(tenantId, {
      title,
      author,
      publisher,
      category,
      isbn,
      publicationYear: publicationYear ? Number(publicationYear) : null,
      isDigital,
      digitalUrl,
    }),
    onSuccess: async () => {
      setFeedback("Catalogue title added.");
      setTitle("");
      setAuthor("");
      setPublisher("");
      setCategory("");
      setIsbn("");
      setPublicationYear("");
      setIsDigital(false);
      setDigitalUrl("");
      await refreshLibrary();
    },
  });

  const addCopyMutation = useMutation({
    mutationFn: () => addLibraryCopy(tenantId, copyBookId, copyBarcode),
    onSuccess: async () => {
      setFeedback("Copy barcode added to library inventory.");
      setCopyBarcode("");
      await refreshLibrary();
    },
  });

  const checkoutMutation = useMutation({
    mutationFn: () => checkoutLibraryCopy(tenantId, checkoutCopyId, checkoutStudentId),
    onSuccess: async () => {
      setFeedback("Copy checked out and due date recorded.");
      setCheckoutCopyId("");
      await refreshLibrary();
    },
  });

  const returnMutation = useMutation({
    mutationFn: (loanId: string) => returnLibraryCopy(tenantId, loanId),
    onSuccess: async () => {
      setFeedback("Copy returned. Any late fine has been calculated and the next reservation promoted.");
      await refreshLibrary();
    },
  });

  const reservationMutation = useMutation({
    mutationFn: () => reserveLibraryBook(tenantId, reservationBookId, reservationStudentId),
    onSuccess: async () => {
      setFeedback("Reservation added to the queue.");
      await refreshLibrary();
    },
  });

  const cancelReservationMutation = useMutation({
    mutationFn: (reservationId: string) => cancelLibraryReservation(tenantId, reservationId),
    onSuccess: async () => {
      setFeedback("Reservation cancelled.");
      await refreshLibrary();
    },
  });

  const copyConditionMutation = useMutation({
    mutationFn: ({ copyId, status }: { copyId: string; status: CopyCondition }) =>
      updateLibraryCopyCondition(tenantId, copyId, status),
    onSuccess: async (_result, variables) => {
      setFeedback(`Copy condition set to ${variables.status}.`);
      await refreshLibrary();
    },
  });

  const finePaymentMutation = useMutation({
    mutationFn: ({ loanId, reference }: { loanId: string; reference: string }) =>
      markLibraryFinePaid(tenantId, loanId, reference),
    onSuccess: async (_result, variables) => {
      setFeedback("Fine payment reference recorded.");
      setFinePaymentReferences((current) => ({ ...current, [variables.loanId]: "" }));
      await refreshLibrary();
    },
  });

  const settingsMutation = useMutation({
    mutationFn: () => updateLibrarySettings(tenantId, {
      standard_loan_days: Number(loanDays),
      fine_per_day_kes: Number(finePerDay),
    }),
    onSuccess: async () => {
      setFeedback("Library loan and fine settings updated.");
      await queryClient.invalidateQueries({ queryKey: ["library-settings", tenantId] });
    },
  });

  const books = booksQuery.data ?? [];
  const copies = copiesQuery.data ?? [];
  const loans = loansQuery.data ?? [];
  const reservations = reservationsQuery.data ?? [];
  const students = studentsQuery.data ?? [];
  const overdueLoans = loans.filter((loan) => !loan.returned_at && loan.overdue_days > 0);
  const errors = [
    booksQuery.error,
    copiesQuery.error,
    loansQuery.error,
    reservationsQuery.error,
    studentsQuery.error,
    settingsQuery.error,
    createBookMutation.error,
    addCopyMutation.error,
    checkoutMutation.error,
    returnMutation.error,
    reservationMutation.error,
    cancelReservationMutation.error,
    copyConditionMutation.error,
    finePaymentMutation.error,
    settingsMutation.error,
  ].filter((error): error is Error => error instanceof Error);

  const catalogueColumns: ColumnDef<LibraryBookRow>[] = [
    { key: "title", header: "Title", render: (book) => <div><p className="font-medium">{book.title}</p><p className="text-xs text-slate-500">{book.author}{book.publication_year ? ` · ${book.publication_year}` : ""}</p></div>, exportValue: (book) => book.title },
    { key: "category", header: "Category", render: (book) => <Badge tone="info">{book.category}</Badge>, exportValue: (book) => book.category },
    { key: "isbn", header: "ISBN", render: (book) => book.isbn ?? "—", exportValue: (book) => book.isbn ?? "" },
    { key: "copies", header: "Copies", render: (book) => `${book.available_copies} available / ${book.total_copies} total`, exportValue: (book) => book.total_copies },
    { key: "queue", header: "Waiting", render: (book) => book.waiting_reservations, exportValue: (book) => book.waiting_reservations },
    {
      key: "digital",
      header: "Digital material",
      render: (book) => book.digital_url ? (
        <a className="text-blue-700 underline" href={book.digital_url} rel="noreferrer" target="_blank">Open resource</a>
      ) : book.is_digital ? "HTTPS link unavailable" : "—",
      exportValue: (book) => book.digital_url ?? "",
    },
  ];

  const copyColumns: ColumnDef<LibraryCopyRow>[] = [
    { key: "barcode", header: "Barcode", render: (copy) => <span className="font-mono text-xs">{copy.barcode}</span>, exportValue: (copy) => copy.barcode },
    { key: "title", header: "Title", render: (copy) => copy.title, exportValue: (copy) => copy.title },
    {
      key: "status",
      header: "Status",
      render: (copy) => (
        <div className="space-y-1">
          <Badge tone={copy.status === "available" ? "success" : copy.status === "borrowed" ? "warning" : "neutral"}>
            {copy.status}
          </Badge>
          {copy.reserved_for_admission && <p className="text-xs">For {copy.reserved_for_admission}</p>}
        </div>
      ),
      exportValue: (copy) => copy.status,
    },
    {
      key: "condition",
      header: "Condition",
      render: (copy) => {
        if (copy.status === "borrowed" || copy.status === "reserved") return "Managed by circulation";
        const status = copyConditions[copy.id] ?? (copy.status === "available" ? "available" : copy.status);
        return (
          <div className="flex items-center gap-2">
            <select
              aria-label={`Condition for ${copy.barcode}`}
              className="rounded border px-2 py-1"
              value={status}
              onChange={(event) => {
                const nextStatus = event.target.value;
                if (nextStatus === "available" || nextStatus === "lost" || nextStatus === "damaged") {
                  setCopyConditions((current) => ({ ...current, [copy.id]: nextStatus }));
                }
              }}
            >
              <option value="available">Available</option>
              <option value="damaged">Damaged</option>
              <option value="lost">Lost</option>
            </select>
            <Button
              size="sm"
              variant="outline"
              disabled={copyConditionMutation.isPending || status === copy.status}
              onClick={() => copyConditionMutation.mutate({ copyId: copy.id, status })}
            >
              Save
            </Button>
          </div>
        );
      },
    },
  ];

  const loanColumns: ColumnDef<LibraryLoanRow>[] = [
    { key: "book", header: "Title / Copy", render: (loan) => <div><p>{loan.book_title}</p><p className="font-mono text-xs text-slate-500">{loan.barcode}</p></div>, exportValue: (loan) => `${loan.book_title} / ${loan.barcode}` },
    { key: "student", header: "Borrower", render: (loan) => loan.admission_number ? `${loan.admission_number} — ${loan.first_name} ${loan.last_name}` : "Student profile unavailable", exportValue: (loan) => loan.admission_number ?? "" },
    { key: "dates", header: "Borrowed / Due", render: (loan) => <div>{formatDateKe(loan.borrowed_at)}<p className="text-xs text-slate-500">Due {formatDateKe(loan.due_date)}</p></div>, exportValue: (loan) => loan.due_date },
    { key: "overdue", header: "Overdue", render: (loan) => loan.overdue_days > 0 ? <Badge tone="danger">{loan.overdue_days} days</Badge> : loan.returned_at ? "Returned" : "On time", exportValue: (loan) => loan.overdue_days },
    {
      key: "fine",
      header: "Fine",
      render: (loan) => (
        <div>
          <p>{formatKes(Number(loan.returned_at ? loan.fine_amount_kes : loan.fine_due_kes))}</p>
          {loan.fine_amount_kes > 0 && <p className="text-xs text-slate-500">{loan.fine_paid ? "Paid" : "Unpaid"}</p>}
        </div>
      ),
      exportValue: (loan) => loan.returned_at ? loan.fine_amount_kes : loan.fine_due_kes,
    },
    {
      key: "action",
      header: "Action",
      render: (loan) => {
        if (!loan.returned_at) {
          return (
            <Button
              size="sm"
              variant="outline"
              disabled={returnMutation.isPending}
              onClick={() => returnMutation.mutate(loan.id)}
            >
              <RotateCcw className="mr-1 h-3.5 w-3.5" /> Return
            </Button>
          );
        }
        if (loan.fine_amount_kes <= 0 || loan.fine_paid) return loan.fine_paid && loan.fine_amount_kes > 0 ? "Paid" : "—";
        const reference = finePaymentReferences[loan.id] ?? "";
        return (
          <div className="flex min-w-56 gap-1">
            <Input
              aria-label={`Fine payment reference for ${loan.barcode}`}
              className="h-8"
              maxLength={120}
              value={reference}
              onChange={(event) => setFinePaymentReferences((current) => ({
                ...current,
                [loan.id]: event.target.value,
              }))}
            />
            <Button
              size="sm"
              disabled={reference.trim().length < 3 || finePaymentMutation.isPending}
              onClick={() => finePaymentMutation.mutate({ loanId: loan.id, reference })}
            >
              Record payment
            </Button>
          </div>
        );
      },
    },
  ];

  const reservationColumns: ColumnDef<LibraryReservationRow>[] = [
    { key: "title", header: "Title", render: (reservation) => reservation.book_title, exportValue: (reservation) => reservation.book_title },
    { key: "student", header: "Student", render: (reservation) => `${reservation.admission_number} — ${reservation.first_name} ${reservation.last_name}`, exportValue: (reservation) => reservation.admission_number },
    { key: "status", header: "Status", render: (reservation) => <Badge tone={reservation.status === "ready" ? "success" : reservation.status === "waiting" ? "warning" : "neutral"}>{reservation.status}</Badge>, exportValue: (reservation) => reservation.status },
    { key: "created", header: "Requested", render: (reservation) => formatDateKe(reservation.created_at), exportValue: (reservation) => reservation.created_at },
    {
      key: "action",
      header: "Action",
      render: (reservation) => reservation.status === "waiting" || reservation.status === "ready" ? (
        <Button
          size="sm"
          variant="outline"
          disabled={cancelReservationMutation.isPending}
          onClick={() => cancelReservationMutation.mutate(reservation.id)}
        >
          Cancel
        </Button>
      ) : "—",
    },
  ];

  const studentOptions = students.map((student) => (
    <option key={student.student_id} value={student.student_id}>
      {student.admission_number} — {student.first_name} {student.last_name}
    </option>
  ));
  const checkoutAdmission = students.find((student) => student.student_id === checkoutStudentId)?.admission_number;
  const checkoutCopies = copies.filter((copy) =>
    copy.status === "available" ||
    (copy.status === "reserved" && copy.reserved_for_admission === checkoutAdmission)
  );
  const loading = booksQuery.isLoading || copiesQuery.isLoading || loansQuery.isLoading ||
    reservationsQuery.isLoading || studentsQuery.isLoading || settingsQuery.isLoading;

  return (
    <ModuleGate moduleCode="library" requiredPermission="library.manage" moduleTitle="Library Management">
      <div className="space-y-6">
        <div>
          <h1 className="text-xl font-bold">Library & Digital Resource Centre</h1>
          <p className="text-xs text-slate-500">
            Catalogue, copy inventory, circulation, reservations, fines, digital links, and overdue reporting.
          </p>
        </div>

        {feedback && <SuccessBanner message={feedback} />}
        {errors.map((error, index) => <ErrorState key={`${error.message}-${index}`} error={error.message} />)}

        {loading ? <LoadingState /> : (
          <>
            <div className="grid gap-4 sm:grid-cols-4">
              <KpiCard title="Catalogue Titles" value={books.length} icon={<BookOpen className="h-4 w-4" />} />
              <KpiCard title="Available Copies" value={copies.filter((copy) => copy.status === "available").length} />
              <KpiCard title="Active Loans" value={loans.filter((loan) => !loan.returned_at).length} icon={<ClipboardList className="h-4 w-4" />} />
              <KpiCard title="Overdue Loans" value={overdueLoans.length} />
            </div>

            <Card>
              <CardHeader>
                <CardTitle>Catalogue title</CardTitle>
                <CardDescription>Digital resources must use an HTTPS link. Physical copies are tracked separately by barcode.</CardDescription>
              </CardHeader>
              <CardContent>
                <form
                  className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
                  onSubmit={(event) => {
                    event.preventDefault();
                    createBookMutation.mutate();
                  }}
                >
                  <div><Label htmlFor="library-title">Title</Label><Input id="library-title" required maxLength={200} value={title} onChange={(event) => setTitle(event.target.value)} /></div>
                  <div><Label htmlFor="library-author">Author</Label><Input id="library-author" required maxLength={180} value={author} onChange={(event) => setAuthor(event.target.value)} /></div>
                  <div><Label htmlFor="library-publisher">Publisher</Label><Input id="library-publisher" maxLength={150} value={publisher} onChange={(event) => setPublisher(event.target.value)} /></div>
                  <div><Label htmlFor="library-category">Category</Label><Input id="library-category" required maxLength={80} value={category} onChange={(event) => setCategory(event.target.value)} /></div>
                  <div><Label htmlFor="library-isbn">ISBN</Label><Input id="library-isbn" maxLength={32} value={isbn} onChange={(event) => setIsbn(event.target.value)} /></div>
                  <div><Label htmlFor="library-year">Publication year</Label><Input id="library-year" type="number" min="1450" max={new Date().getFullYear() + 1} value={publicationYear} onChange={(event) => setPublicationYear(event.target.value)} /></div>
                  <label className="flex items-center gap-2 self-end pb-2 text-sm">
                    <input type="checkbox" checked={isDigital} onChange={(event) => setIsDigital(event.target.checked)} />
                    Digital resource
                  </label>
                  {isDigital && <div><Label htmlFor="library-digital-url">HTTPS resource URL</Label><Input id="library-digital-url" type="url" required value={digitalUrl} onChange={(event) => setDigitalUrl(event.target.value)} /></div>}
                  <div className="flex items-end"><Button type="submit" disabled={createBookMutation.isPending}>{createBookMutation.isPending ? "Saving..." : "Add title"}</Button></div>
                </form>
              </CardContent>
            </Card>

            <Card>
              <CardHeader><CardTitle>Catalogue & digital materials</CardTitle></CardHeader>
              <CardContent>
                <DataTable data={books} columns={catalogueColumns} emptyMessage="No catalogue titles exist." exportFilename="library-catalogue.csv" />
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Copy inventory</CardTitle>
                <CardDescription>Each physical copy has its own barcode. Lost or damaged copies cannot be checked out.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <form
                  className="flex flex-wrap items-end gap-3"
                  onSubmit={(event) => {
                    event.preventDefault();
                    addCopyMutation.mutate();
                  }}
                >
                  <label className="grid min-w-56 gap-1 text-sm">
                    Catalogue title
                    <select className="rounded border px-3 py-2" required value={copyBookId} onChange={(event) => setCopyBookId(event.target.value)}>
                      <option value="">Select a title</option>
                      {books.map((book) => <option key={book.id} value={book.id}>{book.title}</option>)}
                    </select>
                  </label>
                  <label className="grid gap-1 text-sm">
                    Copy barcode
                    <Input required maxLength={64} value={copyBarcode} onChange={(event) => setCopyBarcode(event.target.value)} />
                  </label>
                  <Button type="submit" disabled={addCopyMutation.isPending || !books.length}>Add copy</Button>
                </form>
                <DataTable data={copies} columns={copyColumns} emptyMessage="No physical copies have been entered." />
              </CardContent>
            </Card>

            <div className="grid gap-6 xl:grid-cols-2">
              <Card>
                <CardHeader>
                  <CardTitle>Borrow / checkout</CardTitle>
                  <CardDescription>Circulation is linked to the active student record; a student login is not required.</CardDescription>
                </CardHeader>
                <CardContent>
                  <form
                    className="grid gap-3 sm:grid-cols-3"
                    onSubmit={(event) => {
                      event.preventDefault();
                      checkoutMutation.mutate();
                    }}
                  >
                    <label className="grid gap-1 text-sm">
                      Student
                      <select className="rounded border px-3 py-2" required value={checkoutStudentId} onChange={(event) => {
                        setCheckoutStudentId(event.target.value);
                        setCheckoutCopyId("");
                      }}>
                        <option value="">Select student</option>
                        {studentOptions}
                      </select>
                    </label>
                    <label className="grid gap-1 text-sm">
                      Available copy
                      <select className="rounded border px-3 py-2" required value={checkoutCopyId} onChange={(event) => setCheckoutCopyId(event.target.value)}>
                        <option value="">Select copy</option>
                        {checkoutCopies.map((copy) => <option key={copy.id} value={copy.id}>{copy.title} — {copy.barcode}{copy.status === "reserved" ? " (reserved for you)" : ""}</option>)}
                      </select>
                    </label>
                    <div className="flex items-end"><Button type="submit" disabled={checkoutMutation.isPending || !students.length || !checkoutCopies.length}>Check out</Button></div>
                  </form>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle>Reserve a title</CardTitle>
                  <CardDescription>Reservations are queued in order; an available copy is held for the first reservation.</CardDescription>
                </CardHeader>
                <CardContent>
                  <form
                    className="grid gap-3 sm:grid-cols-3"
                    onSubmit={(event) => {
                      event.preventDefault();
                      reservationMutation.mutate();
                    }}
                  >
                    <label className="grid gap-1 text-sm">
                      Student
                      <select className="rounded border px-3 py-2" required value={reservationStudentId} onChange={(event) => setReservationStudentId(event.target.value)}>
                        <option value="">Select student</option>
                        {studentOptions}
                      </select>
                    </label>
                    <label className="grid gap-1 text-sm">
                      Catalogue title
                      <select className="rounded border px-3 py-2" required value={reservationBookId} onChange={(event) => setReservationBookId(event.target.value)}>
                        <option value="">Select title</option>
                        {books.map((book) => <option key={book.id} value={book.id}>{book.title}</option>)}
                      </select>
                    </label>
                    <div className="flex items-end"><Button type="submit" disabled={reservationMutation.isPending || !students.length || !books.length}>Reserve</Button></div>
                  </form>
                </CardContent>
              </Card>
            </div>

            <Card>
              <CardHeader><CardTitle>Loan register & fines</CardTitle></CardHeader>
              <CardContent>
                <DataTable data={loans} columns={loanColumns} emptyMessage="No loans have been recorded." exportFilename="library-loans.csv" />
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Overdue report</CardTitle>
                <CardDescription>Unreturned loans past their due date, with estimated fines at the configured daily rate.</CardDescription>
              </CardHeader>
              <CardContent>
                <DataTable data={overdueLoans} columns={loanColumns} emptyMessage="There are no overdue loans." exportFilename="library-overdue-report.csv" />
              </CardContent>
            </Card>

            <Card>
              <CardHeader><CardTitle>Reservation queue</CardTitle></CardHeader>
              <CardContent>
                <DataTable data={reservations} columns={reservationColumns} emptyMessage="No reservations have been recorded." exportFilename="library-reservations.csv" />
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Loan and fine policy</CardTitle>
                <CardDescription>Fine payments are recorded for reconciliation only; EduCore does not collect the payment.</CardDescription>
              </CardHeader>
              <CardContent>
                <form
                  className="flex flex-wrap items-end gap-3"
                  onSubmit={(event) => {
                    event.preventDefault();
                    settingsMutation.mutate();
                  }}
                >
                  <div><Label htmlFor="library-loan-days">Loan duration (days)</Label><Input id="library-loan-days" type="number" min="1" max="365" required value={loanDays} onChange={(event) => setLoanDays(event.target.value)} /></div>
                  <div><Label htmlFor="library-fine-rate">Fine per overdue day (KES)</Label><Input id="library-fine-rate" type="number" min="0" max="1000" step="0.01" required value={finePerDay} onChange={(event) => setFinePerDay(event.target.value)} /></div>
                  <Button type="submit" variant="outline" disabled={settingsMutation.isPending}>Save policy</Button>
                </form>
              </CardContent>
            </Card>
          </>
        )}
      </div>
    </ModuleGate>
  );
}
