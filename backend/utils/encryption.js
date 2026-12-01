import crypto from "crypto";

const ALGORITHM = "aes-256-gcm";
const PREFIX = "enc:v1:";

let cachedKey = null;

const getKey = () => {
  if (cachedKey) return cachedKey;
  const keyB64 = process.env.MESSAGE_ENCRYPTION_KEY;
  if (!keyB64) {
    throw new Error("Missing required MESSAGE_ENCRYPTION_KEY environment variable");
  }
  const key = Buffer.from(keyB64, "base64");
  if (key.length !== 32) {
    throw new Error(
      "MESSAGE_ENCRYPTION_KEY must decode to exactly 32 bytes (base64-encoded AES-256 key)",
    );
  }
  cachedKey = key;
  return key;
};

export const encryptText = (plainText) => {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv(ALGORITHM, getKey(), iv);
  const ciphertext = Buffer.concat([
    cipher.update(plainText, "utf8"),
    cipher.final(),
  ]);
  const authTag = cipher.getAuthTag();
  return (
    PREFIX +
    [iv.toString("base64"), authTag.toString("base64"), ciphertext.toString("base64")].join(":")
  );
};

export const decryptText = (encoded) => {
  const raw = encoded.slice(PREFIX.length);
  const [ivB64, authTagB64, ciphertextB64] = raw.split(":");
  const iv = Buffer.from(ivB64, "base64");
  const authTag = Buffer.from(authTagB64, "base64");
  const ciphertext = Buffer.from(ciphertextB64, "base64");

  const decipher = crypto.createDecipheriv(ALGORITHM, getKey(), iv);
  decipher.setAuthTag(authTag);
  const plaintext = Buffer.concat([
    decipher.update(ciphertext),
    decipher.final(),
  ]);
  return plaintext.toString("utf8");
};

export const isEncrypted = (value) =>
  typeof value === "string" && value.startsWith(PREFIX);
