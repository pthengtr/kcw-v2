import { describe, expect, it } from "vitest";

import {
  isVatUploadCandidate,
  VAT_FILE_ACCEPT_ATTR,
} from "@/lib/vat/prepare-upload-file";

function fakeFile(
  name: string,
  type: string,
  size = 100
): File {
  const buf = new Uint8Array(size);
  return new File([buf], name, { type });
}

describe("isVatUploadCandidate", () => {
  it("accepts common phone photo types including HEIC", () => {
    expect(isVatUploadCandidate(fakeFile("a.jpg", "image/jpeg"))).toBe(true);
    expect(isVatUploadCandidate(fakeFile("a.PNG", "image/png"))).toBe(true);
    expect(isVatUploadCandidate(fakeFile("a.webp", "image/webp"))).toBe(true);
    expect(isVatUploadCandidate(fakeFile("a.heic", "image/heic"))).toBe(true);
    expect(isVatUploadCandidate(fakeFile("a.HEIF", ""))).toBe(true);
    expect(isVatUploadCandidate(fakeFile("doc.pdf", "application/pdf"))).toBe(
      true
    );
  });

  it("accepts empty MIME (Android / LINE) for sniff later", () => {
    expect(isVatUploadCandidate(fakeFile("IMG_20240101_120000", ""))).toBe(
      true
    );
    expect(
      isVatUploadCandidate(fakeFile("blob", "application/octet-stream"))
    ).toBe(true);
  });

  it("rejects empty files and obvious non-docs", () => {
    expect(isVatUploadCandidate(fakeFile("a.jpg", "image/jpeg", 0))).toBe(
      false
    );
    expect(isVatUploadCandidate(fakeFile("notes.docx", ""))).toBe(false);
    expect(
      isVatUploadCandidate(fakeFile("sheet.xlsx", "application/vnd.ms-excel"))
    ).toBe(false);
  });

  it("exposes a mobile-friendly accept attribute", () => {
    expect(VAT_FILE_ACCEPT_ATTR).toContain("image/*");
    expect(VAT_FILE_ACCEPT_ATTR).toContain(".heic");
    expect(VAT_FILE_ACCEPT_ATTR).toContain("application/pdf");
  });
});
