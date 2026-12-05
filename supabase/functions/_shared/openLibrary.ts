export const OPEN_LIBRARY_SEARCH_FIELDS = [
  "query",
  "title",
  "author",
  "isbn",
  "publisher",
  "subject",
  "language",
] as const;

export type OpenLibrarySearchField = (typeof OPEN_LIBRARY_SEARCH_FIELDS)[number];

export interface OpenLibraryLookupInput {
  type: OpenLibrarySearchField;
  query: string;
  page: number;
  pageSize: number;
}

export interface OpenLibraryBook {
  title: string;
  subtitle: string | null;
  edition: string | null;
  authors: string[];
  publishers: string[];
  subjects: string[];
  languages: string[];
  isbns: string[];
  workId: string | null;
  editionId: string | null;
  coverUrl: string | null;
  description: string | null;
  publishedYear: number | null;
  firstPublishedYear: number | null;
  numberOfPages: number | null;
}

export interface OpenLibraryLookupResponse {
  queryType: OpenLibrarySearchField;
  query: string;
  page: number;
  pageSize: number;
  total: number;
  results: OpenLibraryBook[];
}

export class OpenLibraryInputError extends Error {}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function boundedString(value: unknown, maximum: number): string | null {
  if (typeof value !== "string") return null;
  const result = value.trim();
  return result ? result.slice(0, maximum) : null;
}

function stringList(value: unknown, maximumItems = 20): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .slice(0, maximumItems)
    .map((item) => typeof item === "string" ? item.trim() : "")
    .filter(Boolean)
    .map((item) => item.slice(0, 200));
}

function nestedStringList(value: unknown, property: string): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .slice(0, 20)
    .map((item) => isRecord(item) ? boundedString(item[property], 200) : null)
    .filter((item): item is string => item !== null);
}

function openLibraryId(value: unknown, kind: "W" | "M"): string | null {
  if (typeof value !== "string") return null;
  const id = value.startsWith("/") ? value.split("/").pop() ?? "" : value;
  return new RegExp(`^OL[0-9]+${kind}$`).test(id) ? id : null;
}

export function normalizeIsbn(value: string): string | null {
  const isbn = value.replace(/[\s-]/g, "").toUpperCase();
  if (/^\d{9}[\dX]$/.test(isbn)) {
    let sum = 0;
    for (let index = 0; index < 10; index += 1) {
      const digit = isbn[index] === "X" ? 10 : Number(isbn[index]);
      sum += digit * (10 - index);
    }
    return sum % 11 === 0 ? isbn : null;
  }
  if (/^\d{13}$/.test(isbn)) {
    const sum = Array.from(isbn, (digit, index) =>
      Number(digit) * (index % 2 === 0 ? 1 : 3)
    ).reduce((total, digit) => total + digit, 0);
    return sum % 10 === 0 ? isbn : null;
  }
  return null;
}

export function safeCoverUrl(value: unknown): string | null {
  if (!Number.isSafeInteger(value) || (value as number) <= 0) return null;
  return `https://covers.openlibrary.org/b/id/${value}-M.jpg?default=false`;
}

export function isSafeCoverUrl(value: unknown): value is string {
  if (typeof value !== "string") return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:" &&
      url.hostname === "covers.openlibrary.org" &&
      /^\/b\/id\/[1-9]\d*-M\.jpg$/.test(url.pathname) &&
      url.search === "?default=false";
  } catch {
    return false;
  }
}

export function parseOpenLibraryLookupInput(value: unknown): OpenLibraryLookupInput {
  if (!isRecord(value)) throw new OpenLibraryInputError("A JSON object is required.");
  const allowed = new Set(["type", "query", "page", "pageSize"]);
  if (Object.keys(value).some((key) => !allowed.has(key))) {
    throw new OpenLibraryInputError("The request contains unsupported fields.");
  }

  const type = value.type;
  if (!OPEN_LIBRARY_SEARCH_FIELDS.includes(type as OpenLibrarySearchField)) {
    throw new OpenLibraryInputError("Choose a supported search type.");
  }
  const searchType = type as OpenLibrarySearchField;
  if (typeof value.query !== "string") {
    throw new OpenLibraryInputError("A search query is required.");
  }
  const query = value.query.trim();
  if (!query || query.length > 200 || /[\u0000-\u001f\u007f]/.test(query)) {
    throw new OpenLibraryInputError("The search query must be 1–200 printable characters.");
  }
  const page = value.page === undefined ? 1 : value.page;
  const pageSize = value.pageSize === undefined ? 10 : value.pageSize;
  if (!Number.isInteger(page) || (page as number) < 1 || (page as number) > 50) {
    throw new OpenLibraryInputError("Page must be an integer from 1 to 50.");
  }
  if (!Number.isInteger(pageSize) || (pageSize as number) < 1 || (pageSize as number) > 20) {
    throw new OpenLibraryInputError("Page size must be an integer from 1 to 20.");
  }
  if (searchType === "isbn") {
    const isbn = normalizeIsbn(query);
    if (!isbn) throw new OpenLibraryInputError("Enter a valid ISBN-10 or ISBN-13.");
    return { type: searchType, query: isbn, page: 1, pageSize: 1 };
  }
  return { type: searchType, query, page: page as number, pageSize: pageSize as number };
}

export function mapOpenLibrarySearchDocument(value: unknown): OpenLibraryBook | null {
  if (!isRecord(value)) return null;
  const title = boundedString(value.title, 500);
  if (!title) return null;
  const key = openLibraryId(value.key, "W");
  const editionKeys = Array.isArray(value.edition_key) ? value.edition_key : [];
  const editionId = editionKeys.map((item) => openLibraryId(item, "M")).find(Boolean) ?? null;
  const isbns = stringList(value.isbn, 20)
    .map(normalizeIsbn)
    .filter((isbn): isbn is string => isbn !== null);
  return {
    title,
    subtitle: boundedString(value.subtitle, 500),
    edition: null,
    authors: stringList(value.author_name),
    publishers: stringList(value.publisher, 10),
    subjects: stringList(value.subject, 20),
    languages: stringList(value.language, 10),
    isbns: Array.from(new Set(isbns)).slice(0, 10),
    workId: key,
    editionId,
    coverUrl: safeCoverUrl(value.cover_i),
    description: null,
    publishedYear: Number.isInteger(value.first_publish_year) ? value.first_publish_year as number : null,
    firstPublishedYear: Number.isInteger(value.first_publish_year) ? value.first_publish_year as number : null,
    numberOfPages: Number.isInteger(value.number_of_pages_median) && (value.number_of_pages_median as number) > 0
      ? value.number_of_pages_median as number
      : null,
  };
}

function descriptionText(value: unknown): string | null {
  const text = typeof value === "string"
    ? value
    : isRecord(value)
    ? boundedString(value.value, 5000)
    : null;
  return text?.slice(0, 5000) ?? null;
}

export function mapOpenLibraryEdition(
  editionValue: unknown,
  workValue?: unknown,
  booksValue?: unknown,
  requestedIsbn?: string
): OpenLibraryBook | null {
  if (!isRecord(editionValue)) return null;
  const work = isRecord(workValue) ? workValue : null;
  const books = isRecord(booksValue) ? booksValue : null;
  const bookAuthors = books ? nestedStringList(books.authors, "name") : [];
  const editionIsbns = [
    ...stringList(editionValue.isbn_10, 10),
    ...stringList(editionValue.isbn_13, 10),
  ].map(normalizeIsbn).filter((isbn): isbn is string => isbn !== null);
  if (requestedIsbn) editionIsbns.push(requestedIsbn);
  const rawCover = Array.isArray(editionValue.covers)
    ? editionValue.covers.find((id) => Number.isSafeInteger(id) && (id as number) > 0)
    : null;
  const workCover = work && Array.isArray(work.covers)
    ? work.covers.find((id) => Number.isSafeInteger(id) && (id as number) > 0)
    : null;
  const authors = bookAuthors.length
    ? bookAuthors
    : nestedStringList(editionValue.authors, "name");
  const title = boundedString(editionValue.title, 500) ??
    (work ? boundedString(work.title, 500) : null);
  if (!title) return null;
  const publishDate = boundedString(books?.publish_date ?? editionValue.publish_date, 40);
  const yearMatch = publishDate?.match(/\b(1[0-9]{3}|20[0-9]{2}|2100)\b/);
  const firstPublishYearMatch = typeof work?.first_publish_date === "string"
    ? work.first_publish_date.match(/\b(1[0-9]{3}|20[0-9]{2}|2100)\b/)
    : null;
  const rawPageCount = books?.number_of_pages ?? editionValue.number_of_pages;

  return {
    title,
    subtitle: boundedString(editionValue.subtitle, 500),
    edition: boundedString(editionValue.edition_name ?? editionValue.edition_statement, 200),
    authors,
    publishers: books
      ? nestedStringList(books.publishers, "name").slice(0, 10)
      : stringList(editionValue.publishers, 10),
    subjects: work
      ? stringList(work.subjects, 20)
      : stringList(editionValue.subjects, 20),
    languages: Array.isArray(editionValue.languages)
      ? editionValue.languages
        .slice(0, 10)
        .map((language) => isRecord(language) && typeof language.key === "string"
          ? language.key.split("/").pop() ?? ""
          : "")
        .filter((language) => /^[a-z]{3}$/.test(language))
      : [],
    isbns: Array.from(new Set(editionIsbns)).slice(0, 10),
    workId: openLibraryId(Array.isArray(editionValue.works) ? editionValue.works[0]?.key : null, "W"),
    editionId: openLibraryId(editionValue.key, "M"),
    coverUrl: safeCoverUrl(rawCover ?? workCover),
    description: descriptionText(work?.description ?? editionValue.description),
    publishedYear: yearMatch ? Number(yearMatch[1]) : null,
    firstPublishedYear: firstPublishYearMatch ? Number(firstPublishYearMatch[1]) : null,
    numberOfPages: Number.isInteger(rawPageCount) && (rawPageCount as number) > 0 && (rawPageCount as number) <= 100000
      ? rawPageCount as number
      : null,
  };
}

export function parseOpenLibraryLookupResponse(value: unknown): OpenLibraryLookupResponse {
  if (!isRecord(value) ||
      !OPEN_LIBRARY_SEARCH_FIELDS.includes(value.queryType as OpenLibrarySearchField) ||
      typeof value.query !== "string" ||
      !Number.isInteger(value.page) ||
      !Number.isInteger(value.pageSize) ||
      !Number.isInteger(value.total) ||
      !Array.isArray(value.results)) {
    throw new Error("Open Library returned an invalid response.");
  }
  const results: OpenLibraryBook[] = value.results.map((result) => {
    if (!isRecord(result) || typeof result.title !== "string" ||
        !(result.subtitle === null || typeof result.subtitle === "string") ||
        !(result.edition === null || typeof result.edition === "string") ||
        !Array.isArray(result.authors) || !result.authors.every((item) => typeof item === "string") ||
        !Array.isArray(result.publishers) || !result.publishers.every((item) => typeof item === "string") ||
        !Array.isArray(result.subjects) || !result.subjects.every((item) => typeof item === "string") ||
        !Array.isArray(result.languages) || !result.languages.every((item) => typeof item === "string") ||
        !Array.isArray(result.isbns) || !result.isbns.every((item) => typeof item === "string") ||
        !(result.workId === null || typeof result.workId === "string") ||
        !(result.editionId === null || typeof result.editionId === "string") ||
        !(result.coverUrl === null || isSafeCoverUrl(result.coverUrl)) ||
        !(result.description === null || typeof result.description === "string") ||
        !(result.publishedYear === null || Number.isInteger(result.publishedYear)) ||
        !(result.firstPublishedYear === null || Number.isInteger(result.firstPublishedYear)) ||
        !(result.numberOfPages === null || (Number.isInteger(result.numberOfPages) && (result.numberOfPages as number) > 0))) {
      throw new Error("Open Library returned an invalid response.");
    }
    return result as unknown as OpenLibraryBook;
  });
  return {
    queryType: value.queryType as OpenLibrarySearchField,
    query: value.query,
    page: value.page as number,
    pageSize: value.pageSize as number,
    total: value.total as number,
    results,
  };
}
