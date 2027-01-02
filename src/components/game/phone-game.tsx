'use client';

import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { AlertTriangle, ArrowLeft, Loader2, Mic, MicOff, Send } from 'lucide-react';
import { SiteHeader } from '@/components/site-header';
import { NoirBulb } from '@/components/noir/noir-bulb';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import type { ChatMessage } from '@/lib/daily-client';
import { cn } from '@/lib/utils';

interface PhoneGameProps {
  scenario: string;
  theme: string;
  number?: number;
  easy: boolean;
  level: number;
  beat: number;
  isSolved: boolean;
  isFinished: boolean;
  questionCount: number;
  messages: ChatMessage[];
  renderMessage: (message: ChatMessage) => ReactNode;
  isAsking: boolean;
  isSubmitting: boolean;
  isRevealing: boolean;
  error: string | null;
  question: string;
  onQuestionChange: (text: string) => void;
  onAsk: () => void;
  /** Sends this text as a question, leaving the question box alone. */
  onAskText: (text: string) => void;
  solution: string;
  onSolutionChange: (text: string) => void;
  /** Resolves to true once the answer has been judged. */
  onSolve: () => Promise<boolean>;
  onReveal: () => void;
  /** The full solution, once the player has asked to see it. */
  solutionBlock: ReactNode;
  /** Share card, shown after the game ends. */
  finishedExtras: ReactNode;
  /** Stars and comment box, kept in the bottom bar after the game ends so they can't be scrolled past. */
  ratePuzzle: ReactNode;
  speechSupported: boolean;
  isListening: boolean;
  onToggleListening: () => void;
  onExit: () => void;
  exitLabel: string;
  streak: number;
}

/** The part of the screen the keyboard leaves free. Browsers don't shrink the page for it. */
function useVisibleArea() {
  const [area, setArea] = useState({ top: 0, height: 0, keyboard: false });
  useLayoutEffect(() => {
    const viewport = window.visualViewport;
    let width = 0;
    let tallest = 0;
    const measure = () => {
      // While pinch-zoomed the numbers describe the zoom, not the keyboard.
      if (viewport && Math.abs(viewport.scale - 1) > 0.01) return;
      const height = viewport?.height ?? window.innerHeight;
      if (window.innerWidth !== width) {
        width = window.innerWidth;
        tallest = 0;
      }
      tallest = Math.max(tallest, height, window.innerHeight);
      const typing = document.activeElement?.matches('input, textarea') ?? false;
      setArea({ top: viewport?.offsetTop ?? 0, height, keyboard: typing && height < tallest - 150 });
    };
    measure();
    const target = viewport ?? window;
    target.addEventListener('resize', measure);
    target.addEventListener('scroll', measure);
    return () => {
      target.removeEventListener('resize', measure);
      target.removeEventListener('scroll', measure);
    };
  }, []);
  return area;
}

/** Cuts a long puzzle partway through a line, so it never looks finished while its question is still hidden. */
function promptHeight(limit: number) {
  const line = 27.9; // 1.125rem text at 1.55
  const padding = 8;
  return padding + (Math.max(1, Math.floor((limit - padding) / line - 0.6)) + 0.6) * line;
}

/** A yes/no question typed into the answer box by mistake. */
function looksLikeQuestion(text: string) {
  return text.length <= 300
    && (/\?$/.test(text) || /^(is|are|was|were|did|does|do|has|have|had|can|could|would|will)\b/i.test(text));
}

/** The game on a phone: the puzzle stays on top, the conversation scrolls, and one box at the bottom asks or solves. */
export function PhoneGame(props: PhoneGameProps) {
  const { messages, isAsking, isSubmitting, isRevealing, isFinished, isSolved, question, solution } = props;
  const area = useVisibleArea();
  const [mode, setMode] = useState<'ask' | 'solve'>('ask');
  // A question that needs answering before anything is sent.
  const [confirm, setConfirm] = useState<'give-up' | 'question' | null>(null);
  const logRef = useRef<HTMLDivElement>(null);
  const lastRef = useRef<HTMLDivElement>(null);
  const solutionRef = useRef<HTMLDivElement>(null);
  const askRef = useRef<HTMLInputElement>(null);
  const solveRef = useRef<HTMLTextAreaElement>(null);
  const atEndRef = useRef(true);
  // A small phone with the keyboard up: everything gives a little so the newest answer still shows.
  const tight = area.keyboard && area.height < 400;
  const questions = `${props.questionCount} question${props.questionCount === 1 ? '' : 's'}`;
  const solving = mode === 'solve';
  const hasSolution = Boolean(props.solutionBlock);

  // Show the newest message: the end of the log, or the message's first line if it is long.
  const showLatest = () => {
    const log = logRef.current;
    if (!log) return;
    log.scrollTop = Math.min(log.scrollHeight, (lastRef.current?.offsetTop ?? log.scrollHeight) - 6);
  };
  useLayoutEffect(showLatest, [messages.length, isAsking, isSubmitting, isFinished]);
  // Keep it in view when the keyboard or the answer box takes space, unless the player scrolled up to read.
  useEffect(() => {
    const log = logRef.current;
    if (!log) return;
    const observer = new ResizeObserver(() => {
      const typingIn = document.activeElement;
      if (typingIn && typingIn !== log && log.contains(typingIn)) typingIn.scrollIntoView({ block: 'nearest' });
      else if (atEndRef.current && !isFinished) showLatest();
    });
    observer.observe(log);
    return () => observer.disconnect();
  }, [isFinished]);
  useLayoutEffect(() => {
    if (hasSolution && logRef.current && solutionRef.current) {
      logRef.current.scrollTop = solutionRef.current.offsetTop - 12;
    }
  }, [hasSolution]);

  // The page behind must not scroll under the game.
  useEffect(() => {
    const root = document.documentElement;
    const before = root.style.overflow;
    root.style.overflow = 'hidden';
    return () => { root.style.overflow = before; };
  }, []);

  const switchTo = (next: 'ask' | 'solve') => {
    const typing = document.activeElement === askRef.current || document.activeElement === solveRef.current;
    flushSync(() => {
      setMode(next);
      setConfirm(null);
    });
    // Keeps the keyboard up if it was up. Phones only allow this inside the tap itself.
    if (typing) (next === 'ask' ? askRef : solveRef).current?.focus();
  };

  const solve = async () => {
    setConfirm(null);
    // Closes the keyboard, so the bulb and the result have room.
    solveRef.current?.blur();
    // Back to Ask afterwards: a wrong answer is followed by more questions. The draft stays in Solve.
    if (await props.onSolve()) setMode('ask');
  };

  const trySolve = () => {
    if (!solution.trim() || isSubmitting) return;
    if (looksLikeQuestion(solution.trim())) setConfirm('question');
    else void solve();
  };

  const askInstead = () => {
    props.onAskText(solution.trim());
    props.onSolutionChange('');
    switchTo('ask');
  };

  const onAskKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
      e.preventDefault();
      props.onAsk();
    }
  };

  // Tapping a button would otherwise close the keyboard first and move the button away.
  const keepKeyboard = (e: React.PointerEvent | React.MouseEvent) => e.preventDefault();

  return (
    <div
      className="room phone-game fixed inset-x-0 z-50 flex flex-col bg-background"
      data-level={props.level}
      data-keyboard={area.keyboard || undefined}
      data-tight={tight || undefined}
      style={{ top: area.top, height: area.height || '100dvh' }}
    >
      <SiteHeader
        streak={props.streak}
        onHome={props.onExit}
        slim={area.keyboard ? [props.number !== undefined && `#${props.number}`, questions].filter(Boolean).join(' · ') : undefined}
        className="relative z-10 shrink-0"
      />

      {/* Always in view: the puzzle in its own box, and the bulb hanging beside it */}
      <section aria-label="The puzzle" className="phone-puzzle relative shrink-0 overflow-hidden border-b pb-2.5 pl-3 pr-[78px]">
        <NoirBulb
          level={props.level}
          beat={props.beat}
          checking={isSubmitting}
          bloom={isSolved && props.beat > 0}
          className="phone-bulb absolute top-0"
        />
        {!area.keyboard && (
          <div className="relative -ml-3 flex h-11 items-center text-xs text-muted-foreground">
            <Button variant="ghost" size="icon" className="-mr-1.5 size-11 shrink-0" onClick={props.onExit} aria-label="Back">
              <ArrowLeft className="size-5" />
            </Button>
            {props.number !== undefined && <span className="shrink-0 font-bold text-foreground">#{props.number}</span>}
            <span className="truncate capitalize">{props.number !== undefined && <>&nbsp;·&nbsp;</>}{props.theme}</span>
            <span className="shrink-0">&nbsp;·&nbsp;{questions}</span>
          </div>
        )}
        <div className="phone-prompt relative overflow-hidden rounded-lg border bg-card">
          <div
            className="phone-scenario overflow-y-auto overscroll-contain px-3 pt-2"
            style={{ maxHeight: promptHeight(area.height * (tight ? 0.24 : area.keyboard ? 0.3 : 0.36)) }}
            tabIndex={0}
          >
            <p className="text-sm font-medium">{props.scenario}</p>
          </div>
        </div>
      </section>

      {/* The only part that scrolls */}
      <div
        ref={logRef}
        role="log"
        aria-label="Your questions and answers"
        className="relative min-h-0 flex-1 space-y-2.5 overflow-y-auto overscroll-contain px-4 py-3"
        onScroll={(e) => {
          const log = e.currentTarget;
          atEndRef.current = log.scrollHeight - log.scrollTop - log.clientHeight < 40;
        }}
      >
        {messages.length === 0 && !isAsking && !isFinished && (
          <p className="py-4 text-center text-sm text-muted-foreground">
            Ask yes/no questions to work out what happened. When you think you know, tap Solve.{props.easy && ' Hints are on.'}
          </p>
        )}
        {messages.map((message, index) => (
          <div key={message.id} ref={index === messages.length - 1 ? lastRef : undefined}>
            {props.renderMessage(message)}
          </div>
        ))}
        {(isAsking || isSubmitting) && (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            {isSubmitting ? 'Checking your answer...' : 'Thinking...'}
          </p>
        )}
        {props.solutionBlock && <div ref={solutionRef}>{props.solutionBlock}</div>}
        {isFinished && <div className="space-y-4 pt-2">{props.finishedExtras}</div>}
      </div>

      {/* Within reach of a thumb: ask, solve, give up */}
      <div className="phone-composer shrink-0 space-y-2 border-t bg-card px-3 py-2" data-mode={isFinished ? undefined : mode}>
        {props.error && (
          <p role="alert" className="flex items-center gap-2 text-xs text-destructive">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            {props.error}
          </p>
        )}

        {isFinished && props.ratePuzzle}
        {isFinished ? (
          area.keyboard ? null : hasSolution ? (
            <Button variant="outline" className="h-12 w-full" onClick={props.onExit}>{props.exitLabel}</Button>
          ) : (
            <Button className="h-12 w-full" onClick={props.onReveal} disabled={isRevealing}>
              {isRevealing && <Loader2 className="h-4 w-4 animate-spin" />}
              See full solution
            </Button>
          )
        ) : confirm ? (
          <div role="group" aria-labelledby="phone-confirm" className="space-y-2">
            <p id="phone-confirm" className="text-sm font-medium">
              {confirm === 'give-up'
                ? 'Give up and see the solution? This ends the game.'
                : 'That looks like a question. Ask it instead?'}
            </p>
            <div className="grid grid-cols-2 gap-2">
              {confirm === 'give-up' ? (
                <>
                  <Button variant="outline" className="h-12" disabled={isRevealing} onClick={props.onReveal}>
                    {isRevealing && <Loader2 className="h-4 w-4 animate-spin" />}
                    Give up
                  </Button>
                  <Button className="h-12" onClick={() => setConfirm(null)}>Keep trying</Button>
                </>
              ) : (
                <>
                  <Button variant="outline" className="h-12" onClick={() => void solve()}>It&apos;s my answer</Button>
                  <Button className="h-12" disabled={isAsking} onClick={askInstead}>Ask it</Button>
                </>
              )}
            </div>
          </div>
        ) : (
          <>
            <div className="flex items-center justify-between">
              <div role="group" aria-label="What to send" className="phone-switch flex rounded-lg p-0.5">
                {(['ask', 'solve'] as const).map(option => (
                  <button
                    key={option}
                    type="button"
                    aria-pressed={mode === option}
                    onMouseDown={keepKeyboard}
                    onClick={() => switchTo(option)}
                    className="h-11 rounded-md px-5 text-sm font-bold"
                  >
                    {option === 'ask' ? 'Ask' : 'Solve'}
                  </button>
                ))}
              </div>
              <Button variant="ghost" className="h-11 px-3 text-muted-foreground" disabled={isSubmitting} onClick={() => setConfirm('give-up')}>
                Give up
              </Button>
            </div>

            {solving ? (
              <div className="flex items-end gap-2">
                <Textarea
                  ref={solveRef}
                  value={solution}
                  onChange={(e) => props.onSolutionChange(e.target.value)}
                  placeholder="My answer: what really happened..."
                  aria-label="Your answer to the puzzle"
                  maxLength={2000}
                  readOnly={isSubmitting}
                  className={cn('min-h-[4.75rem] flex-1 resize-none', tight ? 'max-h-[4.75rem]' : 'max-h-[7.5rem]')}
                />
                <Button className="h-12 px-3.5" onMouseDown={keepKeyboard} onClick={trySolve} disabled={!solution.trim() || isSubmitting}>
                  Submit
                </Button>
              </div>
            ) : (
              <div className="flex gap-2">
                <Input
                  ref={askRef}
                  value={question}
                  onChange={(e) => props.onQuestionChange(e.target.value)}
                  onKeyDown={onAskKey}
                  placeholder={props.isListening ? 'Listening...' : 'Ask a yes/no question'}
                  aria-label="Your yes/no question"
                  enterKeyHint="send"
                  autoComplete="off"
                  maxLength={300}
                  className="h-12 flex-1"
                />
                {props.speechSupported && !question && (
                  <Button
                    type="button"
                    variant={props.isListening ? 'destructive' : 'outline'}
                    size="icon"
                    className="size-12"
                    onClick={props.onToggleListening}
                    disabled={isAsking}
                    aria-label={props.isListening ? 'Stop listening' : 'Speak your question'}
                  >
                    {props.isListening ? <MicOff /> : <Mic />}
                  </Button>
                )}
                {(question || !props.speechSupported) && (
                  <Button
                    size="icon"
                    className="phone-send size-12"
                    onMouseDown={keepKeyboard}
                    onClick={props.onAsk}
                    disabled={!question.trim() || isAsking}
                    aria-label="Send question"
                  >
                    <Send />
                  </Button>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
