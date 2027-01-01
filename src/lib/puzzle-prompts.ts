// Versioned prompts for puzzle generation.
//
// Each version is a complete generator prompt. The app uses ACTIVE_PROMPT_VERSION
// (overridable with PUZZLE_PROMPT_VERSION). The prompt lab
// (scripts/puzzle-lab) generates and scores puzzles from any version side by side,
// so a new idea goes in as a new version instead of editing the live one.

export const THEMES = ['crime', 'dark horror', 'logic'] as const;
export type PuzzleTheme = (typeof THEMES)[number];

export const DIFFICULTIES = ['easy', 'medium', 'hard'] as const;
export type Difficulty = (typeof DIFFICULTIES)[number];

export const TONES = ['dark', 'warm', 'funny'] as const;
export type Tone = (typeof TONES)[number];

// The shape of the "aha". Each puzzle is labelled with one, so the daily can
// space similar ones apart (Justin: "found what they lost" and "someone stole
// something" kept coming back).
export const TWIST_TYPES = {
  'recovered-lost': 'someone finds or gets back something they lost or had stolen',
  'theft-plan': 'someone is stealing, or setting up to steal, something',
  'hidden-intruder': 'someone is secretly in the home, or secretly watching',
  'hidden-identity': "someone's job, role or relationship explains it",
  'not-human': 'the patient, victim or actor is an animal or an object',
  signal: 'a strange action is really a message or signal',
  staged: 'someone fakes or stages something, doing the opposite of what it looks like',
  mistake: 'an error or mix-up: the wrong item, person or place',
  'reversed-meaning': 'what looks like bad news is good, or the reverse, because of context',
  test: 'it was a test, experiment, rehearsal or practice',
  protection: 'a strange act is really protecting someone',
  timing: 'when it happened is the key',
  'cover-up': 'someone is hiding what they did',
  other: 'none of the above',
} as const;
export type TwistType = keyof typeof TWIST_TYPES;

export function isTwistType(value: unknown): value is TwistType {
  return typeof value === 'string' && value in TWIST_TYPES;
}

export interface PromptOptions {
  difficulty?: Difficulty;
  tone?: Tone;
  /** Twist types used recently; the model should pick a different one. */
  avoidTwistTypes?: TwistType[];
  /** Lessons from real players' results (see learning.ts), added to any prompt version. */
  playerFeedback?: string;
}

export interface PromptVersion {
  id: string;
  /** One line on what changed, shown in lab reports. */
  summary: string;
  system(theme: PuzzleTheme, avoid: string[], opts?: PromptOptions): string;
  /** `seed` nudges candidates apart (a setting or a kind of person); versions may ignore it. */
  user(theme: PuzzleTheme, seed?: string, opts?: PromptOptions): string;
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
// v4: after Justin's review of v3 (Dec 2026). v3 clicked but was "too easy, a
// one-part aha"; he wants a short story with layers that still makes complete
// sense. He also dropped a puzzle whose clue didn't make the answer probable
// (a lamp on a regular schedule doesn't point to a death), and flagged
// "someone is secretly living in your home" as overused.

// Idea families a model reaches for too often. Allowed once in a while, never by default.
const OVERUSED = [
  'someone secretly living in the house, loft, attic or a hidden room',
  'the patient is an animal and the doctor is a vet',
  'the person is the driver, skipper or pilot, so it is their job',
  'a pickpocket or thief who finds out the victim is a police officer',
  'a dog trapped in a hot car',
];

const v4: PromptVersion = {
  id: 'v4',
  summary: 'Layered story: one central twist plus 1-2 linked facts; clues must make the answer probable; avoids overused idea families.',
  system: (theme, avoid) => `You write lateral thinking puzzles (also called "situation puzzles"). Players see a short, strange scenario and ask yes/no questions until they can tell the whole story behind it.

The best ones are small stories with layers. There is one central twist that unlocks everything, and one or two more facts the player uncovers on the way, each explaining a detail of the scenario. When the player has the full story, they say "Ohhh, of course!", because every detail fits and nothing needed a leap of faith.

THEME: ${SHARED_THEMES[theme]}

HOW TO WRITE ONE
1. Brainstorm three different stories. For each, write the central twist and the one or two supporting facts. Keep the story where the facts depend on each other (fact two only makes sense once you know fact one) and the whole thing can still be told in three short sentences.
2. Write the scenario: one or two sentences, every word literally true, each detail a thread that leads to one of the facts. It should sound strange, impossible or alarming.
3. Probability check: once the player knows the full story, is it clearly the MOST likely explanation of every detail, with no leap of faith? If a detail could just as easily mean something ordinary, add the small clue that tips it.
4. Rival check: write the two answers a player would guess first. If one of them also explains every detail, add a detail that rules it out. If the central twist is the very first thing anyone would guess, the puzzle is too easy: go back to step 1.
5. Depth check: a thoughtful player should need about 15 to 25 questions. Fewer than 5 means it's too easy.

LIMITS
- Scenario: 1-2 sentences, at most 40 words. Every detail must matter. No names, no dates, no decoration.
- Twist: the central twist in at most 15 words.
- Solution: the full story in at most 4 short sentences, each fact following from the last.
- At most three facts in total. No schemes involving several outsiders, no legal or technical procedure, no specialist knowledge, nothing a player couldn't reason their way to.
- No lies: the scenario may mislead by what it leaves out, never by stating something false.
- Not a version of a famous puzzle. In particular, none of these: ${CLASSICS.join('; ')}.
- Avoid these overused idea families unless nothing else fits: ${OVERUSED.join('; ')}.${avoidBlock(avoid)}

TOO CONVOLUTED: "The dealership sold stolen cars with altered VINs; an informant moved one onto public property so detectives could check it without a warrant, and the dealer couldn't report it." Outsiders' schemes and legal procedure. Nobody could ask their way there.
TOO THIN: "A man rides the ferry every day though a free bridge is next to it. He's the skipper." One fact, guessed in two questions.

Return ONLY valid JSON, no markdown fences, no explanation, with the fields in this order:
{"ideas": ["three one-line stories"], "twist": "the central twist, at most 15 words", "facts": ["the supporting facts, 1 or 2"], "firstGuesses": ["two likely guesses, each ruled out"], "scenario": "...", "solution": "..."}`,
  user: (theme, seed) =>
    `Create one ${theme} lateral thinking puzzle${seed ? `. For variety, consider a setting like ${seed}, but drop it if a better idea comes from elsewhere` : ''}. Return ONLY the JSON object.`,
};

// ---------------------------------------------------------------------------
// v5: after Justin's review of v4 (Dec 7). Layers helped ("more complicated
// which is better"), but:
// - Wants difficulty levels like the NYT: simple ones sometimes, hard ones too.
// - Similar twist shapes kept repeating ("found what they lost"); the puzzle
//   should feel novel and similar ones should be spaced far apart.
// - Plausibility: a surgeon wouldn't cut off the wrong leg without a detail
//   that explains it; a mail boat is too obscure ("like an obscure Wordle word").
// - A warm story now and then is a welcome break from the dark ones.

// v4's list plus the pattern Justin flagged in v4.
const OVERUSED_V5 = [
  ...OVERUSED,
  'someone is delighted because they tracked down something they lost or had stolen',
];

const DIFFICULTY_GUIDE: Record<Difficulty, string> = {
  easy: 'EASY: about 8-12 questions. One central twist and at most one supporting fact. A quick, clean click.',
  medium: 'MEDIUM: about 15-20 questions. One central twist and one or two supporting facts.',
  hard: 'HARD: about 20-30 questions. One central twist and two supporting facts that depend on each other, with a turning point mid-game. Still tellable in four short sentences.',
};

const TONE_GUIDE: Record<Tone, string> = {
  dark: 'Tone: dark or unsettling.',
  warm: 'Tone: warm. A kind or touching story, a break from the dark ones; still a real puzzle.',
  funny: 'Tone: funny. The reveal should make people laugh.',
};

const v5: PromptVersion = {
  id: 'v5',
  summary: 'v4 + difficulty levels, a labelled twist type to space out repeats, common-knowledge and plausibility checks, optional warm/funny tone.',
  system: (theme, avoid, opts = {}) => {
    const difficulty = opts.difficulty ?? 'medium';
    const avoidTypes = opts.avoidTwistTypes?.length
      ? `\n- Recent puzzles already used these twist types; choose a different one: ${opts.avoidTwistTypes.join(', ')}.`
      : '';
    return `You write the puzzle for a daily brain-teaser game, played by two people solving together: the same exercise every day (work out what story fits this strange scenario), with a different feel each day.

Lateral thinking puzzles (also called "situation puzzles"): players see a short, strange scenario and ask yes/no questions until they can tell the whole story behind it.

The best ones are small stories. One central twist unlocks everything, and any supporting facts follow from it, each explaining a detail of the scenario. When the player has the full story they say "Ohhh, of course!", and they feel clever, not cheated.

THEME: ${SHARED_THEMES[theme]}
${DIFFICULTY_GUIDE[difficulty]}
${opts.tone ? TONE_GUIDE[opts.tone] : ''}

TWIST TYPES (label your puzzle with one; aim for the less common ones):
${Object.entries(TWIST_TYPES).map(([k, v]) => `- ${k}: ${v}`).join('\n')}

HOW TO WRITE ONE
1. Brainstorm three different stories with three different twist types. Keep the one that feels most novel, the one a player has not heard before.
2. Write the scenario: one or two sentences, every word literally true, each detail a thread that leads to a fact. Make it sound strange, impossible or alarming.
3. Common-knowledge check: every fact must be something an average adult already knows exists. No obscure jobs, rules, services or systems. Solving it should feel like "I could have got that", never "how was I supposed to know that?"
4. Plausibility check: everything must be something that really happens. People act sensibly given what they know. If the story needs someone to make an unlikely mistake (a surgeon removing the wrong leg), the scenario must include the detail that explains how it happened, or pick another idea.
5. Probability check: once the full story is known, it must be clearly the MOST likely explanation of every detail, with no leap of faith.
6. Two-player check: two people talking it through should be able to solve it fairly, with each good question narrowing things down.
7. Rival check: write the two answers a player would guess first. If one also explains every detail, add a detail that rules it out. If the central twist is the first thing anyone would guess, the puzzle is too easy for anything but EASY.

LIMITS
- Scenario: 1-2 sentences, at most 40 words. Every detail must matter. No names, no dates, no decoration.
- Twist: the central twist in at most 15 words.
- Solution: the full story in at most 4 short sentences, each fact following from the last.
- No schemes involving several outsiders, no legal or technical procedure.
- No lies: the scenario may mislead by what it leaves out, never by stating something false.
- Not a version of a famous puzzle. In particular, none of these: ${CLASSICS.join('; ')}.
- Avoid these overused idea families unless nothing else fits: ${OVERUSED_V5.join('; ')}.${avoidTypes}${avoidBlock(avoid)}

Return ONLY valid JSON, no markdown fences, no explanation, with the fields in this order:
{"ideas": ["three one-line stories, each with its twist type"], "twistType": "one of the twist types above", "difficulty": "${difficulty}", "twist": "the central twist, at most 15 words", "facts": ["supporting facts"], "firstGuesses": ["two likely guesses, each ruled out"], "scenario": "...", "solution": "..."}`;
  },
  user: (theme, seed, opts = {}) =>
    `Create one ${opts.difficulty ?? 'medium'} ${theme} lateral thinking puzzle${seed ? `. For variety, consider a setting like ${seed}, but drop it if a better idea comes from elsewhere` : ''}. Return ONLY the JSON object.`,
};

// ---------------------------------------------------------------------------
// v6: after Justin's review of v5 (Dec 8). Difficulty labels ran a level or
// two easy: his "easy-medium" was our "hard", and he wants every day to sit
// in medium-to-hard territory. His favourite so far, rated 5/5 as "the best
// one yet", is the bridge puzzle below, so v6 calibrates on it. Also:
// - pizza: a character reacted to something the scenario never showed;
// - staged burglary: "opposite intention again", and no clue to the crime;
// - hunting season: a fact that is only sometimes or locally true.

const BRIDGE_EXAMPLE = `"For twenty years, a man has driven forty minutes out of his way to avoid one particular bridge. The morning the news says it will be demolished, he packs a bag."
Solution: Twenty years ago he worked on the crew that built the bridge, and hid the body of someone he killed in its foundations. Demolition will uncover it, so he runs.
Why it works: every detail is a clue (twenty years, avoiding it, demolition, packing a bag); the story has three linked facts; it makes complete sense once known; and nobody thinks of it quickly. Getting it fast makes a solver feel slightly weird, in a good way.`;

const DIFFICULTY_GUIDE_V6: Record<Difficulty, string> = {
  // Kept for the type; v6 never writes easy puzzles.
  easy: 'MEDIUM: see below.',
  medium: 'MEDIUM: a thoughtful pair needs about 20-30 questions. One central twist and two supporting facts. The obvious first guesses must all be wrong.',
  hard: 'HARD: about 30-40 questions, like the bridge example. A central twist plus two or three linked facts, often a past event and a present trigger, with a turning point mid-game.',
};

// v5's list plus the patterns Justin flagged in v5.
const OVERUSED_V6 = [
  ...OVERUSED_V5,
  'someone secretly fakes or stages something (a crime, a call, an emergency) so it means the opposite of what it looks like',
  'a coded phone call to the emergency services',
];

const TOO_EASY = [
  'A girl proudly says she had the lowest score in her competition: it was golf.',
  'A man who hates bright colours wears blaze orange in the woods every November: hunting season.',
  'A runner starts at 11 p.m., finishes at 4 a.m., official time six hours: the clocks went back.',
  'A skipper counts the wetsuits on the rail and goes pale: a diver is still in the water.',
];

const v6: PromptVersion = {
  id: 'v6',
  summary: 'v5 recalibrated: medium-hard only, anchored on the bridge puzzle; a clue for every hidden fact; no unsupported reactions; only always-true facts.',
  system: (theme, avoid, opts = {}) => {
    const difficulty = opts.difficulty === 'hard' ? 'hard' : 'medium';
    const avoidTypes = opts.avoidTwistTypes?.length
      ? `\n- Recent puzzles already used these twist types; choose a different one: ${opts.avoidTwistTypes.join(', ')}.`
      : '';
    return `You write the puzzle for a daily brain-teaser game, played by two people solving together: the same exercise every day (work out what story fits this strange scenario), with a different feel each day. The standard is a daily game good enough for the New York Times.

Lateral thinking puzzles (also called "situation puzzles"): players see a short, strange scenario and ask yes/no questions until they can tell the whole story behind it.

THE STANDARD TO MATCH (players rated this the best so far; do not reuse it):
${BRIDGE_EXAMPLE}

TOO EASY for this game, even on a medium day (players solved these in a handful of questions):
${TOO_EASY.map(t => `- ${t}`).join('\n')}

THEME: ${SHARED_THEMES[theme]}
${DIFFICULTY_GUIDE_V6[difficulty]}
${opts.tone ? TONE_GUIDE[opts.tone] : ''}

TWIST TYPES (label your puzzle with one; aim for the less common ones):
${Object.entries(TWIST_TYPES).map(([k, v]) => `- ${k}: ${v}`).join('\n')}

HOW TO WRITE ONE
1. Brainstorm three different stories with three different twist types. Keep the one that is hardest to guess yet makes complete sense once known.
2. Write the scenario: one or two sentences, every word literally true. Plant one clue for EVERY hidden fact, as the bridge example does, so a sharp pair can reason their way there. A fact with no clue is unfair; a clue that gives the answer away is too easy.
3. Reaction check: if anyone in the scenario reacts or works something out (calls the police, goes pale, sends help), the scenario must show what they noticed. Nobody may know something the players can't trace.
4. Common-knowledge check: every fact must be something an average adult already knows exists. No obscure jobs, rules, services or systems.
5. Always-true check: no fact that is only sometimes, seasonally or locally true (hunting seasons, regional laws, a particular country's customs).
6. Plausibility check: people act sensibly given what they know. Nobody makes an unlikely mistake unless a detail in the scenario explains it.
7. Difficulty check: compare with the "too easy" list. If a pair would get it in under 15 questions, make it deeper or pick another story.

LIMITS
- Scenario: 1-2 sentences, at most 45 words. Every detail must matter. No names, no dates, no decoration.
- Twist: the central twist in at most 15 words.
- Solution: the full story in at most 4 short sentences, each fact following from the last.
- No lies: the scenario may mislead by what it leaves out, never by stating something false.
- Not a version of a famous puzzle. In particular, none of these: ${CLASSICS.join('; ')}.
- Avoid these overused idea families: ${OVERUSED_V6.join('; ')}.${avoidTypes}${avoidBlock(avoid)}

Return ONLY valid JSON, no markdown fences, no explanation, with the fields in this order:
{"ideas": ["three one-line stories, each with its twist type"], "twistType": "one of the twist types above", "difficulty": "${difficulty}", "twist": "the central twist, at most 15 words", "facts": ["supporting facts"], "clues": ["for each fact, the scenario detail that points to it"], "scenario": "...", "solution": "..."}`;
  },
  user: (theme, seed, opts = {}) =>
    `Create one ${opts.difficulty === 'hard' ? 'hard' : 'medium'} ${theme} lateral thinking puzzle${seed ? `. For variety, consider a setting like ${seed}, but drop it if a better idea comes from elsewhere` : ''}. Return ONLY the JSON object.`,
};

// v7: after Justin's review of v6 (Dec 10). His 5/5 was the blind wife
// below: "a plot twist in a story that you have to figure out". The fixes he
// asked for were mostly about hard puzzles having one answer:
// - the old man's confession: too many other answers, and why now?
// - the east-coast sunset: an east-coast beach can face west (Florida's Gulf side);
// - the undertaker: nothing showed the family meant to kill her;
// - the freezer: pension rules are too niche;
// - the fog landing: airlines don't fire pilots for that;
// - the umbrellas: good, but not hard.

const BLIND_WIFE_EXAMPLE = `"Years after a car crash left her blind, a woman has an operation that restores her sight. She has never seen the kind man she married while she was blind. The first time she sees his face, she screams."
Solution: In the crash, the other driver stopped, looked at her, and drove away: his was the last face she saw. Afterwards he found her, cared for her and married her, and never told her who he was.
Why it works: it plays like the twist at the end of a novel; each detail (years, the crash, never seen him, kind) is a clue; and it has one answer that clicks.`;

const DIFFICULTY_GUIDE_V7: Record<Difficulty, string> = {
  easy: 'MEDIUM: see below.',
  medium: DIFFICULTY_GUIDE_V6.medium + ' Clever reasoning puzzles (no plot twist) fit here.',
  hard: 'HARD: about 30-40 questions, like the two examples: a story with a plot twist that must be figured out. A central twist plus two or three linked facts, often a past event and a present trigger, with a turning point mid-game. Exactly one story fits once all the clues are used.',
};

const NOT_HARD = [
  'A man with one umbrella at home and one at work still gets soaked: both ended up at home.',
];

const OVERUSED_V7 = OVERUSED_V6;

const v7: PromptVersion = {
  id: 'v7',
  summary: 'v6 plus a second anchor (the blind wife); hard means a story-like plot twist with one answer; rules out rival explanations; unambiguous wording; believable consequences; no niche systems.',
  system: (theme, avoid, opts = {}) => {
    const difficulty = opts.difficulty === 'hard' ? 'hard' : 'medium';
    const avoidTypes = opts.avoidTwistTypes?.length
      ? `\n- Recent puzzles already used these twist types; choose a different one: ${opts.avoidTwistTypes.join(', ')}.`
      : '';
    return `You write the puzzle for a daily brain-teaser game, played by two people solving together: the same exercise every day (work out what story fits this strange scenario), with a different feel each day. The standard is a daily game good enough for the New York Times.

Lateral thinking puzzles (also called "situation puzzles"): players see a short, strange scenario and ask yes/no questions until they can tell the whole story behind it.

THE STANDARD TO MATCH (players rated these the best so far; do not reuse them):
${BRIDGE_EXAMPLE}

${BLIND_WIFE_EXAMPLE}

TOO EASY for this game, even on a medium day (players solved these in a handful of questions):
${TOO_EASY.map(t => `- ${t}`).join('\n')}

NOT HARD (fine as a medium now and then, but a pure reasoning or bookkeeping puzzle is never a hard): ${NOT_HARD.join(' ')}

THEME: ${SHARED_THEMES[theme]}
Players see only the genre ("${theme}") as a hint before they start, never a subject or difficulty. The puzzle must clearly belong to that genre, and knowing the genre must not point to the twist. On crime and dark horror days the twist must be a story (people, a past, a reason), not one fact of reasoning such as which way the sun sets: those play as easy.
${DIFFICULTY_GUIDE_V7[difficulty]}
${opts.tone ? TONE_GUIDE[opts.tone] : ''}

TWIST TYPES (label your puzzle with one; aim for the less common ones):
${Object.entries(TWIST_TYPES).map(([k, v]) => `- ${k}: ${v}`).join('\n')}

HOW TO WRITE ONE
1. Brainstorm three different stories with three different twist types. Keep the one that is hardest to guess yet makes complete sense once known.
2. Write the scenario: one or two sentences, every word literally true. Plant one clue for EVERY hidden fact, as the bridge example does, so a sharp pair can reason their way there. A fact with no clue is unfair; a clue that gives the answer away is too easy.
3. Reaction check: if anyone in the scenario reacts or works something out (calls the police, goes pale, sends help), the scenario must show what they noticed. Nobody may know something the players can't trace.
4. Common-knowledge check: every fact must be something an average adult already knows exists and how it works. No obscure jobs, rules, services or systems (pension paperwork is too niche; life insurance is fine).
5. Always-true check: no fact that is only sometimes, seasonally or locally true (hunting seasons, regional laws, a particular country's customs).
6. Plausibility check: people act sensibly given what they know. Nobody makes an unlikely mistake unless a detail in the scenario explains it.
7. One-answer check: list the other stories that would also fit the scenario. For each, add or sharpen a detail that rules it out, or rewrite. Hard is not the same as open-ended: a pair who reasons well should land on YOUR story, not a different one that fits as well. If a key fact is an intention (murder versus accident, guilt, revenge), a detail must point to it.
8. Wording check: read each phrase the way a literal-minded player would. Directions, places and times must have only one reading (an "east-coast beach" can face west; a "closed" coffin can mean several things). If a clue depends on a phrase, make it exact.
9. Consequence check: every outcome must be one that really happens. People get fired, arrested or punished only for things that would really get them fired, arrested or punished.
10. Difficulty check: compare with the "too easy" and "not hard" lists. If a pair would get it in under 15 questions, make it deeper or pick another story.

LIMITS
- Scenario: 1-2 sentences, at most 45 words. Every detail must matter. No names, no dates, no decoration.
- Twist: the central twist in at most 15 words.
- Solution: the full story in at most 4 short sentences, each fact following from the last. Settle the obvious follow-up questions players will ask (was it on purpose? was anyone buried alive? how did the finder not know sooner?) so the host never has to guess.
- No lies: the scenario may mislead by what it leaves out, never by stating something false.
- Not a version of a famous puzzle. In particular, none of these: ${CLASSICS.join('; ')}.
- Avoid these overused idea families: ${OVERUSED_V7.join('; ')}.${avoidTypes}${avoidBlock(avoid)}

Return ONLY valid JSON, no markdown fences, no explanation, with the fields in this order:
{"ideas": ["three one-line stories, each with its twist type"], "twistType": "one of the twist types above", "difficulty": "${difficulty}", "twist": "the central twist, at most 15 words", "facts": ["supporting facts"], "clues": ["for each fact, the scenario detail that points to it"], "scenario": "...", "solution": "..."}`;
  },
  user: (theme, seed, opts = {}) =>
    `Create one ${opts.difficulty === 'hard' ? 'hard' : 'medium'} ${theme} lateral thinking puzzle${seed ? `. For variety, consider a setting like ${seed}, but drop it if a better idea comes from elsewhere` : ''}. Return ONLY the JSON object.`,
};

// ---------------------------------------------------------------------------

// Added to every version, so a puzzle always tells players what to work out
// (Justin, Dec 31). parsePuzzle() in puzzle-gen.ts joins it to the scenario.
const QUESTION_RULE = `ONE MORE FIELD: add "question" to the JSON, right after "scenario". It is the short open question players see straight after the scenario, telling them what to work out.
- Start with Why, What, How or Who, at most 8 words, for example "Why?", "What happened?", "How did she know?". It must not be answerable with yes or no.
- It must fit this scenario: ask about the strangest thing in it.
- It must give nothing away: no new facts, no hint at the twist, nothing that isn't already in the scenario. If in doubt, use "Why?" or "What happened?".
- Keep the question out of "scenario" itself. It doesn't count toward the scenario's word limit.`;

const withQuestionRule = (v: PromptVersion): PromptVersion => ({
  ...v,
  system: (theme, avoid, opts) => `${v.system(theme, avoid, opts)}\n\n${QUESTION_RULE}`,
});

export const PROMPT_VERSIONS: Record<string, PromptVersion> = Object.fromEntries(
  [v1, v2, v3, v4, v5, v6, v7].map(v => [v.id, withQuestionRule(v)]),
);

export const DEFAULT_PROMPT_VERSION = 'v3';

export function getPromptVersion(id?: string): PromptVersion {
  const wanted = id ?? process.env.PUZZLE_PROMPT_VERSION ?? DEFAULT_PROMPT_VERSION;
  return PROMPT_VERSIONS[wanted] ?? PROMPT_VERSIONS[DEFAULT_PROMPT_VERSION];
}
