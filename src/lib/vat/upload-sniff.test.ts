import { describe, expect, it } from "vitest";

import {
  isHeicUpload,
  isPdfUpload,
  sniffVatUploadBytes,
  sniffVatUploadFromMeta,
  vatSniffedContentType,
  vatSniffedExt,
  vatUploadRejectMessage,
} from "@/lib/vat/upload-sniff";

describe("vat upload sniff", () => {
  it("detects JPEG / PNG / WEBP / PDF magic bytes", () => {
    expect(sniffVatUploadBytes(Uint8Array.of(0xff, 0xd8, 0xff, 0xe0))).toBe(
      "jpeg"
    );
    expect(
      sniffVatUploadBytes(Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a))
    ).toBe("png");
    expect(sniffVatUploadBytes(Uint8Array.of(0x25, 0x50, 0x44, 0x46))).toBe(
      "pdf"
    );

    const webp = new Uint8Array(12);
    webp.set([0x52, 0x49, 0x46, 0x46], 0);
    webp.set([0x57, 0x45, 0x42, 0x50], 8);
    expect(sniffVatUploadBytes(webp)).toBe("webp");
  });

  it("detects HEIC ftyp brands used by iPhone Photos", () => {
    const heic = new Uint8Array(12);
    heic.set([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70], 0);
    heic.set([0x68, 0x65, 0x69, 0x63], 8); // heic
    expect(sniffVatUploadBytes(heic)).toBe("heic");

    const mif1 = new Uint8Array(12);
    mif1.set([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70], 0);
    mif1.set([0x6d, 0x69, 0x66, 0x31], 8); // mif1
    expect(sniffVatUploadBytes(mif1)).toBe("heic");
  });

  it("recognizes HEIC / PDF from name or MIME when magic is unavailable", () => {
    expect(isHeicUpload({ name: "IMG_0001.HEIC", type: "" })).toBe(true);
    expect(isHeicUpload({ name: "x.jpg", type: "image/heic" })).toBe(true);
    expect(isPdfUpload({ name: "bill.PDF", type: "" })).toBe(true);
    expect(sniffVatUploadFromMeta({ name: "a.heif", type: "" })).toBe("heic");
    expect(sniffVatUploadFromMeta({ name: "a.jpg", type: "" })).toBe("jpeg");
    expect(sniffVatUploadFromMeta({ name: "IMG_1234", type: "" })).toBe(null);
  });

  it("maps sniffed kinds to storage ext / content-type", () => {
    expect(vatSniffedExt("jpeg")).toBe("jpg");
    expect(vatSniffedContentType("jpeg")).toBe("image/jpeg");
    expect(vatSniffedExt("heic")).toBe(null);
    expect(vatSniffedContentType("pdf")).toBe("application/pdf");
  });

  it("returns Thai reject messages", () => {
    expect(vatUploadRejectMessage("too_large")).toMatch(/ใหญ่เกินไป/);
    expect(vatUploadRejectMessage("heic")).toMatch(/HEIC/);
    expect(vatUploadRejectMessage("invalid")).toMatch(/รองรับ/);
  });
});
