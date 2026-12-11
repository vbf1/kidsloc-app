export type PasswordExposureResult = {
  compromised: boolean;
  occurrences: number;
};

export class PasswordExposureCheckError extends Error {
  constructor() {
    super('Não foi possível verificar a senha agora. Verifique sua conexão e tente novamente.');
    this.name = 'PasswordExposureCheckError';
  }
}

/**
 * Checks a candidate password against Have I Been Pwned's free Pwned Passwords
 * range API. Only the first five characters of the SHA-1 hash leave the device;
 * the full password and full hash are never transmitted.
 */
export async function checkPasswordExposure(
  password: string,
): Promise<PasswordExposureResult> {
  try {
    const digest = await globalThis.crypto.subtle.digest(
      'SHA-1',
      new TextEncoder().encode(password),
    );
    const hash = Array.from(new Uint8Array(digest))
      .map((byte) => byte.toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase();

    const prefix = hash.slice(0, 5);
    const suffix = hash.slice(5);
    const response = await fetch(
      `https://api.pwnedpasswords.com/range/${prefix}`,
      {
        method: 'GET',
        headers: { 'Add-Padding': 'true' },
        cache: 'no-store',
        referrerPolicy: 'no-referrer',
      },
    );

    if (!response.ok) throw new PasswordExposureCheckError();

    const lines = (await response.text()).split(/\r?\n/);
    for (const line of lines) {
      const separator = line.indexOf(':');
      if (separator < 0) continue;
      if (line.slice(0, separator).trim().toUpperCase() !== suffix) continue;

      const occurrences = Number.parseInt(line.slice(separator + 1).trim(), 10);
      if (Number.isFinite(occurrences) && occurrences > 0) {
        return { compromised: true, occurrences };
      }
    }

    return { compromised: false, occurrences: 0 };
  } catch {
    throw new PasswordExposureCheckError();
  }
}
