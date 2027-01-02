'use client';

import { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Textarea } from '@/components/ui/textarea';
import { Send, CheckCircle2, AlertCircle, XCircle, Loader2, Mic, MicOff, AlertTriangle, ArrowLeft, Star, Flag } from 'lucide-react';
import { PhoneGame } from '@/components/game/phone-game';
import { useIsMobile } from '@/hooks/use-mobile';
import { Brightness } from '@/components/noir/brightness';
import { NoirBulb } from '@/components/noir/noir-bulb';
import { cn } from '@/lib/utils';
import {
  bulbLevel,
  getPlayerId,
  loadGame,
  randomId,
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
  /** Shown in the header, which the phone layout draws itself. */
  streak: number;
  /** Save progress in localStorage so the player can come back later. */
  persist?: boolean;
  /** Called once when the player solves or gives up. */
  onFinish?: (result: GameFinish) => void;
  /** Optional block shown after the game ends (e.g. share card for the daily). */
  renderFinished?: (result: GameFinish) => React.ReactNode;
}

export function PuzzleGame({ puzzle, mode, onExit, exitLabel, streak, persist = false, onFinish, renderFinished }: PuzzleGameProps) {
  // Restore saved progress once, on first render.
  const [saved] = useState<SavedGame | null>(() => (persist ? loadGame(puzzle.id) : null));

  const [gameMode] = useState<GameMode>(saved?.mode ?? mode);
  // Identifies this game in the server's game log (see /admin).
  const [playId] = useState<string>(() => saved?.playId ?? randomId());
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
  const [bestAccuracy, setBestAccuracy] = useState(saved?.bestAccuracy ?? saved?.solutionResult?.accuracy ?? 0);
  // Answers judged since this page opened: each one swings and flickers the bulb.
  const [beat, setBeat] = useState(0);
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
  const bulbRef = useRef<HTMLDivElement>(null);
  const answerRef = useRef<HTMLDivElement>(null);
  // Cancels the trip back down from the bulb.
  const cancelReturnRef = useRef<(() => void) | null>(null);
  useEffect(() => () => cancelReturnRef.current?.(), []);
  // Bumped on unmount, so responses that arrive after the player leaves are ignored.
  const gameRef = useRef(0);
  useEffect(() => {
    const ref = gameRef;
    return () => { ref.current++; };
  }, []);

  const isMobile = useIsMobile();
  const isSolved = solutionResult?.status === 'correct';
  const level = bulbLevel({ solutionResult, bestAccuracy });
  // Giving up ends the game too: no more questions or guesses.
  const isFinished = isSolved || gaveUp;
  const finish = useMemo<GameFinish | null>(() => (isFinished
    ? { outcome: isSolved ? 'solved' : 'gave-up', questions: questionCount, guesses, mode: gameMode }
    : null), [isFinished, isSolved, questionCount, guesses, gameMode]);

  // Persist progress after every change.
  useEffect(() => {
    if (!persist) return;
    saveGame(puzzle.id, {
      playId, mode: gameMode, messages, history, questionCount, guesses, solutionResult, bestAccuracy,
      revealedSolution, showSolution, gaveUp, ratingSubmitted,
    });
  }, [persist, puzzle.id, playId, gameMode, messages, history, questionCount, guesses, solutionResult, bestAccuracy, revealedSolution, showSolution, gaveUp, ratingSubmitted]);

  // Report the finish once (the parent records results / streaks).
  const reportedRef = useRef(false);
  useEffect(() => {
    if (finish && !reportedRef.current) {
      reportedRef.current = true;
      onFinish?.(finish);
    }
  }, [finish, onFinish]);

  // The computer layout shows the latest answer in its own card, not in the chat.
  const chat = useMemo(() => messages.filter(m => m.type !== 'guess'), [messages]);

  // Scroll to bottom when new message is added
  useEffect(() => {
    if (chat.length > 0 && lastMessageRef.current) {
      lastMessageRef.current.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [chat.length]);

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

  const askQuestion = () => {
    if (!question.trim() || isAsking || isFinished) return;
    setQuestion('');
    void sendQuestion(question.trim());
  };

  const sendQuestion = async (userQuestion: string) => {
    if (!userQuestion || isAsking || isFinished) return;

    const gameId = gameRef.current;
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
          playerId: getPlayerId(),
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

  // On small screens the bulb is out of sight while you type an answer. Go up to
  // it while the answer is judged, and return a function that brings you back to
  // the result. Does nothing if the bulb is already visible, if the player prefers
  // less motion, or once the player scrolls or presses a key.
  const visitBulb = () => {
    const stay = (_delay: number) => {};
    const top = bulbRef.current?.getBoundingClientRect().top ?? 0;
    if (top >= 0 || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return stay;

    cancelReturnRef.current?.();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const events = ['wheel', 'touchstart', 'keydown', 'pointerdown'] as const;
    let active = true;
    const cancel = () => {
      active = false;
      clearTimeout(timer);
      events.forEach(e => window.removeEventListener(e, cancel));
    };
    events.forEach(e => window.addEventListener(e, cancel, { passive: true }));
    cancelReturnRef.current = cancel;
    window.scrollTo({ top: 0, behavior: 'smooth' });

    return (delay: number) => {
      if (!active) return;
      timer = setTimeout(() => {
        cancel();
        answerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, delay);
    };
  };

  /** Resolves to true once the answer has been judged. */
  const submitSolution = async (): Promise<boolean> => {
    if (!solutionText.trim() || isSubmitting || isFinished) return false;

    const gameId = gameRef.current;
    setIsSubmitting(true);
    setError(null);
    const returnToAnswer = visitBulb();

    try {
      const response = await fetch('/api/solution', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userSolution: solutionText.trim(),
          puzzleToken: puzzle.token,
          playId,
          playerId: getPlayerId(),
          mode: gameMode,
        }),
      });

      const data = await response.json();
      if (gameId !== gameRef.current) return false;

      if (data.success) {
        setGuesses(prev => prev + 1);
        setMessages(prev => [...prev, {
          id: `${Date.now()}-guess`, type: 'guess', content: solutionText.trim(), result: data.evaluation,
        }]);
        setSolutionResult(data.evaluation);
        setBestAccuracy(prev => Math.max(prev, data.evaluation.accuracy));
        setBeat(prev => prev + 1);
        returnToAnswer(data.evaluation.status === 'correct' ? 3600 : 2600);
        if (data.solution) {
          setRevealedSolution(data.solution);
        }
        return true;
      } else {
        // The message shows at the top, next to the bulb, so stay there.
        setError(data.error || 'Failed to evaluate solution.');
        cancelReturnRef.current?.();
      }
    } catch {
      if (gameId === gameRef.current) {
        setError('Connection error. Please try again.');
        cancelReturnRef.current?.();
      }
    } finally {
      if (gameId === gameRef.current) setIsSubmitting(false);
    }
    return false;
  };

  const revealSolution = async () => {
    if (isRevealing) return;

    if (revealedSolution) {
      setShowSolution(true);
      return;
    }

    const gameId = gameRef.current;
    setIsRevealing(true);
    setError(null);

    try {
      const response = await fetch('/api/reveal', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ puzzleToken: puzzle.token, playId, playerId: getPlayerId(), mode: gameMode }),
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
          playerId: getPlayerId(),
        }),
      });

      const data = await response.json();

      if (data.success) {
        setRatingSubmitted(true);
      } else if (data.error) {
        setError(data.error);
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
      case 'YES': return 'bg-primary text-primary-foreground border-primary';
      case 'NO': return 'bg-[var(--bone)] text-primary-foreground border-[var(--bone)]';
      case 'NOT RELEVANT': return 'bg-transparent text-foreground border-dashed border-muted-foreground';
      default: return '';
    }
  };

  const getResultIcon = (status: string) => {
    switch (status) {
      case 'correct': return <CheckCircle2 className="h-8 w-8 text-[var(--yellow-glow)]" />;
      case 'partial': return <AlertCircle className="h-8 w-8 text-primary" />;
      case 'incorrect': return <XCircle className="h-8 w-8 text-muted-foreground" />;
      default: return null;
    }
  };

  const getResultTitle = (status: string) => {
    switch (status) {
      case 'correct': return 'Correct!';
      case 'partial': return 'Partly right';
      case 'incorrect': return 'Not quite...';
      default: return '';
    }
  };

  const showRating = isFinished || showSolution;

  /** `bulb` is the level the big bulb was at after this answer, set by the closest answer up to then. */
  const renderResult = (result: SolutionResult, bulb: number) => (
    <div className="flex items-start gap-3 p-4 rounded-lg bg-muted/50">
      {getResultIcon(result.status)}
      <div className="space-y-1">
        <p className="text-lg font-semibold">{getResultTitle(result.status)}</p>
        <p className="text-sm">{result.feedback}</p>
        <Brightness level={bulbLevel({ solutionResult: result })} bulb={bulb} />
      </div>
    </div>
  );

  const levelAfter = (msg: Message) => messages
    .slice(0, messages.findIndex(m => m.id === msg.id) + 1)
    .reduce((best, m) => (m.result ? Math.max(best, bulbLevel({ solutionResult: m.result })) : best), 0);

  const renderMessage = (msg: Message) => (
    <div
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
            className={cn('px-3.5 py-1.5 text-sm font-bold', getAnswerColor(msg.content))}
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
              className="p-2.5 text-muted-foreground/70 hover:text-foreground"
              onClick={() => setFlagOpen(msg.id)}
              title="Report a wrong answer"
              aria-label="Report a wrong answer"
            >
              <Flag className="h-4 w-4" />
            </button>
          ) : null}
        </div>
      )}
      {msg.type === 'hint' && (
        <div className="bg-primary/10 border border-primary/20 text-primary px-3 py-1.5 rounded-lg text-sm max-w-[85%] text-center italic">
          💡 {msg.content}
        </div>
      )}
      {msg.type === 'error' && (
        <Badge
          variant="outline"
          className="px-3 py-1.5 text-sm font-medium bg-muted text-muted-foreground border-border whitespace-normal shrink"
        >
          <AlertTriangle className="h-3 w-3 mr-1 shrink-0" />
          {msg.content}
        </Badge>
      )}
      {msg.type === 'question' && (
        <div className="bg-[#47474e] text-white px-3.5 py-2 rounded-lg text-sm max-w-[86%]">
          {msg.content}
        </div>
      )}
      {msg.type === 'guess' && (
        <div className="w-full space-y-2.5">
          <div className="ml-auto w-fit max-w-[86%] rounded-lg border-2 border-primary px-3.5 py-2 text-sm">
            <span className="block text-xs font-bold text-primary">My answer</span>
            <span className="whitespace-pre-wrap break-words">{msg.content}</span>
          </div>
          {msg.result && renderResult(msg.result, levelAfter(msg))}
        </div>
      )}
      {msg.type === 'result' && msg.result && renderResult(msg.result, level)}
    </div>
  );

  const solutionBlock = showSolution && revealedSolution ? (
    <div className="answer-glow p-4 rounded-lg bg-muted/50 border">
      <h4 className="font-semibold mb-2 text-[var(--yellow-glow)]">The Solution:</h4>
      <p className="text-base leading-[1.6]">
        {revealedSolution}
      </p>
    </div>
  ) : null;

  const ratingCard = showRating ? (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-lg">
          How was this puzzle?
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {ratingSubmitted ? (
          <div className="flex items-center gap-2 text-primary">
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
                        ? 'fill-primary text-primary'
                        : 'text-muted-foreground/60'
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
              className="h-12 w-full sm:w-auto"
            >
              {isSubmittingRating && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Submit Rating
            </Button>
          </>
        )}
      </CardContent>
    </Card>
  ) : null;

  if (isMobile) {
    // Games saved before answers were kept in the chat still show their latest result.
    const log = solutionResult && !messages.some(m => m.type === 'guess')
      ? [...messages, { id: 'saved-result', type: 'result' as const, content: '', result: solutionResult }]
      : messages;
    return (
      <PhoneGame
        scenario={puzzle.scenario}
        theme={puzzle.theme}
        number={puzzle.number}
        easy={gameMode === 'easy'}
        level={level}
        beat={beat}
        isSolved={isSolved}
        isFinished={isFinished}
        questionCount={questionCount}
        messages={log}
        renderMessage={renderMessage}
        isAsking={isAsking}
        isSubmitting={isSubmitting}
        isRevealing={isRevealing}
        error={error}
        question={question}
        onQuestionChange={setQuestion}
        onAsk={askQuestion}
        onAskText={(text) => void sendQuestion(text)}
        solution={solutionText}
        onSolutionChange={setSolutionText}
        onSolve={submitSolution}
        onReveal={revealSolution}
        solutionBlock={solutionBlock}
        finishedExtras={<>{finish && renderFinished?.(finish)}{ratingCard}</>}
        speechSupported={speechSupported}
        isListening={isListening}
        onToggleListening={toggleListening}
        onExit={onExit}
        exitLabel={exitLabel}
        streak={streak}
      />
    );
  }

  return (
      <div className="room space-y-5 sm:space-y-6" data-level={level}>
        {/* The bulb, with the puzzle's details on either side */}
        <div ref={bulbRef} className="relative -mt-8 mb-0 h-[226px] pt-4 flex items-start justify-between">
          <NoirBulb
            level={level}
            beat={beat}
            checking={isSubmitting}
            bloom={isSolved && beat > 0}
            className="absolute top-0 left-1/2 -translate-x-1/2"
          />
          <div className="relative flex flex-col items-start gap-2 sm:flex-row sm:items-center">
            <Badge variant="outline" className="bg-card capitalize">
              {gameMode === 'easy' ? 'Easy' : 'Hard'}
            </Badge>
            {puzzle.number !== undefined && (
              <Badge variant="outline" className="bg-card">#{puzzle.number}</Badge>
            )}
            <Badge variant="outline" className="bg-card capitalize">
              {puzzle.theme}
            </Badge>
          </div>
          <div className="relative flex flex-col items-end gap-2 sm:flex-row sm:items-center">
            <Badge variant="outline" className="bg-card">
              {questionCount} question{questionCount === 1 ? '' : 's'}
            </Badge>
            <Button variant="outline" className="h-11 dark:bg-card" onClick={onExit}>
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
          <Card className="lg:sticky lg:top-24 lg:self-start">
            <CardHeader className="pb-3">
              <CardTitle className="text-lg">
                The Puzzle
              </CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-[1.375rem] leading-[1.55] font-medium">{puzzle.scenario}</p>
            </CardContent>
          </Card>

          {/* Right: Chat Interface */}
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-lg">
                Ask Yes/No Questions
                {gameMode === 'easy' && (
                  <span className="ml-2 text-xs text-primary">Hints on</span>
                )}
                {speechSupported && <span className="hidden sm:inline text-xs font-medium text-muted-foreground ml-2">(voice enabled)</span>}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              {/* Messages */}
              <div className="space-y-3 max-h-96 overflow-y-auto pr-2">
                {chat.length === 0 && !isAsking && (
                  <p className="text-sm text-muted-foreground text-center py-8">
                    Ask a question to start investigating...
                  </p>
                )}
                {chat.map((msg, index) => (
                  <div key={msg.id} ref={index === chat.length - 1 ? lastMessageRef : undefined}>
                    {renderMessage(msg)}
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
                  placeholder="Ask a question..."
                  aria-label="Your yes/no question"
                  maxLength={300}
                  disabled={isAsking || isFinished}
                  className="h-12 flex-1"
                />
                {speechSupported && (
                  <Button
                    type="button"
                    variant={isListening ? 'destructive' : 'outline'}
                    size="icon"
                    onClick={toggleListening}
                    disabled={isAsking || isFinished}
                    className={cn('size-12', isListening && 'animate-pulse')}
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
                  className="size-12"
                  aria-label="Send question"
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
        <Card ref={answerRef}>
          <CardHeader className="pb-3">
            <CardTitle className="text-lg">
              Think you know the answer?
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {/* Solution Result */}
            {solutionResult && renderResult(solutionResult, level)}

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
                    className="h-12 flex-1"
                  >
                    {isSubmitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                    Submit Answer
                  </Button>
                  {!showSolution && (
                    <Button
                      variant="outline"
                      onClick={revealSolution}
                      disabled={isRevealing}
                      className="h-12"
                    >
                      {isRevealing && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                      {solutionResult ? 'Reveal' : 'Give Up'}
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
                className="h-12 w-full"
              >
                {isRevealing && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                See Full Solution
              </Button>
            )}

            {/* Full Solution Reveal */}
            {solutionBlock}
          </CardContent>
        </Card>

        {/* Finished extras (e.g. share card) */}
        {finish && renderFinished?.(finish)}

        {/* Rating Section */}
        {ratingCard}

        {/* Exit */}
        <div className="flex justify-center pt-4">
          <Button
            variant="outline"
            onClick={onExit}
            className="h-11 gap-2"
          >
            {exitLabel}
          </Button>
        </div>
      </div>
  );
}
