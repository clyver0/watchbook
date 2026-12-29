import { jwtVerify, SignJWT } from 'jose';

export interface AuthTokenPayload {
  userId: string;
  email: string;
}

function getSecretKey(secret: string): Uint8Array {
  return new TextEncoder().encode(secret);
}

export async function signAuthToken(
  payload: AuthTokenPayload,
  jwtSecret: string,
  expiresIn = '30d',
): Promise<string> {
  return new SignJWT({ email: payload.email })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(payload.userId)
    .setIssuedAt()
    .setExpirationTime(expiresIn)
    .sign(getSecretKey(jwtSecret));
}

export async function verifyAuthToken(
  token: string,
  jwtSecret: string,
): Promise<AuthTokenPayload | null> {
  try {
    const { payload } = await jwtVerify(token, getSecretKey(jwtSecret), {
      algorithms: ['HS256'],
    });
    if (!payload.sub || typeof payload.email !== 'string') {
      return null;
    }
    return {
      userId: payload.sub,
      email: payload.email,
    };
  } catch {
    return null;
  }
}
