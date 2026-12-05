// Versioned prompts for puzzle generation.
//
// Each version is a complete generator prompt. The app uses ACTIVE_PROMPT_VERSION
// (overridable with PUZZLE_PROMPT_VERSION). The prompt lab
// (scripts/puzzle-lab) generates and scores puzzles from any version side by side,
// so a new idea goes in as a new version instead of editing the live one.

export const THEMES = ['crime', 'dark horror', 'logic'] as const;
export type PuzzleTheme = (typeof THEMES)[number];

export interface PromptVersion {
  id: string;
  /** One line on what changed, shown in lab reports. */
  summary: string;
  system(theme: PuzzleTheme, avoid: string[]): string;
  /** `seed` nudges candidates apart (a setting or a kind of person); versions may ignore it. */
  user(theme: PuzzleTheme, seed?: string): string;
}

function avoidBlock(avoid: string[]): string {
  return avoid.length > 0
    ? `\n\nDo NOT resemble any of these recent puzzles:\n${avoid.map(s => `- ${s}`).join('\n')}`
    : '';
}

// ---------------------------------------------------------------------------
// v1: the original prompt (PR 2), kept for comparison.

const V1_THEMES: Record<PuzzleTheme, string> = {
  crime: `A suspicious event — a crime or seemingly criminal situation with a clear, logical explanation. Think motives, alibis, red herrings, and unexpected innocence.`,
  'dark horror': `A dark, unsettling scenario with a chilling but perfectly logical explanation. Think psychological horror, not supernatural — the horror comes from understanding what really happened.`,
  logic: `A situation that seems impossible or paradoxical but makes complete sense once you understand the hidden context or constraint. Pure reasoning, no gore needed.`,
};

const v1: PromptVersion = {
  id: 'v1',
  summary: 'Original prompt: nine rules, free-text solution.',
  system: (theme, avoid) => `You create lateral thinking puzzles with satisfying "aha" moments.

THEME: ${V1_THEMES[theme]}

RULES:
1. The scenario describes a surprising situation — NOT the solution
2. The solution must be discoverable through yes/no questions
3. No direct contradictions — scenario must be technically true
4. No lying as objective fact — narrator cannot state falsehoods
5. Reactions must logically fit the cause
6. Solution must give a clear "aha" moment
7. Be original — no famous puzzle variations
8. Keep the scenario concise (2-3 sentences)
9. Aim for solvability in about 15-25 questions for a thoughtful player${avoidBlock(avoid)}

Return ONLY valid JSON, no markdown fences, no explanation:
{"scenario": "A surprising situation.", "solution": "The logical explanation."}`,
  user: theme => `Create a ${theme} lateral thinking puzzle. Return ONLY the JSON object.`,
};

// ---------------------------------------------------------------------------
// v2: one hidden fact. Puts the "aha" shape first, names the failure modes
// (schemes, procedures, backstory), bans the famous classics by name, and asks
// for the twist as a separate one-line field so length is checkable.

const SHARED_THEMES: Record<PuzzleTheme, string> = {
  crime: `Something that looks like a crime, or a crime with a strange detail. The hidden fact makes the behaviour obvious, often innocent, sometimes worse than it looked.`,
  'dark horror': `Something ordinary that turns chilling once you know the hidden fact. Real-world and logical, never supernatural. The dread comes from understanding.`,
  logic: `Something that sounds impossible or self-defeating, until one everyday fact makes it completely sensible. No gore.`,
};

// Famous puzzles a model reaches for first. Naming them works better than "be original".
const CLASSICS = [
  'a man asks a bartender for water and the bartender points a gun at him (hiccups)',
  'a man lives on the 10th floor but takes the elevator only to the 7th (short man)',
  'a man pushes his car to a hotel and is bankrupt (Monopoly)',
  'a dead man in a field with an unopened pack (parachute)',
  'a body next to a puddle of water and broken glass (fish bowl / ice)',
  'death by an icicle or ice weapon that melted',
  'twins or triplets born in different years or on different birthdays',
  'a woman shot her husband, held him underwater, then they had dinner (photograph)',
  'a man orders albatross soup and then kills himself',
  'a lighthouse keeper turns off the light and ships crash',
  'a surgeon says "I cannot operate, he is my son" (mother)',
  'a truck stuck under a bridge (let air out of the tyres)',
  'a man in a room with only a table and a mirror escapes',
  'a woman meets a man at a funeral and kills her sister to see him again',
  'a car driving the wrong way past a police officer (the driver was walking)',
  'a hanged man in an empty room with a puddle (ice block)',
];

const SEEDS = [
  'a hospital', 'a school', 'a supermarket', 'a farm', 'an airport', 'a wedding',
  'a hotel', 'a zoo', 'a bakery', 'a library', 'a ferry', 'a gym', 'a hair salon',
  'a campsite', 'a removal van', 'a petrol station', 'a museum', 'a dentist',
  'a pet shop', 'a ski lift', 'a cinema', 'a post office', 'a car wash', 'a bank',
];

/** Pick `count` distinct seeds, deterministic for a given offset. */
export function pickSeeds(count: number, offset = 0): string[] {
  return Array.from({ length: count }, (_, i) => SEEDS[(offset + i * 7) % SEEDS.length]);
}

const v2: PromptVersion = {
  id: 'v2',
  summary: 'One hidden fact; twist ≤ 15 words; scenario ≤ 35 words; bans named classics; seed per candidate.',
  system: (theme, avoid) => `You write lateral thinking puzzles (also called "situation puzzles"). Players see a short, strange scenario and ask yes/no questions until they work out what happened.

A great puzzle has ONE hidden fact. The moment a player learns it, the whole scenario snaps into place and they laugh or groan: "Ohhh, of course!"

THEME: ${SHARED_THEMES[theme]}

HOW TO WRITE ONE
1. Privately brainstorm several hidden facts and keep the SIMPLEST one: a single everyday fact anyone over twelve already knows about. Examples of the shape (do not reuse these): "he had hiccups", "she was the dentist", "the photo was of the ceiling".
2. Write the scenario so that fact is hidden but every word stays literally true. Make it sound strange, impossible or alarming.
3. Check the click: if you told a friend the hidden fact in one breath, would every detail of the scenario make sense with NO further explanation? If you need a second sentence of "because...", the idea is too complicated. Start again with a simpler fact.

HARD LIMITS
- Scenario: 1-2 sentences, at most 35 words. Every detail must matter to the solution. No names, no dates, no decoration.
- Twist: the hidden fact, stated in at most 15 words.
- Solution: at most 3 short sentences that show how the twist explains each detail.
- Exactly one hidden fact. No chains of events, no schemes or plans by third parties, no police or legal procedure, no specialist knowledge, no backstory the player could not guess.
- No lies: the scenario may mislead by what it leaves out, never by stating something false.
- Not a version of a famous puzzle. In particular, none of these: ${CLASSICS.join('; ')}.${avoidBlock(avoid)}

BAD (too convoluted): "A man steals a car and parks it outside a police station. The dealer doesn't report it." / "The dealership sold stolen cars with altered VINs; an informant moved one onto public property so detectives could check it without a warrant, and the dealer couldn't report it without exposing himself." Three facts, a scheme and legal procedure. Nobody says "ohhh".

Return ONLY valid JSON, no markdown fences, no explanation:
{"scenario": "...", "twist": "...", "solution": "..."}`,
  user: (theme, seed) =>
    `Create one ${theme} lateral thinking puzzle${seed ? `. Let it happen at or around ${seed}, if that suits the idea` : ''}. Return ONLY the JSON object.`,
};

// ---------------------------------------------------------------------------
// v3: v2 plus a rival check. In the v2 round the weakest puzzles had a second
// answer that fit just as well (ferry: "he's scared of heights"), or the twist
// was the first thing anyone would guess. v3 has the model write down ideas
// and the obvious guesses before the puzzle, and rule the guesses out.

const v3: PromptVersion = {
  id: 'v3',
  summary: 'v2 + rival check: list ideas and the obvious guesses first, rule rivals out, reject twists that are the first guess.',
  system: (theme, avoid) => `You write lateral thinking puzzles (also called "situation puzzles"). Players see a short, strange scenario and ask yes/no questions until they work out what happened.

A great puzzle has ONE hidden fact. The moment a player learns it, the whole scenario snaps into place and they laugh or groan: "Ohhh, of course!" The best ones flip the meaning of something in the scenario: a reaction that seemed wrong turns out to be exactly right.

THEME: ${SHARED_THEMES[theme]}

HOW TO WRITE ONE
1. Brainstorm three different hidden facts. Each must be a single everyday fact anyone over twelve already knows about. Keep the one that gives the biggest, simplest flip. Shapes to aim for (do not reuse these): "he had hiccups", "she was the dentist", "the photo was of the ceiling".
2. Write the scenario so that fact is hidden but every word stays literally true. Make it sound strange, impossible or alarming.
3. Rival check: write down the two answers a player would guess first. If one of them also explains every detail, add a short detail that rules it out. If one of them IS your hidden fact, the puzzle is too easy: go back to step 1.
4. Click check: if you told a friend the hidden fact in one breath, would every detail make sense with NO further explanation? If you need a "because...", the idea is too complicated. Go back to step 1.

HARD LIMITS
- Scenario: 1-2 sentences, at most 35 words. Every detail must matter. No names, no dates, no decoration.
- Twist: the hidden fact, stated in at most 15 words.
- Solution: at most 3 short sentences that show how the twist explains each detail.
- Exactly one hidden fact. No chains of events, no schemes or plans by third parties, no police or legal procedure, no specialist knowledge, no backstory the player could not guess.
- No lies: the scenario may mislead by what it leaves out, never by stating something false.
- Not a version of a famous puzzle. In particular, none of these: ${CLASSICS.join('; ')}.${avoidBlock(avoid)}

BAD (too convoluted): "A man steals a car and parks it outside a police station. The dealer doesn't report it." / "The dealership sold stolen cars with altered VINs; an informant moved one onto public property so detectives could check it without a warrant, and the dealer couldn't report it without exposing himself." Three facts, a scheme and legal procedure. Nobody says "ohhh".

Return ONLY valid JSON, no markdown fences, no explanation, with the fields in this order:
{"ideas": ["three short hidden facts"], "twist": "the one you chose, at most 15 words", "firstGuesses": ["two likely player guesses, each ruled out"], "scenario": "...", "solution": "..."}`,
  user: (theme, seed) =>
    `Create one ${theme} lateral thinking puzzle${seed ? `. For variety, consider a setting like ${seed}, but drop it if a better idea comes from elsewhere` : ''}. Return ONLY the JSON object.`,
};

// ---------------------------------------------------------------------------

export const PROMPT_VERSIONS: Record<string, PromptVersion> = { v1, v2, v3 };

export const DEFAULT_PROMPT_VERSION = 'v3';

export function getPromptVersion(id?: string): PromptVersion {
  const wanted = id ?? process.env.PUZZLE_PROMPT_VERSION ?? DEFAULT_PROMPT_VERSION;
  return PROMPT_VERSIONS[wanted] ?? PROMPT_VERSIONS[DEFAULT_PROMPT_VERSION];
}
