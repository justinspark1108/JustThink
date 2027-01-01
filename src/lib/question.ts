// Every scenario ends with one short open question ("Why?", "What happened?")
// that tells players what they are trying to work out.
//
// The question is part of the stored scenario text, so the game, the host and
// the admin pages all show it without any extra handling.

/** Fits any scenario and gives nothing away. Used when a puzzle's own question isn't good enough. */
export const DEFAULT_QUESTION = 'What happened?';

const MAX_WORDS = 10;

/** One short question that starts with why, what, how or who, so it can't be answered yes or no. */
export function isOpenQuestion(text: string): boolean {
  const q = text.trim();
  return /^(why|what|how|who)\b[^.!?]*\?$/i.test(q) && q.split(/\s+/).length <= MAX_WORDS;
}

/** Split "Strange events. Why?" into its story and closing question (null if it has none). */
export function splitQuestion(scenario: string): { story: string; question: string | null } {
  const text = scenario.trim();
  // The last sentence, if it ends in a question mark. A quoted question ('he asked, "Why?"')
  // ends in a quote mark, so it stays part of the story.
  const match = /^([\s\S]*[.!?…]["'”’)]*)\s+([^.!?…]+\?)$/.exec(text);
  return match ? { story: match[1], question: match[2] } : { story: text, question: null };
}

/** End `scenario` with `question`, or with the question it already has, or with the default. */
export function withQuestion(scenario: string, question?: string): string {
  const { story, question: own } = splitQuestion(scenario);
  const chosen = [question?.trim(), own].find(q => q && isOpenQuestion(q)) ?? DEFAULT_QUESTION;
  // A story the model left without a full stop still needs one before the question.
  const end = /[.!?…]["'”’)]*$/.test(story) ? '' : '.';
  return `${story}${end} ${chosen}`;
}

/** Swap whatever question the scenario ends with for the default one. */
export function withDefaultQuestion(scenario: string): string {
  return `${splitQuestion(scenario).story} ${DEFAULT_QUESTION}`;
}
