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
  cancelLibraryReservation,
  checkoutLibraryCopy,
  completeLibraryStocktake,
  createLibraryBranch,
  decideLibraryLoanRenewal,
  createLibraryBook,
  getLibrarySettings,
  listLibraryBooks,
  listLibraryBranches,
  listLibraryCopies,
  listLibraryLoans,
  listLibraryReservations,
  listLibraryRenewalRequests,
  listLibraryStocktakes,
  listLibraryStocktakeScans,
  listLibraryStudents,
  markLibraryFinePaid,
  findLibraryBookDuplicates,
  createLibraryBookFromOpenLibrary,
  reserveLibraryBook,
  returnLibraryCopy,
  decideLibraryStocktake,
  scanLibraryStocktakeCopy,
  startLibraryStocktake,
  updateLibraryCopyCondition,
  updateLibrarySettings,
  registerLibraryCopies,
  type LibraryAccessionResult,
  type LibraryBookRow,
  type LibraryCopyRow,
  type LibraryLoanRow,
  type LibraryReservationRow,
  type LibraryRenewalRequest,
  type LibraryStocktakeRow,
  type LibraryStocktakeScanRow,
} from "../services/libraryService";
import { searchOpenLibrary } from "../services/openLibraryService";
import type { OpenLibraryBook, OpenLibrarySearchField, OpenLibraryLookupResponse } from "../../../../supabase/functions/_shared/openLibrary";
import { AccessionBarcode } from "../components/AccessionBarcode";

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
  const [copyCount, setCopyCount] = useState("1");
  const [copyBranchId, setCopyBranchId] = useState("");
  const [copyShelf, setCopyShelf] = useState("");
  const [copyRack, setCopyRack] = useState("");
  const [copyClassification, setCopyClassification] = useState("");
  const [copyAcquisitionMethod, setCopyAcquisitionMethod] = useState<"purchase" | "donation" | "transfer" | "other">("purchase");
  const [copyAcquisitionDate, setCopyAcquisitionDate] = useState("");
  const [copyAcquisitionReference, setCopyAcquisitionReference] = useState("");
  const [copySupplierDonor, setCopySupplierDonor] = useState("");
  const [copyPrice, setCopyPrice] = useState("");
  const [copyFundingSource, setCopyFundingSource] = useState("");
  const [copyCondition, setCopyCondition] = useState<"new" | "good" | "fair" | "poor" | "damaged">("good");
  const [branchCode, setBranchCode] = useState("");
  const [branchName, setBranchName] = useState("");
  const [branchAddress, setBranchAddress] = useState("");
  const [accessionLabels, setAccessionLabels] = useState<LibraryAccessionResult[]>([]);
  const [stocktakeId, setStocktakeId] = useState("");
  const [stocktakeTitle, setStocktakeTitle] = useState(`Library stocktake ${new Date().getFullYear()}`);
  const [stocktakeBarcode, setStocktakeBarcode] = useState("");
  const [observedShelfLocation, setObservedShelfLocation] = useState("");
  const [stocktakeReviewNote, setStocktakeReviewNote] = useState("");
  const [checkoutCopyId, setCheckoutCopyId] = useState("");
  const [checkoutStudentId, setCheckoutStudentId] = useState("");
  const [reservationBookId, setReservationBookId] = useState("");
  const [reservationStudentId, setReservationStudentId] = useState("");
  const [copyConditions, setCopyConditions] = useState<Record<string, CopyCondition>>({});
  const [finePaymentReferences, setFinePaymentReferences] = useState<Record<string, string>>({});
  const [loanDays, setLoanDays] = useState("14");
  const [finePerDay, setFinePerDay] = useState("10");
  const [lookupType, setLookupType] = useState<OpenLibrarySearchField>("query");
  const [lookupQuery, setLookupQuery] = useState("");
  const [lookupPage, setLookupPage] = useState(1);
  const [lookupResponse, setLookupResponse] = useState<OpenLibraryLookupResponse | null>(null);
  const [selectedOpenLibraryBook, setSelectedOpenLibraryBook] = useState<OpenLibraryBook | null>(null);

  const applyOpenLibraryBook = (book: OpenLibraryBook) => {
    setSelectedOpenLibraryBook(book);
    setIsDigital(false);
    setDigitalUrl("");
    setTitle(book.title.slice(0, 200));
    setAuthor(book.authors.join(", ").slice(0, 180));
    setPublisher((book.publishers[0] ?? "").slice(0, 150));
    setCategory((book.subjects[0] ?? "General").slice(0, 80));
    setIsbn(book.isbns[0] ?? "");
    setPublicationYear(book.publishedYear ? String(book.publishedYear) : "");
  };

  const booksQuery = useQuery({
    queryKey: ["library-books", tenantId],
    queryFn: () => listLibraryBooks(tenantId),
    enabled: Boolean(tenantId),
  });
  const branchesQuery = useQuery({
    queryKey: ["library-branches", tenantId],
    queryFn: () => listLibraryBranches(tenantId),
    enabled: Boolean(tenantId),
  });
  const stocktakesQuery = useQuery({
    queryKey: ["library-stocktakes", tenantId],
    queryFn: () => listLibraryStocktakes(tenantId),
    enabled: Boolean(tenantId),
  });
  const stocktakeScansQuery = useQuery({
    queryKey: ["library-stocktake-scans", tenantId, stocktakeId],
    queryFn: () => listLibraryStocktakeScans(tenantId, stocktakeId),
    enabled: Boolean(tenantId && stocktakeId),
  });
  const renewalRequestsQuery = useQuery({
    queryKey: ["library-renewal-requests", tenantId],
    queryFn: () => listLibraryRenewalRequests(tenantId),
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
  const duplicatesQuery = useQuery({
    queryKey: [
      "library-metadata-duplicates",
      tenantId,
      selectedOpenLibraryBook?.editionId,
      isbn.trim(),
      title.trim(),
      author.trim(),
    ],
    queryFn: () => findLibraryBookDuplicates(tenantId, {
      isbn,
      editionId: selectedOpenLibraryBook?.editionId ?? null,
      title,
      author,
    }),
    enabled: Boolean(tenantId && selectedOpenLibraryBook),
    retry: false,
  });

  const openLibrarySearchMutation = useMutation({
    mutationFn: (page: number) => searchOpenLibrary(tenantId, {
      type: lookupType,
      query: lookupQuery,
      page,
      pageSize: 10,
    }),
    onSuccess: (response) => setLookupResponse(response),
  });
  const openLibraryDetailsMutation = useMutation({
    mutationFn: (book: OpenLibraryBook) => searchOpenLibrary(tenantId, {
      type: "isbn",
      query: book.isbns[0] ?? "",
    }),
    onSuccess: (response, selectedBook) => {
      const edition = response.results[0];
      if (!edition) {
        applyOpenLibraryBook(selectedBook);
        return;
      }
      applyOpenLibraryBook({
        ...selectedBook,
        ...edition,
        authors: edition.authors.length ? edition.authors : selectedBook.authors,
        publishers: edition.publishers.length ? edition.publishers : selectedBook.publishers,
        subjects: edition.subjects.length ? edition.subjects : selectedBook.subjects,
        languages: edition.languages.length ? edition.languages : selectedBook.languages,
        isbns: edition.isbns.length ? edition.isbns : selectedBook.isbns,
        workId: edition.workId ?? selectedBook.workId,
        editionId: edition.editionId ?? selectedBook.editionId,
        coverUrl: edition.coverUrl ?? selectedBook.coverUrl,
      });
    },
  });

  useEffect(() => {
    if (!settingsQuery.data) return;
    setLoanDays(String(settingsQuery.data.standard_loan_days));
    setFinePerDay(String(settingsQuery.data.fine_per_day_kes));
  }, [settingsQuery.data]);

  useEffect(() => {
    if (copyBranchId || !branchesQuery.data?.length) return;
    const mainBranch = branchesQuery.data.find((branch) => branch.branch_code === "MAIN" && branch.is_active);
    setCopyBranchId(mainBranch?.id ?? branchesQuery.data.find((branch) => branch.is_active)?.id ?? "");
  }, [branchesQuery.data, copyBranchId]);

  useEffect(() => {
    if (stocktakeId || !stocktakesQuery.data?.length) return;
    const actionableStocktake = stocktakesQuery.data.find(
      (stocktake) => stocktake.status === "in_progress" || stocktake.status === "pending_review"
    );
    if (actionableStocktake) setStocktakeId(actionableStocktake.id);
  }, [stocktakeId, stocktakesQuery.data]);

  const refreshLibrary = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["library-books", tenantId] }),
      queryClient.invalidateQueries({ queryKey: ["library-copies", tenantId] }),
      queryClient.invalidateQueries({ queryKey: ["library-branches", tenantId] }),
      queryClient.invalidateQueries({ queryKey: ["library-stocktakes", tenantId] }),
      queryClient.invalidateQueries({ queryKey: ["library-renewal-requests", tenantId] }),
      queryClient.invalidateQueries({ queryKey: ["library-loans", tenantId] }),
      queryClient.invalidateQueries({ queryKey: ["library-reservations", tenantId] }),
      queryClient.invalidateQueries({ queryKey: ["library-metadata-duplicates", tenantId] }),
    ]);
  };

  const createBookMutation = useMutation({
    mutationFn: () => selectedOpenLibraryBook
      ? createLibraryBookFromOpenLibrary(tenantId, {
        title,
        author,
        publisher,
        category,
        isbn,
        publicationYear: publicationYear ? Number(publicationYear) : null,
        metadata: selectedOpenLibraryBook,
      })
      : createLibraryBook(tenantId, {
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
      setSelectedOpenLibraryBook(null);
      setLookupResponse(null);
      await refreshLibrary();
    },
  });

  const addCopyMutation = useMutation({
    mutationFn: () => registerLibraryCopies(tenantId, {
      bookId: copyBookId,
      count: Number(copyCount),
      branchId: copyBranchId,
      shelfLocation: copyShelf,
      rackLocation: copyRack,
      classificationNumber: copyClassification,
      acquisitionDate: copyAcquisitionDate || null,
      acquisitionMethod: copyAcquisitionMethod,
      acquisitionReference: copyAcquisitionReference,
      supplierOrDonor: copySupplierDonor,
      acquisitionPriceKes: copyPrice ? Number(copyPrice) : null,
      fundingSource: copyFundingSource,
      departmentRelevance: [],
      programmeRelevance: [],
      resourceCategory: "",
      condition: copyCondition,
    }),
    onSuccess: async (createdCopies) => {
      setFeedback(`${createdCopies.length} physical ${createdCopies.length === 1 ? "copy" : "copies"} accessioned.`);
      setAccessionLabels(createdCopies);
      setCopyCount("1");
      await refreshLibrary();
    },
  });

  const branchMutation = useMutation({
    mutationFn: () => createLibraryBranch(tenantId, {
      code: branchCode,
      name: branchName,
      address: branchAddress,
    }),
    onSuccess: async (createdBranchId) => {
      setFeedback("Library branch created.");
      setCopyBranchId(createdBranchId);
      setBranchCode("");
      setBranchName("");
      setBranchAddress("");
      await queryClient.invalidateQueries({ queryKey: ["library-branches", tenantId] });
    },
  });

  const startStocktakeMutation = useMutation({
    mutationFn: () => startLibraryStocktake(tenantId, copyBranchId, stocktakeTitle),
    onSuccess: async (createdStocktakeId) => {
      setStocktakeId(createdStocktakeId);
      setFeedback("Stocktake opened. Scan registered library copy barcodes to verify their physical presence.");
      await queryClient.invalidateQueries({ queryKey: ["library-stocktakes", tenantId] });
    },
  });

  const stocktakeScanMutation = useMutation({
    mutationFn: () => scanLibraryStocktakeCopy(tenantId, stocktakeId, stocktakeBarcode, observedShelfLocation),
    onSuccess: async (result) => {
      setFeedback(`Stocktake scan: ${result.result}${result.accession_number ? ` · ${result.accession_number}` : ""}.`);
      setStocktakeBarcode("");
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["library-stocktakes", tenantId] }),
        queryClient.invalidateQueries({ queryKey: ["library-stocktake-scans", tenantId, stocktakeId] }),
        queryClient.invalidateQueries({ queryKey: ["library-copies", tenantId] }),
      ]);
    },
  });

  const completeStocktakeMutation = useMutation({
    mutationFn: () => completeLibraryStocktake(tenantId, stocktakeId),
    onSuccess: async (summary) => {
      setFeedback(`Stocktake submitted for independent review: ${summary.verified}/${summary.expected} copies verified; ${summary.missing} missing, ${summary.unrecorded} unrecorded, ${summary.misplaced} misplaced.`);
      await queryClient.invalidateQueries({ queryKey: ["library-stocktakes", tenantId] });
    },
  });

  const stocktakeReviewMutation = useMutation({
    mutationFn: ({ decision }: { decision: "approved" | "rejected" }) =>
      decideLibraryStocktake(tenantId, stocktakeId, decision, stocktakeReviewNote),
    onSuccess: async (result) => {
      setFeedback(result.decision === "approved"
        ? `Stocktake approved; ${result.copies_marked_lost} unverified available copies marked lost.`
        : "Stocktake rejected. A new stocktake can be started after correcting the reported issues.");
      setStocktakeReviewNote("");
      await refreshLibrary();
    },
  });

  const renewalDecisionMutation = useMutation({
    mutationFn: ({ requestId, decision }: { requestId: string; decision: "approved" | "rejected" }) =>
      decideLibraryLoanRenewal(tenantId, requestId, decision, ""),
    onSuccess: async (_result, variables) => {
      setFeedback(`Loan renewal ${variables.decision}.`);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["library-renewal-requests", tenantId] }),
        queryClient.invalidateQueries({ queryKey: ["library-loans", tenantId] }),
      ]);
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
  const duplicateMatches = duplicatesQuery.data ?? [];
  const hasExactDuplicate = duplicateMatches.some((match) =>
    match.match_reason === "Open Library edition" || match.match_reason === "ISBN"
  );
  const copies = copiesQuery.data ?? [];
  const loans = loansQuery.data ?? [];
  const reservations = reservationsQuery.data ?? [];
  const students = studentsQuery.data ?? [];
  const branches = branchesQuery.data ?? [];
  const stocktakes = stocktakesQuery.data ?? [];
  const selectedStocktake = stocktakes.find((stocktake) => stocktake.id === stocktakeId);
  const stocktakeScans = stocktakeScansQuery.data ?? [];
  const renewalRequests = renewalRequestsQuery.data ?? [];
  const overdueLoans = loans.filter((loan) => !loan.returned_at && loan.overdue_days > 0);
  const errors = [
    booksQuery.error,
    copiesQuery.error,
    branchesQuery.error,
    stocktakesQuery.error,
    stocktakeScansQuery.error,
    renewalRequestsQuery.error,
    loansQuery.error,
    reservationsQuery.error,
    studentsQuery.error,
    settingsQuery.error,
    createBookMutation.error,
    addCopyMutation.error,
    branchMutation.error,
    startStocktakeMutation.error,
    stocktakeScanMutation.error,
    completeStocktakeMutation.error,
    stocktakeReviewMutation.error,
    renewalDecisionMutation.error,
    checkoutMutation.error,
    returnMutation.error,
    reservationMutation.error,
    cancelReservationMutation.error,
    copyConditionMutation.error,
    finePaymentMutation.error,
    settingsMutation.error,
    duplicatesQuery.error,
    openLibrarySearchMutation.error,
    openLibraryDetailsMutation.error,
  ].filter((error): error is Error => error instanceof Error);

  const catalogueColumns: ColumnDef<LibraryBookRow>[] = [
    { key: "title", header: "Title", render: (book) => <div className="flex items-center gap-2">{book.external_cover_url && <img src={book.external_cover_url} alt="" className="h-12 w-8 rounded object-cover" loading="lazy" />}<div><p className="font-medium">{book.title}{book.subtitle ? `: ${book.subtitle}` : ""}</p><p className="text-xs text-slate-500">{book.author}{book.edition_label ? ` · ${book.edition_label}` : ""}{book.publication_year ? ` · ${book.publication_year}` : ""}</p>{book.metadata_provider && <p className="text-[10px] text-slate-400">Metadata: {book.metadata_provider}</p>}</div></div>, exportValue: (book) => book.title },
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
    { key: "accession", header: "Accession / barcode", render: (copy) => <div className="font-mono text-xs">{copy.accession_number}<p className="text-slate-500">{copy.barcode}</p></div>, exportValue: (copy) => copy.accession_number },
    { key: "title", header: "Title", render: (copy) => copy.title, exportValue: (copy) => copy.title },
    { key: "location", header: "Branch / shelf", render: (copy) => <div>{copy.branch_name}<p className="text-xs text-slate-500">{[copy.shelf_location, copy.rack_location].filter(Boolean).join(" / ") || "Location not set"}</p></div>, exportValue: (copy) => `${copy.branch_name} / ${copy.shelf_location ?? ""} / ${copy.rack_location ?? ""}` },
    { key: "classification", header: "Classification", render: (copy) => copy.classification_number || "—", exportValue: (copy) => copy.classification_number ?? "" },
    { key: "acquisition", header: "Acquisition", render: (copy) => <div>{copy.acquisition_method}<p className="text-xs text-slate-500">{copy.acquisition_date ?? "Date not recorded"}</p>{copy.supplier_or_donor && <p className="text-xs text-slate-500">{copy.supplier_or_donor}</p>}</div>, exportValue: (copy) => `${copy.acquisition_method} / ${copy.acquisition_date ?? ""} / ${copy.supplier_or_donor ?? ""}` },
    { key: "value", header: "Value", render: (copy) => copy.acquisition_price_kes === null ? "—" : formatKes(Number(copy.acquisition_price_kes)), exportValue: (copy) => copy.acquisition_price_kes ?? "" },
    { key: "verification", header: "Verified", render: (copy) => copy.last_verified_at ? formatDateKe(copy.last_verified_at) : "Not verified", exportValue: (copy) => copy.last_verified_at ?? "" },
    {
      key: "status",
      header: "Status",
      render: (copy) => (
        <div className="space-y-1">
          <Badge tone={copy.status === "available" ? "success" : copy.status === "borrowed" || copy.status === "reserved" ? "warning" : copy.status === "lost" || copy.status === "damaged" ? "danger" : "neutral"}>
            {copy.status}
          </Badge>
          {copy.reserved_for_admission && <p className="text-xs">For {copy.reserved_for_admission}</p>}
        </div>
      ),
      exportValue: (copy) => copy.status,
    },
    {
      key: "condition",
      header: "Condition / availability",
      render: (copy) => {
        if (copy.status === "borrowed" || copy.status === "reserved") return "Managed by circulation";
        if (copy.status !== "available" && copy.status !== "lost" && copy.status !== "damaged") {
          return <div>{copy.condition}<p className="text-xs text-slate-500">{copy.status}</p></div>;
        }
        const existingCondition: CopyCondition = copy.status === "available" || copy.status === "lost" || copy.status === "damaged"
          ? copy.status
          : "available";
        const status = copyConditions[copy.id] ?? existingCondition;
        return (
          <div className="flex items-center gap-2">
            <span className="text-xs text-slate-500">{copy.condition}</span>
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

  const stocktakeColumns: ColumnDef<LibraryStocktakeRow>[] = [
    { key: "stocktake", header: "Stocktake", render: (stocktake) => <div>{stocktake.title}<p className="text-xs text-slate-500">{stocktake.branch_name} · {formatDateKe(stocktake.started_at)}</p></div> },
    { key: "status", header: "Status", render: (stocktake) => <Badge tone={stocktake.status === "approved" ? "success" : stocktake.status === "in_progress" || stocktake.status === "pending_review" ? "warning" : stocktake.status === "rejected" ? "danger" : "neutral"}>{stocktake.status.replace("_", " ")}</Badge> },
    { key: "coverage", header: "Verified / expected", render: (stocktake) => `${stocktake.verified_count} / ${stocktake.expected_count}` },
    { key: "issues", header: "Missing / misplaced", render: (stocktake) => `${stocktake.missing_count} / ${stocktake.misplaced_count}` },
  ];
  const stocktakeScanColumns: ColumnDef<LibraryStocktakeScanRow>[] = [
    { key: "barcode", header: "Scanned barcode", render: (scan) => <span className="font-mono text-xs">{scan.barcode}</span> },
    { key: "record", header: "Copy", render: (scan) => scan.accession_number ? `${scan.accession_number} · ${scan.title ?? ""}` : "No registered copy" },
    { key: "result", header: "Result", render: (scan) => <Badge tone={scan.scan_result === "verified" ? "success" : scan.scan_result === "duplicate" ? "neutral" : "danger"}>{scan.scan_result}</Badge> },
    { key: "scanned", header: "Scanned", render: (scan) => formatDateKe(scan.scanned_at) },
  ];
  const renewalColumns: ColumnDef<LibraryRenewalRequest>[] = [
    { key: "student", header: "Student", render: (request) => `${request.admission_number} · ${request.student_name}` },
    { key: "book", header: "Book / copy", render: (request) => <div>{request.book_title}<p className="font-mono text-xs text-slate-500">{request.barcode}</p></div> },
    { key: "note", header: "Request", render: (request) => request.request_note || "No note provided" },
    { key: "requested", header: "Requested", render: (request) => formatDateKe(request.requested_at) },
    {
      key: "action",
      header: "Review",
      render: (request) => (
        <div className="flex gap-2">
          <Button size="sm" disabled={renewalDecisionMutation.isPending} onClick={() => renewalDecisionMutation.mutate({ requestId: request.id, decision: "approved" })}>Approve</Button>
          <Button size="sm" variant="outline" disabled={renewalDecisionMutation.isPending} onClick={() => renewalDecisionMutation.mutate({ requestId: request.id, decision: "rejected" })}>Decline</Button>
        </div>
      ),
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
  const loading = booksQuery.isLoading || copiesQuery.isLoading || branchesQuery.isLoading ||
    stocktakesQuery.isLoading || renewalRequestsQuery.isLoading || loansQuery.isLoading ||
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
                <CardTitle>Search Open Library</CardTitle>
                <CardDescription>Search bibliographic metadata, review the returned record, then choose whether to import it. Provider metadata never creates physical copies automatically.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <form
                  className="grid gap-3 md:grid-cols-[180px_1fr_auto_auto]"
                  onSubmit={(event) => {
                    event.preventDefault();
                    setLookupResponse(null);
                    setFeedback(null);
                    openLibrarySearchMutation.mutate(lookupPage);
                  }}
                >
                  <label className="grid gap-1 text-sm">
                    Search field
                    <select
                      aria-label="Open Library search field"
                      className="rounded border px-3 py-2"
                      value={lookupType}
                      onChange={(event) => {
                        setLookupType(event.target.value as OpenLibrarySearchField);
                        setLookupPage(1);
                        setLookupResponse(null);
                      }}
                    >
                      <option value="query">General query</option>
                      <option value="title">Title</option>
                      <option value="author">Author</option>
                      <option value="isbn">ISBN-10 / ISBN-13</option>
                      <option value="publisher">Publisher</option>
                      <option value="subject">Subject</option>
                      <option value="language">Language code</option>
                    </select>
                  </label>
                  <label className="grid gap-1 text-sm">
                    Search term or scanned ISBN
                    <Input
                      aria-label="Open Library search query"
                      required
                      maxLength={200}
                      value={lookupQuery}
                      onChange={(event) => {
                        setLookupQuery(event.target.value);
                        setLookupResponse(null);
                        setLookupPage(1);
                      }}
                    />
                  </label>
                  <div className="flex items-end">
                    <Button type="submit" disabled={lookupQuery.trim().length === 0 || openLibrarySearchMutation.isPending}>
                      {openLibrarySearchMutation.isPending ? "Searching..." : "Search"}
                    </Button>
                  </div>
                  <div className="flex items-end">
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => {
                        setSelectedOpenLibraryBook(null);
                        setLookupResponse(null);
                      }}
                    >
                      Enter manually
                    </Button>
                  </div>
                </form>

                {lookupResponse && (
                  <section aria-label="Open Library search results" className="space-y-3">
                    <p className="text-sm text-slate-600">
                      {lookupResponse.total.toLocaleString()} results · page {lookupResponse.page}
                    </p>
                    {lookupResponse.results.length === 0 ? (
                      <p className="rounded border border-dashed p-4 text-sm text-slate-500">No matching records. You can enter this title manually.</p>
                    ) : (
                      <div className="grid gap-3 md:grid-cols-2">
                        {lookupResponse.results.map((book, index) => (
                          <article key={`${book.editionId ?? book.workId ?? book.title}-${index}`} className="flex gap-3 rounded-lg border p-3">
                            {book.coverUrl ? (
                              <img src={book.coverUrl} alt="" className="h-28 w-20 shrink-0 rounded object-cover" loading="lazy" />
                            ) : (
                              <div className="flex h-28 w-20 shrink-0 items-center justify-center rounded bg-slate-100 text-xs text-slate-500">No cover</div>
                            )}
                            <div className="min-w-0 flex-1">
                              <p className="font-medium">{book.title}{book.subtitle ? `: ${book.subtitle}` : ""}</p>
                              <p className="text-sm text-slate-600">{book.authors.join(", ") || "Author not listed"}</p>
                              <p className="text-xs text-slate-500">
                                {[book.publishers[0], book.publishedYear, book.edition, book.isbns[0]].filter(Boolean).join(" · ") || "Edition details unavailable"}
                              </p>
                              <Button
                                type="button"
                                size="sm"
                                className="mt-2"
                                disabled={openLibraryDetailsMutation.isPending}
                                onClick={() => {
                                  if (book.isbns[0]) openLibraryDetailsMutation.mutate(book);
                                  else applyOpenLibraryBook(book);
                                }}
                              >
                                {openLibraryDetailsMutation.isPending ? "Loading edition..." : "Review this record"}
                              </Button>
                            </div>
                          </article>
                        ))}
                      </div>
                    )}
                    <div className="flex items-center gap-2">
                      <Button type="button" size="sm" variant="outline" disabled={lookupPage <= 1 || openLibrarySearchMutation.isPending} onClick={() => {
                        const nextPage = lookupPage - 1;
                        setLookupPage(nextPage);
                        setLookupResponse(null);
                        openLibrarySearchMutation.mutate(nextPage);
                      }}>Previous</Button>
                      <Button type="button" size="sm" variant="outline" disabled={lookupPage >= 50 || lookupPage * 10 >= lookupResponse.total || openLibrarySearchMutation.isPending} onClick={() => {
                        const nextPage = lookupPage + 1;
                        setLookupPage(nextPage);
                        setLookupResponse(null);
                        openLibrarySearchMutation.mutate(nextPage);
                      }}>Next</Button>
                    </div>
                  </section>
                )}

                {selectedOpenLibraryBook && (
                  <section aria-label="Selected Open Library metadata preview" className="rounded-lg border border-blue-200 bg-blue-50 p-4">
                    <div className="flex gap-4">
                      {selectedOpenLibraryBook.coverUrl ? (
                        <img src={selectedOpenLibraryBook.coverUrl} alt="" className="h-36 w-24 rounded object-cover" />
                      ) : (
                        <div className="flex h-36 w-24 items-center justify-center rounded bg-white text-xs text-slate-500">No cover</div>
                      )}
                      <div className="min-w-0 space-y-1">
                        <h3 className="font-semibold">{selectedOpenLibraryBook.title}{selectedOpenLibraryBook.subtitle ? `: ${selectedOpenLibraryBook.subtitle}` : ""}</h3>
                        <p className="text-sm">{selectedOpenLibraryBook.authors.join(", ") || "Author not listed"}</p>
                        <p className="text-xs text-slate-600">
                          Publisher: {selectedOpenLibraryBook.publishers.join(", ") || "Not listed"} · Publication: {selectedOpenLibraryBook.publishedYear ?? "Not listed"}
                        </p>
                        <p className="text-xs text-slate-600">
                          Edition: {selectedOpenLibraryBook.edition ?? "Not listed"} · ISBNs: {selectedOpenLibraryBook.isbns.join(", ") || "Not listed"}
                        </p>
                        <p className="text-xs text-slate-600">
                          Languages: {selectedOpenLibraryBook.languages.join(", ") || "Not listed"} · Pages: {selectedOpenLibraryBook.numberOfPages ?? "Not listed"}
                        </p>
                        {selectedOpenLibraryBook.subjects.length > 0 && <p className="text-xs text-slate-600">Subjects: {selectedOpenLibraryBook.subjects.join(", ")}</p>}
                        {selectedOpenLibraryBook.description && <p className="mt-2 line-clamp-4 text-xs text-slate-700">{selectedOpenLibraryBook.description}</p>}
                        {selectedOpenLibraryBook.workId && <a className="text-xs text-blue-700 underline" href={`https://openlibrary.org/works/${selectedOpenLibraryBook.workId}`} target="_blank" rel="noreferrer">Open Library record</a>}
                        <p className="text-[11px] text-slate-500">Metadata provided by Open Library. Confirm and edit fields before importing.</p>
                      </div>
                    </div>
                    {duplicatesQuery.isLoading && <p role="status" className="mt-3 text-xs">Checking the institutional catalogue for possible duplicates…</p>}
                    {duplicateMatches.length > 0 && (
                      <div className="mt-3 space-y-2 border-t border-blue-200 pt-3">
                        <p className="text-sm font-medium">Possible existing catalogue matches</p>
                        {duplicateMatches.map((match) => (
                          <div key={match.book_id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                            <span>{match.title} — {match.author} ({match.match_reason})</span>
                            <Button type="button" size="sm" variant="outline" onClick={() => setCopyBookId(match.book_id)}>
                              Add a copy to this title
                            </Button>
                          </div>
                        ))}
                      </div>
                    )}
                  </section>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>{selectedOpenLibraryBook ? "Confirm and import catalogue metadata" : "Enter book manually"}</CardTitle>
                <CardDescription>Review and edit bibliographic details before saving. Physical copies remain separate records identified by institutional barcodes.</CardDescription>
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
                  <div className="flex items-end"><Button type="submit" disabled={createBookMutation.isPending || (selectedOpenLibraryBook !== null && (duplicatesQuery.isLoading || hasExactDuplicate))}>{createBookMutation.isPending ? "Saving..." : selectedOpenLibraryBook ? "Import selected title" : "Add title"}</Button></div>
                  {hasExactDuplicate && <p role="alert" className="text-sm text-amber-700 sm:col-span-2 lg:col-span-4">This edition or ISBN already exists. Add additional physical copies to the existing catalogue record instead of importing a duplicate.</p>}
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
                <CardDescription>Each physical copy gets a unique institutional accession number and barcode, with branch, shelf and acquisition details stored separately from provider metadata.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <form
                  className="grid gap-3 rounded border p-3 sm:grid-cols-4"
                  onSubmit={(event) => {
                    event.preventDefault();
                    branchMutation.mutate();
                  }}
                >
                  <p className="text-sm font-medium sm:col-span-4">Add library branch</p>
                  <label className="grid gap-1 text-sm">Branch code<Input required maxLength={24} value={branchCode} onChange={(event) => setBranchCode(event.target.value.toUpperCase())} /></label>
                  <label className="grid gap-1 text-sm">Branch name<Input required maxLength={120} value={branchName} onChange={(event) => setBranchName(event.target.value)} /></label>
                  <label className="grid gap-1 text-sm">Address<Input maxLength={2000} value={branchAddress} onChange={(event) => setBranchAddress(event.target.value)} /></label>
                  <div className="flex items-end"><Button type="submit" variant="outline" disabled={branchMutation.isPending}>Create branch</Button></div>
                </form>
                <form
                  className="grid gap-3 rounded border p-3 sm:grid-cols-3 lg:grid-cols-4"
                  onSubmit={(event) => {
                    event.preventDefault();
                    addCopyMutation.mutate();
                  }}
                >
                  <p className="text-sm font-medium sm:col-span-3 lg:col-span-4">Register physical copies</p>
                  <label className="grid gap-1 text-sm">
                    Catalogue edition
                    <select className="rounded border px-3 py-2" required value={copyBookId} onChange={(event) => setCopyBookId(event.target.value)}>
                      <option value="">Select a title</option>
                      {books.map((book) => <option key={book.id} value={book.id}>{book.title}</option>)}
                    </select>
                  </label>
                  <label className="grid gap-1 text-sm">Number of copies<Input type="number" min="1" max="500" step="1" required value={copyCount} onChange={(event) => setCopyCount(event.target.value)} /></label>
                  <label className="grid gap-1 text-sm">Branch<select className="rounded border px-3 py-2" required value={copyBranchId} onChange={(event) => setCopyBranchId(event.target.value)}><option value="">Select branch</option>{branches.filter((branch) => branch.is_active).map((branch) => <option key={branch.id} value={branch.id}>{branch.name} ({branch.branch_code})</option>)}</select></label>
                  <label className="grid gap-1 text-sm">Classification<Input maxLength={80} value={copyClassification} onChange={(event) => setCopyClassification(event.target.value)} /></label>
                  <label className="grid gap-1 text-sm">Shelf<Input maxLength={80} value={copyShelf} onChange={(event) => setCopyShelf(event.target.value)} /></label>
                  <label className="grid gap-1 text-sm">Rack<Input maxLength={80} value={copyRack} onChange={(event) => setCopyRack(event.target.value)} /></label>
                  <label className="grid gap-1 text-sm">Acquisition method<select className="rounded border px-3 py-2" value={copyAcquisitionMethod} onChange={(event) => setCopyAcquisitionMethod(event.target.value as typeof copyAcquisitionMethod)}><option value="purchase">Purchase</option><option value="donation">Donation</option><option value="transfer">Transfer</option><option value="other">Other</option></select></label>
                  <label className="grid gap-1 text-sm">Acquisition date<Input type="date" value={copyAcquisitionDate} onChange={(event) => setCopyAcquisitionDate(event.target.value)} /></label>
                  <label className="grid gap-1 text-sm">Purchase/donation reference<Input maxLength={120} value={copyAcquisitionReference} onChange={(event) => setCopyAcquisitionReference(event.target.value)} /></label>
                  <label className="grid gap-1 text-sm">Supplier or donor<Input maxLength={180} value={copySupplierDonor} onChange={(event) => setCopySupplierDonor(event.target.value)} /></label>
                  <label className="grid gap-1 text-sm">Acquisition value (KES)<Input type="number" min="0" step="0.01" value={copyPrice} onChange={(event) => setCopyPrice(event.target.value)} /></label>
                  <label className="grid gap-1 text-sm">Funding source<Input maxLength={120} value={copyFundingSource} onChange={(event) => setCopyFundingSource(event.target.value)} /></label>
                  <label className="grid gap-1 text-sm">Physical condition<select className="rounded border px-3 py-2" value={copyCondition} onChange={(event) => setCopyCondition(event.target.value as typeof copyCondition)}><option value="new">New</option><option value="good">Good</option><option value="fair">Fair</option><option value="poor">Poor</option><option value="damaged">Damaged</option></select></label>
                  <div className="flex items-end"><Button type="submit" disabled={addCopyMutation.isPending || !books.length || !copyBranchId}>Accession copies</Button></div>
                </form>
                {accessionLabels.length > 0 && (
                  <section className="library-copy-labels space-y-3 rounded border p-3">
                    <div className="flex items-center justify-between print:hidden">
                      <p className="text-sm font-medium">New accession labels</p>
                      <Button type="button" size="sm" variant="outline" onClick={() => window.print()}>Print labels</Button>
                    </div>
                    <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                      {accessionLabels.map((copy) => (
                        <div key={copy.id} className="rounded border border-dashed p-3 text-center">
                          <p className="text-xs">EduCore Library</p>
                          <p className="font-mono text-lg font-bold">{copy.accession_number}</p>
                          <p className="font-mono text-xs">Barcode: {copy.barcode}</p>
                          <AccessionBarcode value={copy.barcode} />
                        </div>
                      ))}
                    </div>
                  </section>
                )}
                <style>{`@media print { body * { visibility: hidden; } .library-copy-labels, .library-copy-labels * { visibility: visible; } .library-copy-labels { position: absolute; left: 0; top: 0; width: 100%; } .library-copy-labels > div:last-child { grid-template-columns: repeat(3, 1fr); } }`}</style>
                <DataTable data={copies} columns={copyColumns} emptyMessage="No physical copies have been entered." />
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Physical stocktake & verification</CardTitle>
                <CardDescription>Start a branch-scoped snapshot, scan accession barcodes, and reconcile missing, unrecorded, misplaced, and shelf-location exceptions.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid gap-3 md:grid-cols-3">
                  <label className="grid gap-1 text-sm">Stocktake title<Input required maxLength={160} value={stocktakeTitle} onChange={(event) => setStocktakeTitle(event.target.value)} /></label>
                  <label className="grid gap-1 text-sm">Branch<select className="rounded border px-3 py-2" required value={copyBranchId} onChange={(event) => setCopyBranchId(event.target.value)}><option value="">Select branch</option>{branches.filter((branch) => branch.is_active).map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}</select></label>
                  <div className="flex items-end"><Button type="button" disabled={!copyBranchId || startStocktakeMutation.isPending || stocktakes.some((stocktake) => stocktake.branch_id === copyBranchId && stocktake.status === "in_progress")} onClick={() => startStocktakeMutation.mutate()}>Start stocktake</Button></div>
                </div>
                <DataTable data={stocktakes} columns={stocktakeColumns} emptyMessage="No stocktakes have been started." />
                {stocktakes.some((stocktake) => stocktake.status === "in_progress" || stocktake.status === "pending_review") && (
                  <label className="grid max-w-xl gap-1 text-sm">Select active stocktake or pending review<select className="rounded border px-3 py-2" value={stocktakeId} onChange={(event) => setStocktakeId(event.target.value)}><option value="">Select stocktake</option>{stocktakes.filter((stocktake) => stocktake.status === "in_progress" || stocktake.status === "pending_review").map((stocktake) => <option key={stocktake.id} value={stocktake.id}>{stocktake.branch_name} · {stocktake.title} ({stocktake.status.replace("_", " ")})</option>)}</select></label>
                )}
                {selectedStocktake?.status === "in_progress" && (
                  <>
                    <div className="grid gap-3 md:grid-cols-[1fr_1fr_auto]">
                      <label className="grid gap-1 text-sm">Scan or enter copy barcode<Input autoFocus required maxLength={64} value={stocktakeBarcode} onChange={(event) => setStocktakeBarcode(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); if (stocktakeBarcode.trim()) stocktakeScanMutation.mutate(); } }} /></label>
                      <label className="grid gap-1 text-sm">Observed shelf location (optional)<Input maxLength={80} value={observedShelfLocation} onChange={(event) => setObservedShelfLocation(event.target.value)} /></label>
                      <div className="flex items-end"><Button type="button" disabled={!stocktakeBarcode.trim() || stocktakeScanMutation.isPending} onClick={() => stocktakeScanMutation.mutate()}>Verify copy</Button></div>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded bg-slate-50 p-3 text-sm">
                      <span>{selectedStocktake.verified_count} verified of {selectedStocktake.expected_count}; {selectedStocktake.missing_count} not yet found</span>
                      <Button type="button" variant="outline" disabled={completeStocktakeMutation.isPending} onClick={() => completeStocktakeMutation.mutate()}>Complete and report</Button>
                    </div>
                    <DataTable data={stocktakeScans} columns={stocktakeScanColumns} emptyMessage="No copies scanned yet." />
                  </>
                )}
                {selectedStocktake?.status === "pending_review" && (
                  <section className="space-y-3 rounded border border-amber-200 bg-amber-50/60 p-4">
                    <div>
                      <h3 className="font-semibold">Independent stocktake review</h3>
                      <p className="text-sm text-slate-600">Approval marks still-available, unverified copies at this branch as lost. The staff member who opened or completed the stocktake cannot approve it.</p>
                    </div>
                    <label className="grid max-w-xl gap-1 text-sm">
                      Review note or rejection reason
                      <textarea
                        maxLength={2000}
                        rows={2}
                        className="rounded border px-3 py-2"
                        value={stocktakeReviewNote}
                        onChange={(event) => setStocktakeReviewNote(event.target.value)}
                      />
                    </label>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        type="button"
                        disabled={stocktakeReviewMutation.isPending}
                        onClick={() => stocktakeReviewMutation.mutate({ decision: "approved" })}
                      >
                        Approve and reconcile
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        disabled={stocktakeReviewMutation.isPending || stocktakeReviewNote.trim().length < 3}
                        onClick={() => stocktakeReviewMutation.mutate({ decision: "rejected" })}
                      >
                        Reject review
                      </Button>
                    </div>
                  </section>
                )}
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
                <CardTitle>Student loan renewal requests</CardTitle>
                <CardDescription>Approve or decline a renewal request. Approval extends the due date only when the renewal limit and reservation queue allow it.</CardDescription>
              </CardHeader>
              <CardContent>
                <DataTable data={renewalRequests} columns={renewalColumns} emptyMessage="No pending renewal requests." />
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
