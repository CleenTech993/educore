import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BookOpen } from "lucide-react";
import { useAuth } from "../../../core/auth/AuthContext";
import { ModuleGate } from "../../../shared/components/ModuleGate";
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, Input, KpiCard, Label } from "../../../shared/components/ui";
import { DataTable } from "../../../shared/components/DataTable";
import { LoadingState, SuccessBanner } from "../../../shared/components/PageStates";
import { addLibraryBook, listLibraryBooks, listLibraryLoans, type LibraryBookRow } from "../services/libraryService";

export function LibraryPage() {
  const { session } = useAuth();
  const tenantId = session?.activeTenantId ?? "";
  const queryClient = useQueryClient();
  const [title, setTitle] = useState("");
  const [author, setAuthor] = useState("");
  const [category, setCategory] = useState("Engineering");
  const [isbn, setIsbn] = useState("");
  const [feedback, setFeedback] = useState<string | null>(null);

  const booksQuery = useQuery({ queryKey: ["library-books", tenantId], queryFn: () => listLibraryBooks(tenantId), enabled: Boolean(tenantId) });
  const loansQuery = useQuery({ queryKey: ["library-loans", tenantId], queryFn: () => listLibraryLoans(tenantId), enabled: Boolean(tenantId) });

  const addMutation = useMutation({
    mutationFn: () => addLibraryBook(tenantId, { title, author, category, isbn, is_digital: false }),
    onSuccess: () => {
      setFeedback("Book added to library catalogue.");
      setTitle("");
      setAuthor("");
      setIsbn("");
      void queryClient.invalidateQueries({ queryKey: ["library-books", tenantId] });
    },
  });

  const loans = loansQuery.data ?? [];

  return (
    <ModuleGate moduleCode="library" requiredPermission="library.manage" moduleTitle="Library Management">
      <div className="space-y-6">
        <div>
          <h1 className="text-xl font-bold">Library & Digital Resource Centre</h1>
          <p className="text-xs text-slate-500">ISBN catalogue, physical & e-book holdings, borrowing, returns & overdue fine tracking.</p>
        </div>

        {feedback && <SuccessBanner message={feedback} />}

        <div className="grid gap-4 sm:grid-cols-3">
          <KpiCard title="Catalogue Titles" value={(booksQuery.data ?? []).length} icon={<BookOpen className="h-4 w-4" />} />
          <KpiCard title="Active Loans" value={loans.filter((l) => !l.returned_at).length} />
          <KpiCard title="Overdue Loans" value={loans.filter((l) => !l.returned_at && new Date(l.due_date) < new Date()).length} />
        </div>

        <Card>
          <CardHeader><CardTitle>Acquire / Catalogue Book</CardTitle></CardHeader>
          <CardContent className="grid gap-3 sm:grid-cols-4">
            <div><Label>Title</Label><Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Electrical Installation Principles" /></div>
            <div><Label>Author</Label><Input value={author} onChange={(e) => setAuthor(e.target.value)} placeholder="Trevor Linsley" /></div>
            <div><Label>Category</Label><Input value={category} onChange={(e) => setCategory(e.target.value)} /></div>
            <div><Label>ISBN</Label><Input value={isbn} onChange={(e) => setIsbn(e.target.value)} placeholder="978-..." /></div>
            <div className="sm:col-span-4">
              <Button size="sm" onClick={() => addMutation.mutate()} disabled={!title || !author || addMutation.isPending}>
                Add to Catalogue
              </Button>
            </div>
          </CardContent>
        </Card>

        {booksQuery.isLoading ? <LoadingState /> : (
          <Card>
            <CardHeader><CardTitle>Library Holdings</CardTitle></CardHeader>
            <CardContent>
              <DataTable<LibraryBookRow>
                data={booksQuery.data ?? []}
                columns={[
                  { key: "title", header: "Title", render: (b) => b.title },
                  { key: "author", header: "Author", render: (b) => b.author },
                  { key: "cat", header: "Category", render: (b) => <Badge tone="info">{b.category}</Badge> },
                  { key: "isbn", header: "ISBN", render: (b) => <span className="font-mono text-xs">{b.isbn ?? "-"}</span> },
                ]}
                exportFilename="library-catalogue.csv"
              />
            </CardContent>
          </Card>
        )}
      </div>
    </ModuleGate>
  );
}
