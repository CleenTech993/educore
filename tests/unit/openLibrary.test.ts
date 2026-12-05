import { describe, expect, it } from "vitest";
import {
  mapOpenLibraryEdition,
  mapOpenLibrarySearchDocument,
  normalizeIsbn,
  parseOpenLibraryLookupInput,
  parseOpenLibraryLookupResponse,
  safeCoverUrl,
} from "../../supabase/functions/_shared/openLibrary";

describe("Open Library metadata helpers", () => {
  it("normalizes separators and verifies ISBN-10 and ISBN-13 checksums", () => {
    expect(normalizeIsbn("0-306-40615-2")).toBe("0306406152");
    expect(normalizeIsbn("978-0-306-40615-7")).toBe("9780306406157");
    expect(normalizeIsbn("080442957X")).toBe("080442957X");
    expect(normalizeIsbn("0306406153")).toBeNull();
    expect(normalizeIsbn("9780306406158")).toBeNull();
  });

  it("validates supported input and enforces pagination and ISBN bounds", () => {
    expect(parseOpenLibraryLookupInput({
      type: "title",
      query: "  Education  ",
      page: 2,
      pageSize: 20,
    })).toEqual({ type: "title", query: "Education", page: 2, pageSize: 20 });
    expect(parseOpenLibraryLookupInput({ type: "isbn", query: "0-306-40615-2" }))
      .toEqual({ type: "isbn", query: "0306406152", page: 1, pageSize: 1 });
    expect(() => parseOpenLibraryLookupInput({
      type: "author",
      query: "Ada",
      page: 51,
    })).toThrow(/page must/i);
    expect(() => parseOpenLibraryLookupInput({ type: "isbn", query: "123" }))
      .toThrow(/valid ISBN/i);
  });

  it("maps only bounded metadata and constructs cover URLs from numeric cover IDs", () => {
    expect(mapOpenLibrarySearchDocument({
      key: "/works/OL123W",
      title: " A Book ",
      author_name: ["Author"],
      isbn: ["9780306406157", "not-an-isbn"],
      cover_i: 42,
      edition_key: ["OL99M"],
    })).toEqual({
      title: "A Book",
      subtitle: null,
      edition: null,
      authors: ["Author"],
      publishers: [],
      subjects: [],
      languages: [],
      isbns: ["9780306406157"],
      workId: "OL123W",
      editionId: "OL99M",
      coverUrl: "https://covers.openlibrary.org/b/id/42-M.jpg?default=false",
      description: null,
      publishedYear: null,
      firstPublishedYear: null,
      numberOfPages: null,
    });
    expect(safeCoverUrl("42")).toBeNull();
    expect(mapOpenLibraryEdition({
      key: "/books/OL9M",
      title: "Edition",
      isbn_13: ["9780306406157"],
      works: [{ key: "/works/OL123W" }],
      covers: [17],
    }, {
      title: "Work",
      subjects: ["History"],
      description: { value: "A work description" },
    }, {
      authors: [{ name: "Writer" }],
      publishers: [{ name: "Press" }],
      publish_date: "1998",
    })?.authors).toEqual(["Writer"]);
  });

  it("validates response payload fields and rejects unsafe external cover URLs", () => {
    const book = mapOpenLibrarySearchDocument({ title: "Valid", cover_i: 1 });
    expect(() => parseOpenLibraryLookupResponse({
      queryType: "title",
      query: "Valid",
      page: 1,
      pageSize: 10,
      total: 1,
      results: [{ ...book, coverUrl: "https://example.org/cover.jpg" }],
    })).toThrow(/invalid response/i);
  });
});
