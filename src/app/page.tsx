'use client';

import { useState, useEffect, useCallback } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { PuzzleGame, type GamePuzzle, type GameFinish } from '@/components/game/puzzle-game';
import { ShareCard } from '@/components/game/share-card';
import { Loader2, AlertTriangle, CalendarDays, Flame, CheckCircle2, Flag, PlayCircle } from 'lucide-react';
import { LogoMark } from '@/components/logo-mark';
import { NoirBulb } from '@/components/noir/noir-bulb';
import {
  bulbLevel,
  currentStreak,
  loadGame,
  loadResults,
  saveResult,
  type DailyResult,
  type GameMode,
} from '@/lib/daily-client';
import { useIsMobile } from '@/hooks/use-mobile';
import { recordVisit } from '@/lib/visit-client';

interface DailyPuzzle extends GamePuzzle {
  date: string;
  number: number;
  difficulty?: 'easy' | 'medium' | 'hard' | null;
}

interface ArchiveEntry {
  date: string;
  number: number;
  theme: string;
}

type Active =
  | { kind: 'daily'; puzzle: DailyPuzzle }
  | { kind: 'free'; puzzle: GamePuzzle };

function formatDate(key: string) {
  return new Date(`${key}T12:00:00Z`).toLocaleDateString(undefined, {
    weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC',
  });
}

export default function Home() {
  // One puzzle, one way to play: pure yes/no, like everyone else today.
  const gameMode: GameMode = 'hard';
  const isMobile = useIsMobile();
  const [active, setActive] = useState<Active | null>(null);
  const [loadingLabel, setLoadingLabel] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Daily puzzle state
  const [today, setToday] = useState<string | null>(null);
  const [daily, setDaily] = useState<DailyPuzzle | null>(null);
  const [dailyError, setDailyError] = useState<string | null>(null);
  const [archive, setArchive] = useState<ArchiveEntry[]>([]);
  // Read from localStorage after mount to avoid hydration mismatches.
  const [results, setResults] = useState<Record<string, DailyResult>>({});

  const loadDaily = useCallback(async () => {
    setDailyError(null);
    try {
      const response = await fetch('/api/daily');
      const data = await response.json();
      if (data.success) {
        setDaily(data.puzzle);
        setToday(data.today);
      } else {
        setDailyError(data.error || "Couldn't load today's puzzle.");
      }
    } catch {
      setDailyError('Connection error. Please try again.');
    }
  }, []);

  const loadArchive = useCallback(async () => {
    try {
      const response = await fetch('/api/daily/archive');
      const data = await response.json();
      if (data.success) {
        setArchive(data.puzzles);
        setToday(prev => prev ?? data.today);
      }
    } catch {
      // The archive is optional; ignore failures.
    }
  }, []);

  useEffect(() => {
    void recordVisit();
    setResults(loadResults());
    loadDaily();
    loadArchive();
  }, [loadDaily, loadArchive]);

  const streak = today ? currentStreak(today, results) : 0;

  const statusFor = (date: string, id: string) => {
    const r = results[date];
    if (r) return r.outcome === 'solved' ? 'solved' : 'gave-up';
    const saved = typeof window !== 'undefined' ? loadGame(id) : null;
    return saved && saved.questionCount > 0 ? 'in-progress' : 'new';
  };

  const openDaily = async (date?: string) => {
    setError(null);
    if (!date || date === daily?.date) {
      if (daily) {
        setActive({ kind: 'daily', puzzle: daily });
        return;
      }
      setLoadingLabel("Preparing today's puzzle...");
      await loadDaily();
      setLoadingLabel(null);
      return;
    }

    setLoadingLabel('Loading puzzle...');
    try {
      const response = await fetch(`/api/daily?date=${encodeURIComponent(date)}`);
      const data = await response.json();
      if (data.success) {
        setActive({ kind: 'daily', puzzle: data.puzzle });
      } else {
        setError(data.error || "Couldn't load that puzzle.");
      }
    } catch {
      setError('Connection error. Please try again.');
    } finally {
      setLoadingLabel(null);
    }
  };

  const handleDailyFinish = useCallback((date: string, result: GameFinish) => {
    saveResult(date, { ...result, onDay: date === today });
    setResults(loadResults());
  }, [today]);

  const exitToHome = () => {
    setActive(null);
    setResults(loadResults());
  };

  const dailyStatus = daily ? statusFor(daily.date, daily.id) : 'new';
  const todayResult = daily ? results[daily.date] : undefined;
  // Before the first answer the filament just glimmers, so the page isn't dark.
  const homeLevel = todayResult?.outcome === 'solved' ? 4 : Math.max(1, daily && !active ? bulbLevel(loadGame(daily.id)) : 1);
  // On a phone the game takes the whole screen and has its own Back button.
  const fullScreenGame = isMobile && active !== null && !loadingLabel;
  const pastDays = archive.filter(a => a.date !== daily?.date);

  return (
    <div className="reading min-h-screen bg-background flex flex-col">
      {/* Header */}
      <header hidden={fullScreenGame} className="border-b border-border/60 bg-background sticky top-0 z-50">
        <div className="max-w-4xl mx-auto px-4 py-2.5 flex items-center justify-between">
          <button type="button" className="flex items-center gap-2" onClick={exitToHome}>
            <LogoMark className="h-10 w-10" />
            <h1 className="font-logo text-[1.625rem] leading-none text-[var(--bone)]">Just Think</h1>
          </button>
          <div className="flex items-center gap-3">
            {streak > 0 && (
              <Badge variant="secondary" className="gap-1" title="Daily streak">
                <Flame className="h-3.5 w-3.5 text-primary" />
                {streak}
              </Badge>
            )}
          </div>
        </div>
      </header>

      <main className="max-w-4xl mx-auto px-4 py-8 flex-1 w-full">
        {/* Loading */}
        {loadingLabel && (
          <div className="flex flex-col items-center justify-center min-h-[60vh] space-y-4">
            <Loader2 className="h-12 w-12 animate-spin text-primary" />
            <p className="text-muted-foreground">{loadingLabel}</p>
          </div>
        )}

        {/* Error */}
        {error && !loadingLabel && !active && (
          <div className="flex justify-center mb-4">
            <Card className="border-destructive/50 bg-destructive/5 max-w-md">
              <CardContent className="pt-4 flex items-center gap-3">
                <AlertTriangle className="h-5 w-5 text-destructive" />
                <p className="text-sm text-destructive">{error}</p>
              </CardContent>
            </Card>
          </div>
        )}

        {/* Game */}
        {active && !loadingLabel && (
          <PuzzleGame
            key={active.puzzle.id}
            puzzle={active.puzzle}
            mode={gameMode}
            persist={active.kind === 'daily'}
            exitLabel={active.kind === 'daily' ? 'Back to today' : 'Back to home'}
            onExit={exitToHome}
            onFinish={active.kind === 'daily'
              ? (r) => handleDailyFinish(active.puzzle.date, r)
              : undefined}
            renderFinished={active.kind === 'daily'
              ? (r) => (
                <ShareCard
                  number={active.puzzle.number}
                  theme={active.puzzle.theme}
                  result={results[active.puzzle.date] ?? { ...r, onDay: active.puzzle.date === today }}
                  streak={streak}
                />
              )
              : undefined}
          />
        )}

        {/* Home */}
        {!active && !loadingLabel && (
          <div className="room flex flex-col items-center space-y-8" data-level={homeLevel}>
            <div className="relative -mt-8 pt-[242px] text-center space-y-3">
              {/* Today's bulb: as bright as your best answer so far. */}
              <NoirBulb level={homeLevel} className="absolute top-0 left-1/2 -translate-x-1/2" />
              <h2 className="relative text-3xl font-bold">One mystery a day</h2>
              <p className="relative text-muted-foreground max-w-md">
                Everyone gets the same puzzle. Ask yes/no questions until you crack it, then compare notes.
              </p>
            </div>

            {/* Today's puzzle */}
            <Card className="w-full max-w-md ">
              <CardHeader className="pb-2">
                <CardTitle className="flex items-center justify-between text-lg">
                  <span className="flex items-center gap-2">
                    <CalendarDays className="h-5 w-5 text-primary" />
                    Today&apos;s puzzle {daily && <span className="text-muted-foreground font-normal">#{daily.number}</span>}
                  </span>
                  {daily && (
                    <span className="flex items-center gap-1.5">
                      <Badge variant="outline" className="capitalize" title="Today's genre">{daily.theme}</Badge>
                    </span>
                  )}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                {daily ? (
                  <>
                    <p className="text-sm text-muted-foreground">
                      {daily.date && formatDate(daily.date)}
                      {dailyStatus === 'solved' && todayResult && ` · Solved in ${todayResult.questions} question${todayResult.questions === 1 ? '' : 's'}`}
                      {dailyStatus === 'gave-up' && ' · You gave up on this one'}
                      {dailyStatus === 'in-progress' && ' · In progress'}
                    </p>
                    <Button className="h-12 w-full text-base" onClick={() => openDaily()}>
                      {dailyStatus === 'new' && <><PlayCircle className="mr-2 h-4 w-4" />Play</>}
                      {dailyStatus === 'in-progress' && <><PlayCircle className="mr-2 h-4 w-4" />Continue</>}
                      {(dailyStatus === 'solved' || dailyStatus === 'gave-up') && <><CheckCircle2 className="mr-2 h-4 w-4" />See results</>}
                    </Button>
                  </>
                ) : dailyError ? (
                  <div className="space-y-3">
                    <p className="text-sm text-muted-foreground">{dailyError}</p>
                    <Button variant="outline" className="h-12 w-full" onClick={() => openDaily()}>Try again</Button>
                  </div>
                ) : (
                  <div className="flex items-center gap-2 text-sm text-muted-foreground">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Loading today&apos;s puzzle...
                  </div>
                )}
              </CardContent>
            </Card>

            {/* Archive */}
            {pastDays.length > 0 && (
              <Card className="w-full max-w-md">
                <CardHeader className="pb-2">
                  <CardTitle className="text-lg">Previous days</CardTitle>
                </CardHeader>
                <CardContent className="space-y-1 max-h-96 overflow-y-auto px-3">
                  {pastDays.map(entry => {
                    const status = statusFor(entry.date, `daily-${entry.date}`);
                    return (
                      <button
                        key={entry.date}
                        type="button"
                        onClick={() => openDaily(entry.date)}
                        className="w-full flex items-center justify-between gap-3 rounded-md px-3 py-3 text-left text-sm hover:bg-muted transition-colors"
                      >
                        <span className="flex flex-wrap items-center gap-x-2">
                          <span className="font-semibold">#{entry.number}</span>
                          <span className="text-muted-foreground">{formatDate(entry.date)}</span>
                          <span className="text-xs capitalize text-muted-foreground">{entry.theme}</span>
                        </span>
                        {status === 'solved' && <span className="flex shrink-0 items-center gap-1 text-xs text-primary"><LogoMark className="h-7 w-7" />Solved</span>}
                        {status === 'gave-up' && <span className="flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground"><Flag className="h-4 w-4" />Gave up</span>}
                        {status === 'in-progress' && <span className="shrink-0 text-xs text-muted-foreground">In progress</span>}
                      </button>
                    );
                  })}
                </CardContent>
              </Card>
            )}

          </div>
        )}
      </main>

      {/* Footer */}
      <footer hidden={fullScreenGame} className="border-t border-border/40 mt-auto">
        <div className="max-w-4xl mx-auto px-4 py-6 text-center text-sm text-muted-foreground">
          A new lateral thinking puzzle every day. Ask yes/no questions to solve the mystery.
        </div>
      </footer>
    </div>
  );
}
