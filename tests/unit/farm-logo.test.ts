import { expect, it } from "vitest";
import { FARM_LOGO_MAX_DATA_LENGTH, FARM_LOGO_MAX_INPUT_BYTES, isFarmLogoData, validateFarmLogoFile } from "@/lib/farm-logo";

it("accepts supported logo formats only within the upload size boundary", () => {
  expect(validateFarmLogoFile({ type: "image/png", size: 1 })).toBeNull();
  expect(validateFarmLogoFile({ type: "image/jpeg", size: FARM_LOGO_MAX_INPUT_BYTES })).toBeNull();
  expect(validateFarmLogoFile({ type: "image/webp", size: 100 })).toBeNull();
  expect(validateFarmLogoFile({ type: "image/svg+xml", size: 100 })).toContain("PNG, JPG ya WebP");
  expect(validateFarmLogoFile({ type: "image/png", size: 0 })).toContain("1 byte se 5 MB");
  expect(validateFarmLogoFile({ type: "image/png", size: FARM_LOGO_MAX_INPUT_BYTES + 1 })).toContain("1 byte se 5 MB");
});

it("accepts only bounded compact JPEG data URLs for storage", () => {
  expect(isFarmLogoData("data:image/jpeg;base64,/9j/2Q==")).toBe(true);
  expect(isFarmLogoData(null)).toBe(false);
  expect(isFarmLogoData("data:image/png;base64,iVBORw0KGgo=")).toBe(false);
  expect(isFarmLogoData("data:image/jpeg;base64,not!base64")).toBe(false);
  expect(isFarmLogoData(`data:image/jpeg;base64,${"a".repeat(FARM_LOGO_MAX_DATA_LENGTH)}`)).toBe(false);
});
