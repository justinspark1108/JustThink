'use server';

import { cookies } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { db } from '@/lib/db';
import { ADMIN_COOKIE, checkPassword, isAdmin, sessionCookieValue } from '@/lib/admin-auth';

// Slow down password guessing a little.
const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

export async function login(formData: FormData) {
  const attempt = String(formData.get('password') ?? '');
  if (!checkPassword(attempt)) {
    await pause(1000);
    redirect('/admin?signin&error=1');
  }
  (await cookies()).set(ADMIN_COOKIE, sessionCookieValue(), {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: 60 * 60 * 24 * 30,
  });
  redirect('/admin');
}

export async function logout() {
  (await cookies()).delete(ADMIN_COOKIE);
  redirect('/');
}

async function requireAdmin() {
  if (!(await isAdmin())) notFound();
}

const VERDICTS = ['great', 'ok', 'bad', ''];

/** Your own call on a daily puzzle. It outweighs player stats in the learning loop. */
export async function setVerdict(formData: FormData) {
  await requireAdmin();
  const date = String(formData.get('date') ?? '');
  const verdict = String(formData.get('verdict') ?? '');
  const note = String(formData.get('note') ?? '').trim().slice(0, 1000);
  if (!VERDICTS.includes(verdict)) return;
  await db.dailyPuzzle.update({
    where: { date },
    data: { ownerVerdict: verdict || null, ownerNote: note || null },
  });
  revalidatePath('/admin');
  revalidatePath(`/admin/puzzle/${date}`);
}

/** Confirm or dismiss a player's "that answer was wrong" report. */
export async function reviewFlag(formData: FormData) {
  await requireAdmin();
  const id = String(formData.get('id') ?? '');
  const status = String(formData.get('status') ?? '');
  if (!['confirmed', 'dismissed', 'open'].includes(status)) return;
  await db.gameEvent.updateMany({ where: { id, flagStatus: { not: null } }, data: { flagStatus: status } });
  revalidatePath('/admin');
}

/** Approve or hide a player's written comment. Only approved comments reach the puzzle writer. */
export async function reviewComment(formData: FormData) {
  await requireAdmin();
  const id = String(formData.get('id') ?? '');
  const status = String(formData.get('status') ?? '');
  if (!['approved', 'hidden'].includes(status)) return;
  await db.puzzleRating.update({ where: { id }, data: { commentStatus: status } });
  revalidatePath('/admin');
}

/** Approve or reject a lesson drafted from player results (owner review). */
export async function reviewLesson(formData: FormData) {
  await requireAdmin();
  const date = String(formData.get('date') ?? '');
  const status = String(formData.get('status') ?? '');
  if (!['approved', 'rejected', ''].includes(status)) return;
  await db.dailyPuzzle.update({ where: { date }, data: { lessonApproval: status || null } });
  revalidatePath('/admin');
  revalidatePath(`/admin/puzzle/${date}`);
}
