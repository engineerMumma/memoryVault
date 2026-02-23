import { webcrypto } from "node:crypto";
import { describe, expect, it } from "vitest";
import { decryptBytes, encryptBytes } from "@/lib/crypto";

if (!globalThis.crypto) {
  Object.defineProperty(globalThis, "crypto", {
    value: webcrypto,
  });
}

describe("encryption roundtrip", () => {
  it("encrypts and decrypts bytes with the same passphrase", async () => {
    const plain = new TextEncoder().encode("project-memoryvault");

    const encrypted = await encryptBytes(plain, "strong-passphrase");
    const decrypted = await decryptBytes(
      encrypted.ciphertext,
      "strong-passphrase",
      encrypted.iv,
      encrypted.salt,
    );

    expect(new TextDecoder().decode(decrypted)).toBe("project-memoryvault");
  });
});
