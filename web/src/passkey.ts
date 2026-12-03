// Passkeys (spec 3.1, 3.2, 7, 8): sign-in from the login popup and registration on 내 정보,
// through the framework's WebAuthn addresses (spec 8: "the ones the framework provides are used").
// The options come as JSON with base64url fields, and the browser's answer goes back the same way.

import { ApiError, sendJson } from './api';
import { hasCode } from './errorMessages';

/** The framework's addresses (Spring Security WebAuthn). */
export const PASSKEY_PATHS = {
  authenticateOptions: '/webauthn/authenticate/options',
  login: '/login/webauthn',
  registerOptions: '/webauthn/register/options',
  register: '/webauthn/register',
} as const;

export function toBase64Url(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function fromBase64Url(text: string): ArrayBuffer {
  const base64 = text.replace(/-/g, '+').replace(/_/g, '/');
  const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let at = 0; at < binary.length; at++) bytes[at] = binary.charCodeAt(at);
  return bytes.buffer;
}

type JsonDescriptor = { id: string; type: string; transports?: string[] };

/** Whether this browser can use a passkey at all. */
export function passkeysSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.PublicKeyCredential === 'function' &&
    typeof navigator.credentials?.get === 'function'
  );
}

function descriptors(list: unknown): PublicKeyCredentialDescriptor[] | undefined {
  if (!Array.isArray(list)) return undefined;
  return (list as JsonDescriptor[]).map((each) => ({
    ...each,
    id: fromBase64Url(each.id),
    type: 'public-key',
    transports: each.transports as AuthenticatorTransport[] | undefined,
  }));
}

/** The server's request options, with the binary fields as bytes. */
export function requestOptions(json: Record<string, unknown>): PublicKeyCredentialRequestOptions {
  return {
    ...(json as object),
    challenge: fromBase64Url(String(json.challenge)),
    allowCredentials: descriptors(json.allowCredentials),
  } as PublicKeyCredentialRequestOptions;
}

/** The server's creation options, with the binary fields as bytes. */
export function creationOptions(json: Record<string, unknown>): PublicKeyCredentialCreationOptions {
  const user = json.user as Record<string, unknown>;
  return {
    ...(json as object),
    challenge: fromBase64Url(String(json.challenge)),
    user: { ...user, id: fromBase64Url(String(user.id)) },
    excludeCredentials: descriptors(json.excludeCredentials),
  } as PublicKeyCredentialCreationOptions;
}

/** The sign-in answer as the framework reads it (its own script sends this shape). */
export function assertionBody(credential: PublicKeyCredential) {
  const response = credential.response as AuthenticatorAssertionResponse;
  return {
    id: credential.id,
    rawId: toBase64Url(credential.rawId),
    type: credential.type,
    response: {
      authenticatorData: toBase64Url(response.authenticatorData),
      clientDataJSON: toBase64Url(response.clientDataJSON),
      signature: toBase64Url(response.signature),
      userHandle: response.userHandle ? toBase64Url(response.userHandle) : null,
    },
    clientExtensionResults: credential.getClientExtensionResults(),
    authenticatorAttachment: credential.authenticatorAttachment,
  };
}

/** The registration answer, with the label the member sees in the list. */
export function registrationBody(credential: PublicKeyCredential, label: string) {
  const response = credential.response as AuthenticatorAttestationResponse;
  return {
    publicKey: {
      credential: {
        id: credential.id,
        rawId: toBase64Url(credential.rawId),
        response: {
          attestationObject: toBase64Url(response.attestationObject),
          clientDataJSON: toBase64Url(response.clientDataJSON),
          transports: response.getTransports?.() ?? [],
        },
        type: credential.type,
        clientExtensionResults: credential.getClientExtensionResults(),
        authenticatorAttachment: credential.authenticatorAttachment,
      },
      label,
    },
  };
}

/** How a passkey try ended, for the screen's line. */
export type PasskeyOutcome =
  /** Signed in or registered. */
  | { kind: 'done' }
  /** A member on older terms: the popup's re-consent step comes next (GET /signup has it). */
  | { kind: 'consent' }
  /** The server did not take the passkey: unknown, deleted, or its signature failed. */
  | { kind: 'refused' }
  /** The browser gave no passkey: none registered, or cancelled; the site cannot tell (spec 14). */
  | { kind: 'none' }
  /** Registration only: this authenticator already holds one of the member's passkeys. */
  | { kind: 'exists' }
  /** The browser cannot use passkeys. */
  | { kind: 'unsupported' }
  | { kind: 'failed'; error: unknown };

function isNotAllowed(error: unknown): boolean {
  return (
    error instanceof DOMException &&
    (error.name === 'NotAllowedError' || error.name === 'AbortError')
  );
}

/**
 * Signs in with a passkey: the options, the browser's choice, then the framework's login. On
 * `done` the session is the member's; the caller loads the page again for its cookies.
 */
export async function signInWithPasskey(): Promise<PasskeyOutcome> {
  if (!passkeysSupported()) return { kind: 'unsupported' };
  try {
    const options = await sendJson<Record<string, unknown>>(
      'POST',
      PASSKEY_PATHS.authenticateOptions,
    );
    let credential: Credential | null;
    try {
      credential = await navigator.credentials.get({ publicKey: requestOptions(options) });
    } catch (error: unknown) {
      if (isNotAllowed(error)) return { kind: 'none' };
      throw error;
    }
    if (!(credential instanceof PublicKeyCredential)) return { kind: 'none' };
    const answer = await sendJson<LoginAnswer>(
      'POST',
      PASSKEY_PATHS.login,
      assertionBody(credential),
    );
    if (answer?.authenticated === true) return { kind: 'done' };
    if (answer?.step === 'consent') return { kind: 'consent' };
    return { kind: 'failed', error: new Error('unexpected passkey login answer') };
  } catch (error: unknown) {
    if (hasCode(error, 'passkeyNotAccepted')) return { kind: 'refused' };
    return { kind: 'failed', error };
  }
}

/** The framework login's answer: signed in, or the member must agree to new terms first. */
type LoginAnswer = { authenticated?: boolean; step?: string } | null | undefined;

/** Registers a passkey for the signed-in member, under [label]. */
export async function registerPasskey(label: string): Promise<PasskeyOutcome> {
  if (!passkeysSupported() || typeof navigator.credentials.create !== 'function') {
    return { kind: 'unsupported' };
  }
  try {
    const options = await sendJson<Record<string, unknown>>('POST', PASSKEY_PATHS.registerOptions);
    let credential: Credential | null;
    try {
      credential = await navigator.credentials.create({ publicKey: creationOptions(options) });
    } catch (error: unknown) {
      if (isNotAllowed(error)) return { kind: 'none' };
      // The options list the member's passkeys (excludeCredentials), and the authenticator holds
      // one of them: WebAuthn's InvalidStateError.
      if (error instanceof DOMException && error.name === 'InvalidStateError') {
        return { kind: 'exists' };
      }
      throw error;
    }
    if (!(credential instanceof PublicKeyCredential)) return { kind: 'none' };
    await sendJson('POST', PASSKEY_PATHS.register, registrationBody(credential, label));
    return { kind: 'done' };
  } catch (error: unknown) {
    return { kind: 'failed', error };
  }
}

/** Whether a failed passkey try is the server's "not signed in" (the session ended meanwhile). */
export function isUnauthenticated(error: unknown): boolean {
  return error instanceof ApiError && error.status === 401;
}
