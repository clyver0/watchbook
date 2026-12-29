const PBKDF2_PREFIX = 'pbkdf2';
const PBKDF2_ITERATIONS = 100_000;
const PBKDF2_KEY_BITS = 256;
const SALT_BYTES = 16;

function toHex(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 1) {
    out += bytes[i]!.toString(16).padStart(2, '0');
  }
  return out;
}

function fromHex(hex: string): Uint8Array | null {
  if (hex.length === 0 || hex.length % 2 !== 0 || !/^[0-9a-f]+$/i.test(hex)) {
    return null;
  }
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i += 1) {
    out[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a[i]! ^ b[i]!;
  }
  return diff === 0;
}

async function derivePbkdf2(
  password: string,
  salt: Uint8Array,
  iterations: number,
): Promise<Uint8Array> {
  const enc = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    enc.encode(password),
    'PBKDF2',
    false,
    ['deriveBits'],
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: salt as BufferSource,
      iterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    PBKDF2_KEY_BITS,
  );
  return new Uint8Array(bits);
}

/**
 * Edge-safe (Cloudflare Workers + Node 22) password hashing via Web Crypto PBKDF2-SHA256.
 * Runs in ~2-4ms inside Workers' 10ms free-tier CPU budget.
 */
export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(SALT_BYTES));
  const derived = await derivePbkdf2(password, salt, PBKDF2_ITERATIONS);
  return `${PBKDF2_PREFIX}$${PBKDF2_ITERATIONS}$${toHex(salt)}$${toHex(derived)}`;
}

export async function verifyPassword(
  password: string,
  storedHash: string,
): Promise<boolean> {
  if (storedHash.startsWith(`${PBKDF2_PREFIX}$`)) {
    const parts = storedHash.split('$');
    if (parts.length !== 4) return false;
    const iterations = Number.parseInt(parts[1] ?? '', 10);
    const salt = fromHex(parts[2] ?? '');
    const expected = fromHex(parts[3] ?? '');
    if (
      !Number.isFinite(iterations) ||
      iterations < 10_000 ||
      iterations > 1_000_000 ||
      !salt ||
      !expected
    ) {
      return false;
    }
    const actual = await derivePbkdf2(password, salt, iterations);
    return constantTimeEqual(actual, expected);
  }

  // Legacy Node scrypt hash fallback (`saltHex:derivedHex`) for existing local SQLite accounts
  const legacyParts = storedHash.split(':');
  if (legacyParts.length === 2 && legacyParts[0] && legacyParts[1]) {
    try {
      const nodeCrypto = await import('node:crypto');
      const expected = fromHex(legacyParts[1]);
      if (!expected) return false;
      const actual = new Uint8Array(
        nodeCrypto.scryptSync(password, legacyParts[0], expected.length),
      );
      return constantTimeEqual(actual, expected);
    } catch {
      return false;
    }
  }

  return false;
}
