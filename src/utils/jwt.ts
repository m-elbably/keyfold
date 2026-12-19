import { JWTPayload } from '../types';
import { LIMITS } from '../config/limits';
import { BRAND } from '../../shared/brand';

// All HS256 tokens share JWT_SECRET, so every token carries a `typ` claim and
// every verifier requires its own type. A token minted for one purpose can
// never be replayed as another.
type TokenType = 'access' | 'file_download' | 'attachment_upload' | 'send_file_download' | 'send_file_upload' | 'send_access';

const hmacKeyCache = new Map<string, Promise<CryptoKey>>();
const encoder = new TextEncoder();
const HEADER_B64 = base64UrlEncode(encoder.encode(JSON.stringify({ alg: 'HS256', typ: 'JWT' })));

function base64UrlEncode(data: Uint8Array): string {
  const base64 = btoa(String.fromCharCode(...data));
  return base64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlDecode(str: string): Uint8Array {
  str = str.replace(/-/g, '+').replace(/_/g, '/');
  while (str.length % 4) str += '=';
  const binary = atob(str);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function getHmacKey(secret: string): Promise<CryptoKey> {
  let cached = hmacKeyCache.get(secret);
  if (cached) return cached;
  cached = crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
  hmacKeyCache.set(secret, cached);
  return cached;
}

function nowSeconds(): number {
  return Math.floor(Date.now() / 1000);
}

async function signToken(payload: object, secret: string): Promise<string> {
  const data = `${HEADER_B64}.${base64UrlEncode(encoder.encode(JSON.stringify(payload)))}`;
  const signature = await crypto.subtle.sign('HMAC', await getHmacKey(secret), encoder.encode(data));
  return `${data}.${base64UrlEncode(new Uint8Array(signature))}`;
}

// Returns the payload only when the signature is valid, the token is unexpired
// and its `typ` matches. `required` lists claims that must be non-empty.
async function verifyToken<T extends { exp: number }>(
  token: string,
  secret: string,
  typ: TokenType,
  required: string[]
): Promise<T | null> {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const [headerB64, payloadB64, signatureB64] = parts;
    const valid = await crypto.subtle.verify(
      'HMAC',
      await getHmacKey(secret),
      base64UrlDecode(signatureB64),
      encoder.encode(`${headerB64}.${payloadB64}`)
    );
    if (!valid) return null;

    const payload = JSON.parse(new TextDecoder().decode(base64UrlDecode(payloadB64)));
    if (!payload || typeof payload !== 'object') return null;
    if (payload.typ !== typ) return null;
    if (typeof payload.exp !== 'number' || payload.exp < nowSeconds()) return null;
    for (const claim of required) {
      if (typeof payload[claim] !== 'string' || !payload[claim]) return null;
    }
    return payload as T;
  } catch {
    return null;
  }
}

export async function createJWT(
  payload: Omit<JWTPayload, 'iat' | 'exp' | 'iss' | 'premium' | 'email_verified' | 'amr' | 'typ'>,
  secret: string,
  expiresIn: number = LIMITS.auth.accessTokenTtlSeconds
): Promise<string> {
  const now = nowSeconds();
  const fullPayload: JWTPayload = {
    ...payload,
    email_verified: true, // required by mobile client
    amr: ['Application'], // authentication methods reference - required by mobile client
    iat: now,
    exp: now + expiresIn,
    iss: BRAND.slug,
    premium: true,
    typ: 'access',
  };
  return signToken(fullPayload, secret);
}

export function verifyJWT(token: string, secret: string): Promise<JWTPayload | null> {
  return verifyToken<JWTPayload>(token, secret, 'access', ['sub', 'sstamp']);
}

// Create refresh token (simple random string)
export function createRefreshToken(): string {
  const bytes = new Uint8Array(LIMITS.auth.refreshTokenRandomBytes);
  crypto.getRandomValues(bytes);
  return base64UrlEncode(bytes);
}

export interface FileDownloadClaims {
  cipherId: string;
  attachmentId: string;
  jti: string;
  exp: number;
}

export interface AttachmentUploadClaims {
  userId: string;
  cipherId: string;
  attachmentId: string;
  exp: number;
}

export interface SendFileDownloadClaims {
  sendId: string;
  fileId: string;
  jti: string;
  exp: number;
}

export interface SendFileUploadClaims {
  userId: string;
  sendId: string;
  fileId: string;
  exp: number;
}

export interface SendAccessTokenClaims {
  sub: string; // send id
  typ: 'send_access';
  iat: number;
  exp: number;
}

const fileTokenExp = () => nowSeconds() + LIMITS.auth.fileDownloadTokenTtlSeconds;

export function createFileDownloadToken(cipherId: string, attachmentId: string, secret: string): Promise<string> {
  return signToken({ typ: 'file_download', cipherId, attachmentId, jti: createRefreshToken(), exp: fileTokenExp() }, secret);
}

export function verifyFileDownloadToken(token: string, secret: string): Promise<FileDownloadClaims | null> {
  return verifyToken(token, secret, 'file_download', ['cipherId', 'attachmentId', 'jti']);
}

export function createAttachmentUploadToken(userId: string, cipherId: string, attachmentId: string, secret: string): Promise<string> {
  return signToken({ typ: 'attachment_upload', userId, cipherId, attachmentId, exp: fileTokenExp() }, secret);
}

export function verifyAttachmentUploadToken(token: string, secret: string): Promise<AttachmentUploadClaims | null> {
  return verifyToken(token, secret, 'attachment_upload', ['userId', 'cipherId', 'attachmentId']);
}

export function createSendFileDownloadToken(sendId: string, fileId: string, secret: string): Promise<string> {
  return signToken({ typ: 'send_file_download', sendId, fileId, jti: createRefreshToken(), exp: fileTokenExp() }, secret);
}

export function verifySendFileDownloadToken(token: string, secret: string): Promise<SendFileDownloadClaims | null> {
  return verifyToken(token, secret, 'send_file_download', ['sendId', 'fileId', 'jti']);
}

export function createSendFileUploadToken(userId: string, sendId: string, fileId: string, secret: string): Promise<string> {
  return signToken({ typ: 'send_file_upload', userId, sendId, fileId, exp: fileTokenExp() }, secret);
}

export function verifySendFileUploadToken(token: string, secret: string): Promise<SendFileUploadClaims | null> {
  return verifyToken(token, secret, 'send_file_upload', ['userId', 'sendId', 'fileId']);
}

export function createSendAccessToken(sendId: string, secret: string): Promise<string> {
  const now = nowSeconds();
  const payload: SendAccessTokenClaims = { sub: sendId, typ: 'send_access', iat: now, exp: now + LIMITS.auth.sendAccessTokenTtlSeconds };
  return signToken(payload, secret);
}

export function verifySendAccessToken(token: string, secret: string): Promise<SendAccessTokenClaims | null> {
  return verifyToken(token, secret, 'send_access', ['sub']);
}
