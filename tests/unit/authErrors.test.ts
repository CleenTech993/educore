import { describe, expect, it } from "vitest";
import { getErrorMessage } from "../../src/core/auth/authErrors";

describe("authentication error messages", () => {
  it("preserves messages from Supabase error objects", () => {
    expect(getErrorMessage({ message: "Database schema is out of date" }, "Authentication failed"))
      .toBe("Database schema is out of date");
  });

  it("uses the fallback when the error has no usable message", () => {
    expect(getErrorMessage({ code: "unknown" }, "Authentication failed")).toBe("Authentication failed");
    expect(getErrorMessage({ message: "  " }, "Authentication failed")).toBe("Authentication failed");
  });
});
