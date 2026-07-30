const VERSION = "v1";

export async function encryptToken(token: string, secret: string) {
  const key = await deriveKey(secret);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encoded = new TextEncoder().encode(token);
  const encrypted = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    encoded,
  );

  return `${VERSION}.${bytesToBase64(iv)}.${bytesToBase64(new Uint8Array(encrypted))}`;
}

export async function decryptToken(payload: string, secret: string) {
  const [version, encodedIv, encodedCiphertext] = payload.split(".");
  if (
    version !== VERSION ||
    !encodedIv ||
    !encodedCiphertext ||
    payload.split(".").length !== 3
  ) {
    throw new Error("Encrypted token payload is invalid");
  }

  const key = await deriveKey(secret);
  const decrypted = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: base64ToBytes(encodedIv) },
    key,
    base64ToBytes(encodedCiphertext),
  );
  return new TextDecoder().decode(decrypted);
}

async function deriveKey(secret: string) {
  if (secret.length < 24) {
    throw new Error("TOKEN_ENCRYPTION_KEY must contain at least 24 characters");
  }
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(secret),
  );
  return crypto.subtle.importKey("raw", digest, "AES-GCM", false, [
    "encrypt",
    "decrypt",
  ]);
}

function bytesToBase64(bytes: Uint8Array) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function base64ToBytes(value: string) {
  const binary = atob(value);
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}
