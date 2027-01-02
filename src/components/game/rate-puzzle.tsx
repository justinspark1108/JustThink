'use client';

import { useState } from 'react';
import { CheckCircle2, Loader2, Star } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { getPlayerId, type SavedRating } from '@/lib/daily-client';
import { cn } from '@/lib/utils';

interface RatePuzzleProps {
  puzzleId: string;
  playId: string;
  /** What the player already sent for this puzzle, if anything. */
  saved: SavedRating | null;
  onSaved: (rating: SavedRating) => void;
  /** One slim row for the bar at the bottom of a phone. */
  compact?: boolean;
}

/** Stars that save as soon as they're tapped, then an optional comment. */
export function RatePuzzle({ puzzleId, playId, saved, onSaved, compact = false }: RatePuzzleProps) {
  // The star being saved, shown filled right away.
  const [pending, setPending] = useState(0);
  const [hovered, setHovered] = useState(0);
  const [comment, setComment] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const shown = hovered || pending || saved?.stars || 0;

  // `feedback` is left out when only the stars change, so the server keeps an earlier comment.
  const send = async (stars: number, feedback?: string): Promise<boolean> => {
    const post = () => fetch('/api/rate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ puzzleId, playId, playerId: getPlayerId(), rating: stars, ...(feedback ? { feedback } : {}) }),
    });
    setIsSending(true);
    setError(null);
    try {
      let response = await post();
      if (response.status === 409) {
        // The end of the game is saved in the background and may still be on its way.
        await new Promise(resolve => setTimeout(resolve, 1500));
        response = await post();
      }
      const data = await response.json();
      if (data.success) return true;
      setError(data.error || 'That didn’t save. Please try again.');
    } catch {
      setError('That didn’t save. Please try again.');
    } finally {
      setIsSending(false);
    }
    return false;
  };

  const rate = async (stars: number) => {
    if (isSending) return;
    setPending(stars);
    if (await send(stars)) onSaved({ stars, commented: saved?.commented ?? false });
    setPending(0);
  };

  const sendComment = async () => {
    const text = comment.trim();
    if (!text || isSending || !saved) return;
    if (await send(saved.stars, text)) onSaved({ ...saved, commented: true });
  };

  const title = !saved ? (compact ? 'Rate this puzzle' : 'How was this puzzle?')
    : saved.commented ? (compact ? 'Thanks!' : 'Thanks for the feedback!') : 'Rating saved!';

  return (
    <div className={compact ? 'space-y-2' : 'space-y-3'}>
      <div className="flex items-center justify-between gap-2">
        <div>
          <p role="status" className={cn('flex items-center gap-1.5 font-bold', compact ? 'text-sm' : 'text-lg')}>
            {saved && <CheckCircle2 className="size-4 shrink-0 text-primary" />}
            {title}
          </p>
          {!saved && !compact && (
            <p className="text-sm text-muted-foreground">Tap a star to rate it. Ratings help make the next puzzles better.</p>
          )}
        </div>
        <div role="group" aria-label="Rate this puzzle from 1 to 5 stars" className="flex shrink-0">
          {[1, 2, 3, 4, 5].map(star => (
            <button
              key={star}
              type="button"
              className={cn('flex items-center justify-center rounded-md', compact ? 'h-11 w-10' : 'size-12')}
              // Touch screens keep a "hover" after a tap, which would hide the saved rating.
              onPointerEnter={(e) => { if (e.pointerType === 'mouse') setHovered(star); }}
              onPointerLeave={() => setHovered(0)}
              onClick={() => void rate(star)}
              aria-disabled={isSending}
              aria-pressed={(pending || saved?.stars) === star}
              aria-label={`${star} star${star === 1 ? '' : 's'}`}
            >
              <Star className={cn('text-primary transition-colors', compact ? 'size-7' : 'size-8', shown >= star && 'fill-primary')} />
            </button>
          ))}
        </div>
      </div>

      {saved && !saved.commented && (
        <div className="flex items-end gap-2">
          <Textarea
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            placeholder="Any thoughts on the puzzle or the game? (optional)"
            aria-label="Your comment on the puzzle or the game (optional)"
            maxLength={1000}
            readOnly={isSending}
            rows={compact ? 1 : 2}
            className={cn('flex-1 resize-none', compact && 'max-h-[7.5rem] min-h-[4.25rem]')}
          />
          <Button className="h-12" onClick={() => void sendComment()} disabled={!comment.trim() || isSending}>
            {isSending && !pending && <Loader2 className="h-4 w-4 animate-spin" />}
            Send
          </Button>
        </div>
      )}

      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    </div>
  );
}
