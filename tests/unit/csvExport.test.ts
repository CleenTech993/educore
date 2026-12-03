import { describe, expect, it, vi } from "vitest";
import { downloadCsv } from "../../src/shared/utilities/cn";

function readBlob(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsText(blob);
  });
}

describe("CSV export", () => {
  it("neutralizes formula-leading text while preserving numeric values", async () => {
    const originalCreate = Object.getOwnPropertyDescriptor(URL, "createObjectURL");
    const originalRevoke = Object.getOwnPropertyDescriptor(URL, "revokeObjectURL");
    let exportedBlob: Blob | null = null;
    const createObjectURL = vi.fn((blob: Blob) => {
      exportedBlob = blob;
      return "blob:test";
    });
    const revokeObjectURL = vi.fn();
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
    Object.defineProperty(URL, "createObjectURL", { configurable: true, value: createObjectURL });
    Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: revokeObjectURL });

    try {
      downloadCsv("report.csv", ["Text", "Amount"], [["=1+1", -5], ["  @SUM(1,2)", 10]]);
      if (!exportedBlob) throw new Error("CSV export did not create its Blob.");
      const csv = await readBlob(exportedBlob);

      expect(csv).toContain(`"'=1+1","-5"`);
      expect(csv).toContain(`"'  @SUM(1,2)","10"`);
      expect(createObjectURL).toHaveBeenCalledOnce();
      expect(revokeObjectURL).toHaveBeenCalledWith("blob:test");
      expect(click).toHaveBeenCalledOnce();
    } finally {
      if (originalCreate) Object.defineProperty(URL, "createObjectURL", originalCreate);
      else Reflect.deleteProperty(URL, "createObjectURL");
      if (originalRevoke) Object.defineProperty(URL, "revokeObjectURL", originalRevoke);
      else Reflect.deleteProperty(URL, "revokeObjectURL");
      click.mockRestore();
    }
  });
});
