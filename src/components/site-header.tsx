import { Flame } from 'lucide-react';
import { LogoMark } from '@/components/logo-mark';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';

interface SiteHeaderProps {
  streak: number;
  onHome: () => void;
  /** A slimmer version for when the phone keyboard is open, with this text instead of the streak. */
  slim?: string;
  className?: string;
}

/** The logo and name, the same on every screen. */
export function SiteHeader({ streak, onHome, slim, className }: SiteHeaderProps) {
  const isSlim = slim !== undefined;
  return (
    <header className={cn('border-b border-border/60 bg-background', className)}>
      <div className={cn('max-w-4xl mx-auto px-4 flex items-center justify-between', isSlim ? 'h-8' : 'py-2.5')}>
        <button type="button" className={cn('flex items-center', isSlim ? 'gap-1.5' : 'gap-2')} onClick={onHome}>
          <LogoMark className={isSlim ? 'h-6 w-6' : 'h-10 w-10'} />
          <h1 className={cn('font-logo leading-none text-[var(--bone)]', isSlim ? 'text-lg' : 'text-[1.625rem]')}>Just Think</h1>
        </button>
        {isSlim ? (
          <span className="text-xs text-muted-foreground">{slim}</span>
        ) : (
          <div className="flex items-center gap-3">
            {streak > 0 && (
              <Badge variant="secondary" className="gap-1" title="Daily streak">
                <Flame className="h-3.5 w-3.5 text-primary" />
                {streak}
              </Badge>
            )}
          </div>
        )}
      </div>
    </header>
  );
}
