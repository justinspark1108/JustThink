// Password protection for /admin. Set ADMIN_PASSWORD in the hosting settings;
// without it the admin pages stay locked. The cookie holds an HMAC of the
// password, so changing the password signs everyone out.

import { createHmac, timingSafeEqual } from 'crypto';
import { cookies } from 'next/headers';

export const ADMIN_COOKIE = 'justthink_admin';

export function adminConfigured(): boolean {
  return Boolean(process.env.ADMIN_PASSWORD);
}

function sessionValue(password: string): string {
  return createHmac('sha256', password).update('justthink-admin-session-v1').digest('hex');
}

function same(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export function checkPassword(attempt: string): boolean {
  const password = process.env.ADMIN_PASSWORD;
  return Boolean(password) && same(sessionValue(attempt), sessionValue(password!));
}

export function sessionCookieValue(): string {
  return sessionValue(process.env.ADMIN_PASSWORD!);
}

export async function isAdmin(): Promise<boolean> {
  const password = process.env.ADMIN_PASSWORD;
  if (!password) return false;
  const value = (await cookies()).get(ADMIN_COOKIE)?.value;
  return Boolean(value) && same(value!, sessionValue(password));
}
