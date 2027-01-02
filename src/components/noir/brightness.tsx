import { Lightbulb } from 'lucide-react';
import { BRIGHTNESS } from '@/lib/daily-client';
import { cn } from '@/lib/utils';

interface BrightnessProps {
  /** How bright this answer is, 1 to 4, on the same scale as the big bulb. */
  level: number;
  /** How bright the big bulb is. It never dims, so it can be ahead of this answer. */
  bulb: number;
}

/** How close an answer was, as a row of bulbs and a word instead of a score. */
export function Brightness({ level, bulb }: BrightnessProps) {
  return (
    <div className="space-y-1 pt-1">
      <p className="flex items-center gap-2 text-sm">
        <span className="flex gap-0.5" aria-hidden="true">
          {[1, 2, 3, 4].map(n => (
            <Lightbulb
              key={n}
              className={cn('size-5', n <= level ? 'fill-primary text-primary' : 'text-muted-foreground/50')}
            />
          ))}
        </span>
        <span>Brightness: <strong>{BRIGHTNESS[level]}</strong></span>
      </p>
      {bulb > level && (
        <p className="text-xs text-muted-foreground">
          Your bulb stays at {BRIGHTNESS[bulb]} from your best answer.
        </p>
      )}
    </div>
  );
}
