import type { QrPayload } from '../types/exam';

const PBKDF2_ITERATIONS = 100_000;
const SALT_BYTES = 12;
const IV_BYTES = 12;
const KEY_CACHE_NAME = 'smart_exam_grader_session_key';

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(input: string): Uint8Array {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  const binary = atob(padded + '='.repeat(padLen));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

async function deriveAesKey(password: string, salt: Uint8Array): Promise<CryptoKey> {
  const enc = new TextEncoder();
  const baseKey = await crypto.subtle.importKey(
    'raw',
    enc.encode(password),
    'PBKDF2',
    false,
    ['deriveKey'],
  );
  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: toArrayBuffer(salt),
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

/**
 * Generates a salted SHA-256 verifier string to validate the teacher's password locally
 * without storing the plaintext password.
 */
export async function createPasswordVerifier(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const enc = new TextEncoder();
  const combined = new Uint8Array(salt.length + enc.encode(password).length);
  combined.set(salt, 0);
  combined.set(enc.encode(password), salt.length);
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', combined));
  return `${toBase64Url(salt)}.${toBase64Url(digest)}`;
}

export async function verifyPassword(password: string, verifier: string): Promise<boolean> {
  const parts = verifier.split('.');
  if (parts.length !== 2) return false;
  const salt = fromBase64Url(parts[0]);
  const expected = parts[1];
  const enc = new TextEncoder();
  const pwdBytes = enc.encode(password);
  const combined = new Uint8Array(salt.length + pwdBytes.length);
  combined.set(salt, 0);
  combined.set(pwdBytes, salt.length);
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', combined));
  return toBase64Url(digest) === expected;
}

/**
 * Compact optional JSON encryption using AES-GCM-256.
 * Prefix `SEG1:` identifies our encrypted QR tokens quickly during scanning.
 */
export async function encryptQrPayload(payload: QrPayload, password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(SALT_BYTES));
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const key = await deriveAesKey(password, salt);
  const plainBytes = new TextEncoder().encode(JSON.stringify(payload));
  const cipherBuffer = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(iv) },
    key,
    toArrayBuffer(plainBytes),
  );
  const cipherBytes = new Uint8Array(cipherBuffer);
  const out = new Uint8Array(salt.length + iv.length + cipherBytes.length);
  out.set(salt, 0);
  out.set(iv, salt.length);
  out.set(cipherBytes, salt.length + iv.length);
  return `SEG1:${toBase64Url(out)}`;
}

export async function decryptQrPayload(token: string, password: string): Promise<QrPayload> {
  if (!token.startsWith('SEG1:')) {
    throw new Error('هذا الـ QR Code لا يخص نظام المصحح الذكي.');
  }
  const raw = fromBase64Url(token.slice(5));
  if (raw.length <= SALT_BYTES + IV_BYTES + 16) {
    throw new Error('بيانات الـ QR Code غير مكتملة أو تالفة.');
  }
  const salt = raw.slice(0, SALT_BYTES);
  const iv = raw.slice(SALT_BYTES, SALT_BYTES + IV_BYTES);
  const cipherBytes = raw.slice(SALT_BYTES + IV_BYTES);
  const key = await deriveAesKey(password, salt);
  try {
    const plainBuffer = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: toArrayBuffer(iv) },
      key,
      toArrayBuffer(cipherBytes),
    );
    const json = new TextDecoder().decode(plainBuffer);
    const parsed = JSON.parse(json) as QrPayload;
    if (parsed.v !== 1 || !Array.isArray(parsed.q)) {
      throw new Error('صيغة بيانات الامتحان غير مدعومة.');
    }
    return parsed;
  } catch {
    throw new Error('كلمة السر غير صحيحة أو تعذّر فك تشفير الورقة.');
  }
}

export function rememberPasswordLocally(password: string): void {
  try {
    localStorage.setItem(KEY_CACHE_NAME, btoa(unescape(encodeURIComponent(password))));
  } catch {
    // ignore storage errors
  }
}

export function loadRememberedPassword(): string | null {
  try {
    const raw = localStorage.getItem(KEY_CACHE_NAME);
    if (!raw) return null;
    return decodeURIComponent(escape(atob(raw)));
  } catch {
    return null;
  }
}

export function clearRememberedPassword(): void {
  try {
    localStorage.removeItem(KEY_CACHE_NAME);
  } catch {
    // ignore
  }
}
