// Standard clinic salt for PBKDF2 key derivation
const CLINIC_SALT = new TextEncoder().encode('TPMD-SOMBAN-MEDIKA-BPJS-2026-KEY-SALT');

/**
 * Derives a 256-bit AES-GCM CryptoKey from a user-supplied secret passcode
 */
export async function deriveKeyFromPasscode(passcode: string): Promise<CryptoKey> {
  if (!passcode || passcode.trim().length < 6) {
    throw new Error('Passcode enkripsi minimal 6 karakter wajib diisi.');
  }

  const enc = new TextEncoder();
  const keyMaterial = await window.crypto.subtle.importKey(
    'raw',
    enc.encode(passcode),
    { name: 'PBKDF2' },
    false,
    ['deriveKey']
  );

  return window.crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: CLINIC_SALT,
      iterations: 100000,
      hash: 'SHA-256',
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    true,
    ['encrypt', 'decrypt']
  );
}

/**
 * Generates an ephemeral random 256-bit AES-GCM key when sealing records without a static passcode
 */
async function generateEphemeralAesKey(): Promise<CryptoKey> {
  return window.crypto.subtle.generateKey(
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

/**
 * Encrypts a plaintext string into a base64-encoded payload containing IV + Ciphertext.
 * Never falls back to plaintext Base64 and never uses hardcoded passcodes.
 */
export async function encryptData(plainText: string, passcode?: string): Promise<string> {
  if (typeof window === 'undefined' || !window.crypto || !window.crypto.subtle) {
    throw new Error('WebCrypto AES-GCM tidak tersedia pada lingkungan ini.');
  }

  const key =
    passcode && passcode.trim().length > 0
      ? await deriveKeyFromPasscode(passcode)
      : await generateEphemeralAesKey();

  const iv = window.crypto.getRandomValues(new Uint8Array(12)); // 96-bit IV standard for AES-GCM
  const enc = new TextEncoder();
  const encodedData = enc.encode(plainText);

  const ciphertext = await window.crypto.subtle.encrypt(
    {
      name: 'AES-GCM',
      iv,
    },
    key,
    encodedData
  );

  const combined = new Uint8Array(iv.length + ciphertext.byteLength);
  combined.set(iv, 0);
  combined.set(new Uint8Array(ciphertext), iv.length);

  let binary = '';
  for (let i = 0; i < combined.byteLength; i++) {
    binary += String.fromCharCode(combined[i]);
  }
  return btoa(binary);
}

/**
 * Decrypts a base64-encoded AES-GCM payload into plaintext string.
 * Requires the exact passcode and rejects tampered or invalid ciphertext without plaintext fallback.
 */
export async function decryptData(cipherBase64: string, passcode: string): Promise<string> {
  if (typeof window === 'undefined' || !window.crypto || !window.crypto.subtle) {
    throw new Error('WebCrypto AES-GCM tidak tersedia pada lingkungan ini.');
  }
  if (!passcode || passcode.trim().length < 6) {
    throw new Error('Masukkan passcode kunci keamanan (minimal 6 karakter) untuk mendekripsi.');
  }

  const binary = atob(cipherBase64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }

  if (bytes.length <= 12) {
    throw new Error('Format ciphertext tidak valid.');
  }

  const iv = bytes.slice(0, 12);
  const ciphertext = bytes.slice(12);
  const key = await deriveKeyFromPasscode(passcode);

  try {
    const decrypted = await window.crypto.subtle.decrypt(
      {
        name: 'AES-GCM',
        iv,
      },
      key,
      ciphertext
    );
    return new TextDecoder().decode(decrypted);
  } catch {
    throw new Error('Gagal mendekripsi data. Kunci keamanan tidak cocok atau data terenkripsi telah diubah.');
  }
}

/**
 * Mask sensitive data for display (e.g. NIK or No BPJS)
 */
export function maskSensitive(text: string, showStart = 4, showEnd = 3): string {
  if (!text) return '';
  if (text.length <= showStart + showEnd) return text;
  const start = text.slice(0, showStart);
  const end = text.slice(-showEnd);
  const maskedLength = text.length - showStart - showEnd;
  return `${start}${'*'.repeat(maskedLength)}${end}`;
}

export function maskName(name: string): string {
  if (!name) return '';
  const parts = name.trim().split(' ');
  return parts
    .map((p) => (p.length > 2 ? `${p[0]}${'*'.repeat(p.length - 2)}${p[p.length - 1]}` : p))
    .join(' ');
}
