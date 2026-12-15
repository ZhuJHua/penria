import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { encodeQrMatrix } from "./qr-matrix";

// Better Auth createOTP with a deterministic 32-byte test secret.
function enrollment(issuer: string, email = "admin@example.com") {
  const name = encodeURIComponent(issuer);
  const secret = "GAYTEMZUGU3DOOBZGAYTEMZUGU3DOOBZGAYTEMZUGU3DOOBZGAYQ";
  return `otpauth://totp/${name}:${encodeURIComponent(email)}?secret=${secret}&issuer=${name}&digits=6&period=30`;
}

describe("TOTP QR matrices", () => {
  // Independent node-qrcode byte-mode M fixtures (SHA-256 of full module matrix).
  it.each([
    [
      enrollment("A", "a@b.co"),
      7,
      22,
      "02a46b1569b97bb6e91cea833cb2a0fd6a3952d8e7d6014c68e1bf3862ce14e4",
    ],
    [enrollment("笔记"), 9, 26, "2b65f5e19b40379a43ef00d73d09aa036dacadee7376b5c1987c9da3be71c9c1"],
    [
      enrollment("编辑部的来信与札记"),
      12,
      32,
      "6621d8f4082e9d368d2681fbeeab04de1bdb8424c4a0f6bb46f1f448061ba069",
    ],
  ] as const)("encodes the complete matrix for fixture %#", (uri, version, middle, hash) => {
    const { size, modules } = encodeQrMatrix(uri)!;
    expect(size).toBe(17 + 4 * version);
    for (const [row, col] of [
      [6, middle],
      [middle, 6],
    ] as const) {
      const pattern = Array.from({ length: 5 }, (_, offset) => {
        const start = (row - 2 + offset) * size + col - 2;
        return modules.slice(start, start + 5).join("");
      });
      expect(pattern).toEqual(["11111", "10001", "10101", "10001", "11111"]);
    }
    expect(createHash("sha256").update(modules).digest("hex")).toBe(hash);
  });

  it("selects by byte capacity through version 40", () => {
    expect(enrollment("Penria")).toHaveLength(134);
    expect(encodeQrMatrix("a".repeat(122))?.size).toBe(45);
    expect(encodeQrMatrix("a".repeat(123))?.size).toBe(49);
    expect(encodeQrMatrix("字".repeat(777))?.size).toBe(177);
    expect(encodeQrMatrix(`${"字".repeat(777)}a`)).toBeNull();
  });
});
