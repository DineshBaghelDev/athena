import { z } from 'zod';

export const docId = z.string().regex(/^[a-z0-9][a-z0-9-]{0,79}$/);
export const elementId = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/);
export const hashValue = z.string().regex(/^sha256:[a-f0-9]{64}$/);
