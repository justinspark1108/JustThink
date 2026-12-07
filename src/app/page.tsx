'use client';

import { useState, useEffect, useCallback } from 'react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { ThemeToggle } from '@/components/theme-toggle';
import { PuzzleGame, type GamePuzzle, type GameFinish } from '@/components/game/puzzle-game';
import { ShareCard } from '@/components/game/share-card';
import { Brain, Sparkles, Loader2, AlertTriangle, Lightbulb, CalendarDays, Flame, CheckCircle2, Flag, PlayCircle } from 'lucide-react';
import { cn } from '@/lib/utils';
import {
  currentStreak,
  loadGame,
  loadResults,
  saveResult,
  type DailyResult,
  type GameMode,
} from '@/lib/daily-client';

type Theme = 'crime' | 'dark horror' | 'logic';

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
  const [gameMode, setGameMode] = useState<GameMode>('hard');
  const [theme, setTheme] = useState<Theme>('crime');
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

  const generateFreePlay = async () => {
    setError(null);
    setLoadingLabel('Generating your puzzle...');
    try {
      const response = await fetch('/api/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ theme }),
      });
      const data = await response.json();
      if (data.success) {
        setActive({ kind: 'free', puzzle: data.puzzle });
      } else {
        setError(data.error || 'Failed to generate puzzle. Please try again.');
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
  const pastDays = archive.filter(a => a.date !== daily?.date);

  return (
    <div className="min-h-screen bg-background flex flex-col">
      {/* Header */}
      <header className="border-b border-border/40 backdrop-blur-sm bg-background/80 sticky top-0 z-50">
        <div className="max-w-4xl mx-auto px-4 py-4 flex items-center justify-between">
          <button type="button" className="flex items-center gap-2" onClick={exitToHome}>
            <Brain className="h-7 w-7 text-primary" />
            <h1 className="text-xl font-bold tracking-tight">just think</h1>
          </button>
          <div className="flex items-center gap-3">
            {streak > 0 && (
              <Badge variant="secondary" className="gap-1" title="Daily streak">
                <Flame className="h-3.5 w-3.5 text-orange-500" />
                {streak}
              </Badge>
            )}
            <ThemeToggle />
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
          <div className="flex flex-col items-center space-y-8">
            <div className="text-center space-y-3 pt-4">
              <div className="flex justify-center mb-2">
                <div className="p-4 rounded-full bg-primary/10">
                  <Brain className="h-14 w-14 text-primary" />
                </div>
              </div>
              <h2 className="text-3xl font-bold">One mystery a day</h2>
              <p className="text-muted-foreground max-w-md">
                Everyone gets the same puzzle. Ask yes/no questions until you crack it, then compare notes.
              </p>
            </div>

            {/* Game mode */}
            <div className="w-full max-w-md space-y-2">
              <Label>Game Mode</Label>
              <div className="grid grid-cols-2 gap-3">
                {(['easy', 'hard'] as const).map(m => (
                  <Button
                    key={m}
                    type="button"
                    variant={gameMode === m ? 'default' : 'outline'}
                    className={cn('w-full justify-center gap-2 h-auto py-3', gameMode === m && 'border-2 border-primary')}
                    onClick={() => setGameMode(m)}
                  >
                    {m === 'easy' ? <Lightbulb className="h-4 w-4" /> : <Brain className="h-4 w-4" />}
                    <div className="text-left">
                      <div className="font-semibold text-sm">{m === 'easy' ? 'Easy' : 'Hard'}</div>
                      <div className="text-xs opacity-70">{m === 'easy' ? 'Hints included' : 'Pure yes/no'}</div>
                    </div>
                  </Button>
                ))}
              </div>
            </div>

            {/* Today's puzzle */}
            <Card className="w-full max-w-md border-2 border-primary/30">
              <CardHeader className="pb-2">
                <CardTitle className="flex items-center justify-between text-lg">
                  <span className="flex items-center gap-2">
                    <CalendarDays className="h-5 w-5 text-primary" />
                    Today&apos;s puzzle {daily && <span className="text-muted-foreground font-normal">#{daily.number}</span>}
                  </span>
                  {daily && (
                    <span className="flex items-center gap-1.5">
                      {daily.difficulty && <Badge variant="secondary" className="capitalize">{daily.difficulty}</Badge>}
                      <Badge variant="outline" className="capitalize">{daily.theme}</Badge>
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
                    <Button className="w-full" size="lg" onClick={() => openDaily()}>
                      {dailyStatus === 'new' && <><PlayCircle className="mr-2 h-4 w-4" />Play</>}
                      {dailyStatus === 'in-progress' && <><PlayCircle className="mr-2 h-4 w-4" />Continue</>}
                      {(dailyStatus === 'solved' || dailyStatus === 'gave-up') && <><CheckCircle2 className="mr-2 h-4 w-4" />See results</>}
                    </Button>
                  </>
                ) : dailyError ? (
                  <div className="space-y-3">
                    <p className="text-sm text-muted-foreground">{dailyError}</p>
                    <Button variant="outline" className="w-full" onClick={() => openDaily()}>Try again</Button>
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
                  <CardTitle className="text-sm font-medium text-muted-foreground">Previous days</CardTitle>
                </CardHeader>
                <CardContent className="space-y-1 max-h-72 overflow-y-auto">
                  {pastDays.map(entry => {
                    const status = statusFor(entry.date, `daily-${entry.date}`);
                    return (
                      <button
                        key={entry.date}
                        type="button"
                        onClick={() => openDaily(entry.date)}
                        className="w-full flex items-center justify-between rounded-md px-3 py-2 text-sm hover:bg-muted transition-colors"
                      >
                        <span className="flex items-center gap-2">
                          <span className="font-medium">#{entry.number}</span>
                          <span className="text-muted-foreground">{formatDate(entry.date)}</span>
                          <span className="text-xs capitalize text-muted-foreground">· {entry.theme}</span>
                        </span>
                        {status === 'solved' && <CheckCircle2 className="h-4 w-4 text-green-500" />}
                        {status === 'gave-up' && <Flag className="h-4 w-4 text-muted-foreground" />}
                        {status === 'in-progress' && <span className="text-xs text-muted-foreground">In progress</span>}
                      </button>
                    );
                  })}
                </CardContent>
              </Card>
            )}

            {/* Free play */}
            <Card className="w-full max-w-md">
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-medium text-muted-foreground">Free play</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <p className="text-sm text-muted-foreground">Want more? Generate a fresh puzzle any time.</p>
                <div className="flex gap-2">
                  <Select value={theme} onValueChange={(v) => setTheme(v as Theme)}>
                    <SelectTrigger id="theme" className="flex-1" aria-label="Theme">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="crime">Crime</SelectItem>
                      <SelectItem value="dark horror">Dark Horror</SelectItem>
                      <SelectItem value="logic">Logic</SelectItem>
                    </SelectContent>
                  </Select>
                  <Button onClick={generateFreePlay} variant="outline">
                    <Sparkles className="mr-2 h-4 w-4" />
                    Generate
                  </Button>
                </div>
              </CardContent>
            </Card>
          </div>
        )}
      </main>

      {/* Footer */}
      <footer className="border-t border-border/40 mt-auto">
        <div className="max-w-4xl mx-auto px-4 py-6 text-center text-sm text-muted-foreground">
          A new lateral thinking puzzle every day. Ask yes/no questions to solve the mystery.
        </div>
      </footer>
    </div>
  );
}
