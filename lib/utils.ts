import { type ClassValue, clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';
import { ChatSDKError, type ErrorCode } from './errors';
import { HttpResponseError } from './http-response-error';
import type { ChatMessage } from './types';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

type ErrorResponseBody = { code?: unknown; cause?: string; message?: string };

/**
 * Turns a non-ok response into an error: a JSON body with a `code` becomes a
 * `ChatSDKError`; anything else (HTML or text from the platform, JSON without
 * a code) becomes an `HttpResponseError` that carries the status.
 */
async function toResponseError(response: Response): Promise<Error> {
  let body: ErrorResponseBody | null = null;
  try {
    body = (await response.json()) as ErrorResponseBody | null;
  } catch {
    body = null;
  }

  if (body && typeof body.code === 'string' && body.code.includes(':')) {
    return new ChatSDKError(body.code as ErrorCode, body.cause, body.message);
  }

  return new HttpResponseError(response.status);
}

export const fetcher = async (url: string) => {
  const response = await fetch(url);

  if (!response.ok) {
    throw await toResponseError(response);
  }

  return response.json();
};

export async function fetchWithErrorHandlers(
  input: RequestInfo | URL,
  init?: RequestInit,
) {
  try {
    const response = await fetch(input, init);

    if (!response.ok) {
      throw await toResponseError(response);
    }

    return response;
  } catch (error: unknown) {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      throw new ChatSDKError('offline:chat');
    }

    throw error;
  }
}

export function generateUUID(): string {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isValidUUID(value: string): boolean {
  return UUID_REGEX.test(value);
}

export function sanitizeText(text: string) {
  return text.replace('<has_function_call>', '');
}

export function getTextFromMessage(message: ChatMessage): string {
  return message.parts
    .filter((part) => part.type === 'text')
    .map((part) => part.text)
    .join('');
}
