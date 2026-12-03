import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { InstitutionImageField } from "../../src/modules/institutions/components/InstitutionImageField";
import { uploadInstitutionImage } from "../../src/modules/institutions/services/institutionAssetService";

vi.mock("../../src/modules/institutions/services/institutionAssetService", () => ({
  uploadInstitutionImage: vi.fn(),
}));

describe("institution image source", () => {
  it("uploads a local image and updates the link field with its public URL", async () => {
    vi.mocked(uploadInstitutionImage).mockResolvedValue("https://cdn.example.org/school/logo.webp");
    const onChange = vi.fn();
    const file = new File(["image"], "logo.webp", { type: "image/webp" });

    render(
      <InstitutionImageField
        id="institution-logo"
        label="Institution Logo"
        kind="logo"
        tenantId="tenant-123"
        value=""
        onChange={onChange}
      />
    );

    fireEvent.change(screen.getByLabelText("Institution Logo", { selector: 'input[type="url"]' }), {
      target: { value: "https://school.example.org/logo.webp" },
    });
    fireEvent.change(screen.getByLabelText("Choose image from this device"), {
      target: { files: [file] },
    });

    await waitFor(() => {
      expect(uploadInstitutionImage).toHaveBeenCalledWith("tenant-123", "logo", file);
      expect(onChange).toHaveBeenCalledWith("https://cdn.example.org/school/logo.webp");
    });
  });
});
