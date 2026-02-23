import { ENCRYPTION_ALGO_VERSION } from "@/lib/constants";

const PBKDF2_ITERATIONS = 250000;
const SALT_LENGTH = 16;
const IV_LENGTH = 12;

type EncryptResult = {
  ciphertext: Uint8Array<ArrayBuffer>;
  iv: Uint8Array<ArrayBuffer>;
  salt: Uint8Array<ArrayBuffer>;
  algoVersion: string;
};

function getSubtleCrypto(): SubtleCrypto {
  const cryptoRef = globalThis.crypto;
  if (!cryptoRef?.subtle) {
    throw new Error("Web Crypto API is unavailable.");
  }
  return cryptoRef.subtle;
}

function randomBytes(length: number): Uint8Array<ArrayBuffer> {
  const output = new Uint8Array(new ArrayBuffer(length));
  globalThis.crypto.getRandomValues(output);
  return output;
}

async function deriveAesKey(passphrase: string, salt: Uint8Array<ArrayBuffer>): Promise<CryptoKey> {
  if (!passphrase.trim()) {
    throw new Error("Encryption passphrase is required.");
  }

  const subtle = getSubtleCrypto();
  const keyMaterial = await subtle.importKey(
    "raw",
    new TextEncoder().encode(passphrase),
    "PBKDF2",
    false,
    ["deriveKey"],
  );

  return subtle.deriveKey(
    {
      name: "PBKDF2",
      hash: "SHA-256",
      salt,
      iterations: PBKDF2_ITERATIONS,
    },
    keyMaterial,
    {
      name: "AES-GCM",
      length: 256,
    },
    false,
    ["encrypt", "decrypt"],
  );
}

export async function encryptBytes(
  plain: Uint8Array<ArrayBuffer>,
  passphrase: string,
): Promise<EncryptResult> {
  const subtle = getSubtleCrypto();
  const salt = randomBytes(SALT_LENGTH);
  const iv = randomBytes(IV_LENGTH);
  const key = await deriveAesKey(passphrase, salt);

  const ciphertext = await subtle.encrypt(
    {
      name: "AES-GCM",
      iv,
    },
    key,
    plain,
  );

  return {
    ciphertext: new Uint8Array(ciphertext as ArrayBuffer),
    iv,
    salt,
    algoVersion: ENCRYPTION_ALGO_VERSION,
  };
}

export async function decryptBytes(
  ciphertext: Uint8Array<ArrayBuffer>,
  passphrase: string,
  iv: Uint8Array<ArrayBuffer>,
  salt: Uint8Array<ArrayBuffer>,
): Promise<Uint8Array<ArrayBuffer>> {
  const subtle = getSubtleCrypto();
  const key = await deriveAesKey(passphrase, salt);

  const plain = await subtle.decrypt(
    {
      name: "AES-GCM",
      iv,
    },
    key,
    ciphertext,
  );

  return new Uint8Array(plain as ArrayBuffer);
}

export async function encryptBlob(blob: Blob, passphrase: string): Promise<EncryptResult> {
  const arrayBuffer = await blob.arrayBuffer();
  return encryptBytes(new Uint8Array(arrayBuffer), passphrase);
}
