'use client';

import { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Separator } from '@/components/ui/separator';
import { Textarea } from '@/components/ui/textarea';
import { Brain, Send, HelpCircle, CheckCircle2, AlertCircle, XCircle, Loader2, Mic, MicOff, AlertTriangle, ArrowLeft, Star, Flag } from 'lucide-react';
import { cn } from '@/lib/utils';
import {
  loadGame,
  saveGame,
  type ChatMessage as Message,
  type GameMode,
  type SolutionResult,
  type SavedGame,
} from '@/lib/daily-client';

export interface GamePuzzle {
  id: string;
  scenario: string;
  theme: string;
  /** Opaque, server-sealed token. The solution is never sent to the browser. */
  token: string;
  /** Set for daily puzzles. */
  date?: string;
  number?: number;
}

export interface GameFinish {
  outcome: 'solved' | 'gave-up';
  questions: number;
  guesses: number;
  mode: GameMode;
}

interface PuzzleGameProps {
  puzzle: GamePuzzle;
  /** Mode for a new game. A resumed game keeps the mode it was started in. */
  mode: GameMode;
  onExit: () => void;
  exitLabel: string;
  /** Save progress in localStorage so the player can come back later. */
  persist?: boolean;
  /** Called once when the player solves or gives up. */
  onFinish?: (result: GameFinish) => void;
  /** Optional block shown after the game ends (e.g. share card for the daily). */
  renderFinished?: (result: GameFinish) => React.ReactNode;
}

function newPlayId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  // Fallback for old browsers: a random version-4 UUID.
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}

export function PuzzleGame({ puzzle, mode, onExit, exitLabel, persist = false, onFinish, renderFinished }: PuzzleGameProps) {
  // Restore saved progress once, on first render.
  const [saved] = useState<SavedGame | null>(() => (persist ? loadGame(puzzle.id) : null));

  const [gameMode] = useState<GameMode>(saved?.mode ?? mode);
  // Identifies this game in the server's game log (see /admin).
  const [playId] = useState<string>(() => saved?.playId ?? newPlayId());
  // The answer whose "that's wrong" picker is open.
  const [flagOpen, setFlagOpen] = useState<string | null>(null);
  const [question, setQuestion] = useState('');
  const [messages, setMessages] = useState<Message[]>(saved?.messages ?? []);
  // Successful question/answer pairs only, sent to the AI as context.
  // Kept separate from `messages` so errors and hints can't misalign it.
  const [history, setHistory] = useState<{ question: string; answer: string }[]>(saved?.history ?? []);
  const [questionCount, setQuestionCount] = useState(saved?.questionCount ?? 0);
  const [guesses, setGuesses] = useState(saved?.guesses ?? 0);
  const [solutionText, setSolutionText] = useState('');
  const [solutionResult, setSolutionResult] = useState<SolutionResult | null>(saved?.solutionResult ?? null);
  const [showSolution, setShowSolution] = useState(saved?.showSolution ?? false);
  const [revealedSolution, setRevealedSolution] = useState<string | null>(saved?.revealedSolution ?? null);
  const [gaveUp, setGaveUp] = useState(saved?.gaveUp ?? false);
  const [isRevealing, setIsRevealing] = useState(false);
  const [isAsking, setIsAsking] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Rating state
  const [userRating, setUserRating] = useState(0);
  const [hoveredStar, setHoveredStar] = useState(0);
  const [ratingFeedback, setRatingFeedback] = useState('');
  const [ratingSubmitted, setRatingSubmitted] = useState(saved?.ratingSubmitted ?? false);
  const [isSubmittingRating, setIsSubmittingRating] = useState(false);

  // Voice input state
  const [isListening, setIsListening] = useState(false);
  const [speechSupported, setSpeechSupported] = useState(false);
  const recognitionRef = useRef<SpeechRecognition | null>(null);
  const lastMessageRef = useRef<HTMLDivElement>(null);
  // Bumped on unmount, so responses that arrive after the player leaves are ignored.
  const gameRef = useRef(0);
  useEffect(() => {
    const ref = gameRef;
    return () => { ref.current++; };
  }, []);

  const isSolved = solutionResult?.status === 'correct';
  // Giving up ends the game too: no more questions or guesses.
  const isFinished = isSolved || gaveUp;
  const finish = useMemo<GameFinish | null>(() => (isFinished
    ? { outcome: isSolved ? 'solved' : 'gave-up', questions: questionCount, guesses, mode: gameMode }
    : null), [isFinished, isSolved, questionCount, guesses, gameMode]);

  // Persist progress after every change.
  useEffect(() => {
    if (!persist) return;
    saveGame(puzzle.id, {
      playId, mode: gameMode, messages, history, questionCount, guesses, solutionResult,
      revealedSolution, showSolution, gaveUp, ratingSubmitted,
    });
  }, [persist, puzzle.id, playId, gameMode, messages, history, questionCount, guesses, solutionResult, revealedSolution, showSolution, gaveUp, ratingSubmitted]);

  // Report the finish once (the parent records results / streaks).
  const reportedRef = useRef(false);
  useEffect(() => {
    if (finish && !reportedRef.current) {
      reportedRef.current = true;
      onFinish?.(finish);
    }
  }, [finish, onFinish]);

  // Scroll to bottom when new message is added
  useEffect(() => {
    if (messages.length > 0 && lastMessageRef.current) {
      lastMessageRef.current.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [messages.length]);

  // Initialize speech recognition
  useEffect(() => {
    if (typeof window !== 'undefined') {
      const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
      if (SpeechRecognition) {
        setSpeechSupported(true);
        const recognition = new SpeechRecognition();
        recognition.continuous = false;
        recognition.interimResults = false;
        recognition.lang = 'en-US';

        recognition.onresult = (event) => {
          const transcript = event.results[0][0].transcript;
          setQuestion(transcript);
          setIsListening(false);
        };

        recognition.onerror = () => {
          setIsListening(false);
        };

        recognition.onend = () => {
          setIsListening(false);
        };

        recognitionRef.current = recognition;

        return () => {
          recognition.abort();
          recognitionRef.current = null;
        };
      }
    }
  }, []);

  const stopListening = useCallback(() => {
    recognitionRef.current?.abort();
    setIsListening(false);
  }, []);

  const toggleListening = useCallback(() => {
    if (!recognitionRef.current) return;

    if (isListening) {
      recognitionRef.current.stop();
      setIsListening(false);
    } else {
      try {
        recognitionRef.current.start();
        setIsListening(true);
      } catch {
        // start() throws if recognition is already running; reset it.
        recognitionRef.current.abort();
        setIsListening(false);
      }
    }
  }, [isListening]);

  const askQuestion = async () => {
    if (!question.trim() || isAsking || isFinished) return;

    const userQuestion = question.trim();
    const gameId = gameRef.current;
    setQuestion('');
    setError(null);

    const questionId = Date.now().toString();
    setMessages(prev => [...prev, { id: questionId, type: 'question', content: userQuestion }]);
    setIsAsking(true);

    try {
      const response = await fetch('/api/question', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          question: userQuestion,
          puzzleToken: puzzle.token,
          conversationHistory: history,
          mode: gameMode,
          playId,
        }),
      });

      const data = await response.json();
      if (gameId !== gameRef.current) return;

      if (data.success) {
        setHistory(prev => [...prev, { question: userQuestion, answer: data.answer }]);
        setMessages(prev => [...prev, {
          id: `${questionId}-answer`,
          type: 'answer',
          content: data.answer,
          ...(typeof data.eventId === 'string' ? { eventId: data.eventId } : {}),
        }]);
        setQuestionCount(prev => prev + 1);

        // In easy mode, show hint as a separate message if present
        if (data.hint) {
          setMessages(prev => [...prev, { id: `${questionId}-hint`, type: 'hint', content: data.hint }]);
        }
      } else {
        setMessages(prev => [...prev, { id: `${questionId}-error`, type: 'error', content: data.error || 'Failed to get answer.' }]);
      }
    } catch {
      if (gameId !== gameRef.current) return;
      setMessages(prev => [...prev, { id: `${questionId}-error`, type: 'error', content: 'Connection error. Please try again.' }]);
    } finally {
      if (gameId === gameRef.current) setIsAsking(false);
    }
  };

  const submitSolution = async () => {
    if (!solutionText.trim() || isSubmitting || isFinished) return;

    const gameId = gameRef.current;
    setIsSubmitting(true);
    setError(null);

    try {
      const response = await fetch('/api/solution', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userSolution: solutionText.trim(),
          puzzleToken: puzzle.token,
          playId,
          mode: gameMode,
        }),
      });

      const data = await response.json();
      if (gameId !== gameRef.current) return;

      if (data.success) {
        setGuesses(prev => prev + 1);
        setSolutionResult(data.evaluation);
        if (data.solution) {
          setRevealedSolution(data.solution);
        }
      } else {
        setError(data.error || 'Failed to evaluate solution.');
      }
    } catch {
      if (gameId === gameRef.current) setError('Connection error. Please try again.');
    } finally {
      if (gameId === gameRef.current) setIsSubmitting(false);
    }
  };

  const revealSolution = async () => {
    if (isRevealing) return;

    if (revealedSolution) {
      setShowSolution(true);
      return;
    }

    const gameId = gameRef.current;
    setIsRevealing(true);

    try {
      const response = await fetch('/api/reveal', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ puzzleToken: puzzle.token, playId, mode: gameMode }),
      });

      const data = await response.json();
      if (gameId !== gameRef.current) return;

      if (data.success) {
        setRevealedSolution(data.solution);
        setShowSolution(true);
        if (!isSolved) setGaveUp(true);
      } else {
        setError(data.error || 'Failed to reveal solution.');
      }
    } catch {
      if (gameId === gameRef.current) setError('Connection error. Please try again.');
    } finally {
      if (gameId === gameRef.current) setIsRevealing(false);
    }
  };

  const submitRating = async () => {
    if (userRating === 0 || isSubmittingRating) return;

    setIsSubmittingRating(true);

    try {
      const response = await fetch('/api/rate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          puzzleId: puzzle.id,
          scenario: puzzle.scenario,
          theme: puzzle.theme,
          rating: userRating,
          feedback: ratingFeedback.trim() || null,
          playId,
        }),
      });

      const data = await response.json();

      if (data.success) {
        setRatingSubmitted(true);
      }
    } catch {
      // Silent fail for ratings
    } finally {
      setIsSubmittingRating(false);
    }
  };

  // Report that the host's answer was wrong, and what it should have been.
  const flagAnswer = async (messageId: string, eventId: string, shouldBe: string) => {
    setFlagOpen(null);
    const mark = (flagged: string | undefined) =>
      setMessages(prev => prev.map(m => (m.id === messageId ? { ...m, flagged } : m)));
    mark(shouldBe);
    try {
      const response = await fetch('/api/flag', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ playId, eventId, shouldBe }),
      });
      const data = await response.json();
      if (!data.success) {
        mark(undefined);
        setError(data.error || 'Could not report that answer.');
      }
    } catch {
      mark(undefined);
      setError('Connection error. Please try again.');
    }
  };

  const handleKeyPress = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      askQuestion();
    }
  };

  const getAnswerColor = (answer: string) => {
    switch (answer) {
      case 'YES': return 'bg-green-500/10 text-green-600 dark:text-green-400 border-green-500/20';
      case 'NO': return 'bg-red-500/10 text-red-600 dark:text-red-400 border-red-500/20';
      case 'NOT RELEVANT': return 'bg-gray-500/10 text-gray-600 dark:text-gray-400 border-gray-500/20';
      default: return '';
    }
  };

  const getResultIcon = (status: string) => {
    switch (status) {
      case 'correct': return <CheckCircle2 className="h-8 w-8 text-green-500" />;
      case 'partial': return <AlertCircle className="h-8 w-8 text-yellow-500" />;
      case 'incorrect': return <XCircle className="h-8 w-8 text-red-500" />;
      default: return null;
    }
  };

  const getResultTitle = (status: string) => {
    switch (status) {
      case 'correct': return 'Correct!';
      case 'partial': return 'Almost there!';
      case 'incorrect': return 'Not quite...';
      default: return '';
    }
  };

  const showRating = isFinished || showSolution;

  return (
      <div className="space-y-6">
        {/* Puzzle Header */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Badge variant="outline" className={cn(
              'capitalize',
              gameMode === 'easy'
                ? 'bg-green-500/10 text-green-600 dark:text-green-400 border-green-500/20'
                : 'bg-red-500/10 text-red-600 dark:text-red-400 border-red-500/20'
            )}>
              {gameMode === 'easy' ? '🟢 Easy' : '🔴 Hard'}
            </Badge>
            {puzzle.number !== undefined && (
              <Badge variant="outline">#{puzzle.number}</Badge>
            )}
            <Badge variant="outline" className="capitalize">
              {puzzle.theme}
            </Badge>
          </div>
          <div className="flex items-center gap-2">
            <Badge variant="secondary" className="flex items-center gap-1">
              <HelpCircle className="h-3 w-3" />
              {questionCount} question{questionCount === 1 ? '' : 's'}
            </Badge>
            <Button variant="ghost" size="sm" onClick={onExit}>
              <ArrowLeft className="h-4 w-4 mr-1" />
              Back
            </Button>
          </div>
        </div>

        {error && (
          <Card className="border-destructive/50 bg-destructive/5">
            <CardContent className="pt-4 flex items-center gap-3">
              <AlertTriangle className="h-5 w-5 text-destructive" />
              <p className="text-sm text-destructive">{error}</p>
            </CardContent>
          </Card>
        )}

        {/* Two Column Layout for larger screens */}
        <div className="grid lg:grid-cols-2 gap-6">
          {/* Left: Scenario Card */}
          <Card className="border-2 lg:sticky lg:top-24 lg:self-start">
            <CardHeader className="pb-3">
              <CardTitle className="text-lg font-semibold flex items-center gap-2">
                <div className="p-1 rounded bg-primary/10">
                  <Brain className="h-4 w-4 text-primary" />
                </div>
                The Puzzle
              </CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-base leading-relaxed font-medium">{puzzle.scenario}</p>
            </CardContent>
          </Card>

          {/* Right: Chat Interface */}
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-sm font-medium text-muted-foreground">
                Ask Yes/No Questions
                {gameMode === 'easy' && (
                  <span className="ml-2 text-xs text-green-600 dark:text-green-400">💡 Hints on</span>
                )}
                {speechSupported && <span className="text-xs ml-2">(voice enabled)</span>}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              {/* Messages */}
              <div className="space-y-3 max-h-80 overflow-y-auto pr-2">
                {messages.length === 0 && !isAsking && (
                  <p className="text-sm text-muted-foreground text-center py-8">
                    Ask a question to start investigating...
                  </p>
                )}
                {messages.map((msg, index) => (
                  <div
                    key={msg.id}
                    ref={index === messages.length - 1 ? lastMessageRef : undefined}
                    className={cn(
                      'flex gap-2',
                      msg.type === 'question' ? 'justify-end' : 'justify-start',
                      msg.type === 'hint' && 'justify-center'
                    )}
                  >
                    {msg.type === 'answer' && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge
                          variant="outline"
                          className={cn('px-3 py-1.5 text-sm font-medium', getAnswerColor(msg.content))}
                        >
                          {msg.content}
                        </Badge>
                        {msg.flagged ? (
                          <span className="text-xs text-muted-foreground">
                            Reported: should be {msg.flagged}. Thanks!
                          </span>
                        ) : msg.eventId && flagOpen === msg.id ? (
                          <span className="flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
                            Should be:
                            {(['YES', 'NO', 'NOT RELEVANT'] as const)
                              .filter(a => a !== msg.content)
                              .map(a => (
                                <Button
                                  key={a}
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  className="h-6 px-2 text-xs"
                                  onClick={() => flagAnswer(msg.id, msg.eventId!, a)}
                                >
                                  {a}
                                </Button>
                              ))}
                            <Button type="button" variant="ghost" size="sm" className="h-6 px-2 text-xs" onClick={() => setFlagOpen(null)}>
                              Cancel
                            </Button>
                          </span>
                        ) : msg.eventId ? (
                          <button
                            type="button"
                            className="p-1 text-muted-foreground/50 hover:text-muted-foreground"
                            onClick={() => setFlagOpen(msg.id)}
                            title="Report a wrong answer"
                            aria-label="Report a wrong answer"
                          >
                            <Flag className="h-3 w-3" />
                          </button>
                        ) : null}
                      </div>
                    )}
                    {msg.type === 'hint' && (
                      <div className="bg-amber-500/10 border border-amber-500/20 text-amber-700 dark:text-amber-400 px-3 py-1.5 rounded-lg text-sm max-w-[85%] text-center italic">
                        💡 {msg.content}
                      </div>
                    )}
                    {msg.type === 'error' && (
                      <Badge
                        variant="outline"
                        className="px-3 py-1.5 text-sm font-medium bg-orange-500/10 text-orange-600 dark:text-orange-400 border-orange-500/20"
                      >
                        <AlertTriangle className="h-3 w-3 mr-1" />
                        {msg.content}
                      </Badge>
                    )}
                    {msg.type === 'question' && (
                      <div className="bg-primary/10 px-3 py-1.5 rounded-lg text-sm max-w-[80%]">
                        {msg.content}
                      </div>
                    )}
                  </div>
                ))}
                {isAsking && (
                  <div className="flex justify-start">
                    <div className="flex items-center gap-2 text-muted-foreground">
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span className="text-sm">Thinking...</span>
                    </div>
                  </div>
                )}
              </div>

              {/* Question Input with Voice */}
              <div className="flex gap-2">
                <Input
                  value={question}
                  onChange={(e) => setQuestion(e.target.value)}
                  onKeyDown={handleKeyPress}
                  placeholder="Is there anyone else involved?"
                  maxLength={300}
                  disabled={isAsking || isFinished}
                  className="flex-1"
                />
                {speechSupported && (
                  <Button
                    type="button"
                    variant={isListening ? 'destructive' : 'outline'}
                    size="icon"
                    onClick={toggleListening}
                    disabled={isAsking || isFinished}
                    className={cn(isListening && 'animate-pulse')}
                    title={isListening ? 'Stop listening' : 'Start voice input'}
                  >
                    {isListening ? (
                      <MicOff className="h-4 w-4" />
                    ) : (
                      <Mic className="h-4 w-4" />
                    )}
                  </Button>
                )}
                <Button
                  onClick={askQuestion}
                  disabled={!question.trim() || isAsking || isFinished}
                  size="icon"
                >
                  <Send className="h-4 w-4" />
                </Button>
              </div>

              {isListening && (
                <p className="text-xs text-muted-foreground animate-pulse">
                  Listening... speak your question
                </p>
              )}
            </CardContent>
          </Card>
        </div>

        {/* Solution Section */}
        <Separator />

        <Card className={cn(
          solutionResult?.status === 'correct' && 'border-green-500/50',
          solutionResult?.status === 'partial' && 'border-yellow-500/50',
          solutionResult?.status === 'incorrect' && 'border-red-500/50'
        )}>
          <CardHeader className="pb-3">
            <CardTitle className="text-sm font-medium text-muted-foreground">
              Think you know the answer?
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {/* Solution Result */}
            {solutionResult && (
              <div className="flex items-start gap-3 p-4 rounded-lg bg-muted/50">
                {getResultIcon(solutionResult.status)}
                <div className="space-y-1">
                  <p className="font-semibold">{getResultTitle(solutionResult.status)}</p>
                  <p className="text-sm text-muted-foreground">{solutionResult.feedback}</p>
                  {solutionResult.accuracy < 100 && solutionResult.accuracy >= 50 && (
                    <p className="text-xs text-muted-foreground">
                      Accuracy: {solutionResult.accuracy}%
                    </p>
                  )}
                </div>
              </div>
            )}

            {/* Solution Input — available until solved */}
            {!isFinished ? (
              <>
                <Textarea
                  value={solutionText}
                  onChange={(e) => setSolutionText(e.target.value)}
                  placeholder="Describe what you think happened..."
                  maxLength={2000}
                  disabled={isSubmitting}
                  rows={3}
                  className="resize-none"
                />
                <div className="flex gap-2">
                  <Button
                    onClick={submitSolution}
                    disabled={!solutionText.trim() || isSubmitting}
                    className="flex-1"
                  >
                    {isSubmitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                    Submit Answer
                  </Button>
                  {!showSolution && (
                    <Button
                      variant="outline"
                      onClick={revealSolution}
                      disabled={isRevealing}
                    >
                      {isRevealing && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                      {solutionResult ? 'Reveal Solution' : 'Give Up'}
                    </Button>
                  )}
                </div>
                {solutionResult && (
                  <p className="text-xs text-muted-foreground text-center">
                    Keep asking questions above to gather more clues, then try again!
                  </p>
                )}
              </>
            ) : (
              <Button
                variant="outline"
                onClick={revealSolution}
                disabled={isRevealing}
                className="w-full"
              >
                {isRevealing && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                See Full Solution
              </Button>
            )}

            {/* Full Solution Reveal */}
            {showSolution && revealedSolution && (
              <div className="p-4 rounded-lg bg-muted/50 border border-border/50">
                <h4 className="font-semibold mb-2">The Solution:</h4>
                <p className="text-sm text-muted-foreground leading-relaxed">
                  {revealedSolution}
                </p>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Finished extras (e.g. share card) */}
        {finish && renderFinished?.(finish)}

        {/* Rating Section */}
        {showRating && (
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-sm font-medium text-muted-foreground">
                How was this puzzle?
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              {ratingSubmitted ? (
                <div className="flex items-center gap-2 text-green-600 dark:text-green-400">
                  <CheckCircle2 className="h-4 w-4" />
                  <span className="text-sm">Thanks for your feedback!</span>
                </div>
              ) : (
                <>
                  {/* Star rating */}
                  <div className="flex items-center gap-1">
                    {[1, 2, 3, 4, 5].map((star) => (
                      <button
                        key={star}
                        type="button"
                        className="p-1 hover:scale-110 transition-transform"
                        onMouseEnter={() => setHoveredStar(star)}
                        onMouseLeave={() => setHoveredStar(0)}
                        onClick={() => setUserRating(star)}
                        disabled={isSubmittingRating}
                      >
                        <Star
                          className={cn(
                            'h-6 w-6 transition-colors',
                            (hoveredStar || userRating) >= star
                              ? 'fill-yellow-400 text-yellow-400'
                              : 'text-muted-foreground/30'
                          )}
                        />
                      </button>
                    ))}
                    {userRating > 0 && (
                      <span className="ml-2 text-sm text-muted-foreground">
                        {userRating}/5
                      </span>
                    )}
                  </div>

                  {/* Optional feedback */}
                  <Textarea
                    value={ratingFeedback}
                    onChange={(e) => setRatingFeedback(e.target.value)}
                    placeholder="Any thoughts? (optional — e.g., 'Great logic!', 'Felt unfair', 'Had a flaw')"
                    disabled={isSubmittingRating}
                    rows={2}
                    className="resize-none text-sm"
                  />

                  <Button
                    onClick={submitRating}
                    disabled={userRating === 0 || isSubmittingRating}
                    variant="outline"
                    size="sm"
                    className="w-full sm:w-auto"
                  >
                    {isSubmittingRating && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                    Submit Rating
                  </Button>
                </>
              )}
            </CardContent>
          </Card>
        )}

        {/* Exit */}
        <div className="flex justify-center pt-4">
          <Button
            variant="outline"
            onClick={onExit}
            className="gap-2"
          >
            {exitLabel}
          </Button>
        </div>
      </div>
  );
}
