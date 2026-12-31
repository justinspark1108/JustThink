import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import type { Lesson } from '@/lib/learning';

export function Section({ title, description, children }: { title: string; description?: string; children: React.ReactNode }) {
  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-base">{title}</CardTitle>
        {description && <p className="text-sm text-muted-foreground">{description}</p>}
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}

export function Stat({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="rounded-lg border p-3">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="text-xl font-semibold">{value}</div>
    </div>
  );
}

export function AnswerBadge({ answer }: { answer: string | null }) {
  const color = answer === 'YES' || answer === 'correct'
    ? 'bg-green-500/10 text-green-700 dark:text-green-400 border-green-500/20'
    : answer === 'NO' || answer === 'incorrect'
      ? 'bg-red-500/10 text-red-700 dark:text-red-400 border-red-500/20'
      : answer === 'partial'
        ? 'bg-yellow-500/10 text-yellow-700 dark:text-yellow-400 border-yellow-500/20'
        : 'bg-gray-500/10 text-gray-600 dark:text-gray-400 border-gray-500/20';
  return <Badge variant="outline" className={cn('font-medium', color)}>{answer ?? '?'}</Badge>;
}

export function LessonBadge({ lesson, byOwner, pending }: { lesson: Lesson; byOwner: boolean; pending?: boolean }) {
  if (pending && lesson) {
    return <Badge variant="outline" className="border-amber-500/50 text-amber-600 dark:text-amber-400">{lesson === 'liked' ? 'More like this' : 'Avoid'}? Needs you</Badge>;
  }
  if (lesson === 'liked') return <Badge className="bg-green-600 hover:bg-green-600">More like this{byOwner ? ' (you)' : ''}</Badge>;
  if (lesson === 'disliked') return <Badge variant="destructive">Avoid{byOwner ? ' (you)' : ''}</Badge>;
  return <Badge variant="outline" className="text-muted-foreground">Not used</Badge>;
}

export function OutcomeBadge({ outcome }: { outcome: string }) {
  if (outcome === 'solved') return <Badge className="bg-green-600 hover:bg-green-600">Solved</Badge>;
  if (outcome === 'gave_up') return <Badge variant="destructive">Gave up</Badge>;
  return <Badge variant="outline">In progress</Badge>;
}

export const pct = (n: number | null) => (n === null ? '–' : `${Math.round(n * 100)}%`);

export function when(date: Date) {
  return date.toLocaleString('en-US', {
    timeZone: process.env.DAILY_TIMEZONE || 'America/New_York',
    month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
  });
}

export function Pre({ children }: { children: React.ReactNode }) {
  return <pre className="whitespace-pre-wrap rounded-md bg-muted p-3 text-xs leading-relaxed">{children}</pre>;
}
