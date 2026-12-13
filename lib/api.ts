'use client';

import type { Api, Result } from '@/shared/contracts';
import { demoApi } from './demo';

export class ApiError extends Error {
  code: string;
  constructor(message: string, code = 'DB_ERROR') {
    super(message);
    this.name = 'ApiError';
    this.code = code;
  }
}

export const isPreview = typeof window !== 'undefined' && !window.api;
export const api: Api = (typeof window !== 'undefined' && window.api ? window.api : demoApi) as Api;

export async function call<T>(promise: Promise<Result<T>>): Promise<T> {
  const result = await promise;
  if (!result.ok) throw new ApiError(result.error.message, result.error.code);
  return result.data;
}

export function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error || 'Something went wrong.');
}
