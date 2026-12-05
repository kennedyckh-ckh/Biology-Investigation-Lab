// Shared between server and client.
export const TAGS = [
  "Hypothesis",
  "Aim",
  "Independent variable",
  "Dependent variable",
  "Control variable",
  "Assumption",
  "Control",
  "Observation",
  "Reasoning",
  "Evidence",
  "Limitation",
  "Improvement",
] as const;
export type Tag = (typeof TAGS)[number];
export type PeerReaction = "like" | "heart";
export interface InstructionFile { name: string; size: number; url: string; previewUrl: string | null }
export type QuestionType = "text" | "short" | "mc" | "checkbox" | "tf";

/** A guiding question. "text" is a discussion prompt; the other formats collect an answer students can submit. */
export interface GuidingQuestion {
  text: string;
  type: QuestionType;
  /** Choices for multiple-choice and checkbox questions. */
  options?: string[];
  /** Indexes of the correct choices. Used for immediate auto-marking of mc, checkbox and tf. */
  correct?: number[];
  /** Stable identifier so a student's answer and a per-question hint bot survive editing. */
  qid?: string;
  /** Server-computed key (not stored). */
  key?: string;
}

export const GRADED_TYPES: QuestionType[] = ["mc", "checkbox", "tf"];

/** True when the answer is collected and can be marked automatically if the teacher supplies a key. */
export function isAnswerable(type: QuestionType): boolean {
  return type !== "text";
}
export function isGraded(type: QuestionType): boolean {
  return GRADED_TYPES.includes(type);
}
export function choicesOf(q: GuidingQuestion): string[] {
  if (q.type === "tf") return ["True", "False"];
  return q.options ?? [];
}

export interface InstructionBlock { id: string; title: string; text: string; webLink: string; questions: GuidingQuestion[]; attachment?: InstructionFile | null; pdf?: InstructionFile | null }
export interface DesignTagHint { tag: string; hint: string }
export interface CritiquePrompt { key: string; label: string; enabled: boolean }

export const PART_TITLES: Record<number, string> = {
  1: "Part 1: Designing the Investigation",
  2: "Part 2: Enacting the Investigation",
  3: "Part 3: Reflecting on the Investigation",
};

export const PART_SHORT_TITLES: Record<number, string> = {
  1: "Designing the Investigation",
  2: "Enacting the Investigation",
  3: "Reflecting on the Investigation",
};

/** The title a part shows when the teacher has not renamed it. */
export function partTitle(part: number, custom?: unknown): string {
  const title = typeof custom === "string" ? custom.trim() : "";
  return title || PART_TITLES[part] || `Part ${part}`;
}

export const QUESTION_TYPES: { value: QuestionType; label: string }[] = [
  { value: "text", label: "Discussion (no answer box)" },
  { value: "short", label: "Short answer" },
  { value: "mc", label: "Multiple choice (one)" },
  { value: "checkbox", label: "Checkboxes (one or more)" },
  { value: "tf", label: "True / False" },
];

export const MAX_QUESTION_OPTIONS = 8;
export const OPTION_MAX = 200;

/** Accepts questions stored by earlier versions (plain strings) and normalises them. */
export function normaliseQuestion(raw: unknown): GuidingQuestion {
  if (typeof raw === "string") return { text: raw, type: "text" };
  const q = (raw ?? {}) as { text?: unknown; type?: unknown; options?: unknown; correct?: unknown; qid?: unknown };
  const type: QuestionType = q.type === "mc" || q.type === "checkbox" || q.type === "tf" || q.type === "short" ? q.type : "text";
  const withChoices = type === "mc" || type === "checkbox";
  const options = withChoices && Array.isArray(q.options)
    ? q.options.map((o) => String(o)).filter((o) => o.trim()).slice(0, MAX_QUESTION_OPTIONS)
    : [];
  const correct = Array.isArray(q.correct)
    ? (q.correct as unknown[]).map((n) => Number(n)).filter((n) => Number.isInteger(n) && n >= 0 && n < (type === "tf" ? 2 : options.length))
    : [];
  const qid = typeof q.qid === "string" && /^[A-Za-z0-9-]{4,64}$/.test(q.qid) ? q.qid : undefined;
  return {
    text: String(q.text ?? ""),
    type,
    ...(withChoices ? { options } : {}),
    ...(isGraded(type) && correct.length ? { correct } : {}),
    ...(qid ? { qid } : {}),
  };
}

export const DEFAULT_CRITIQUE_PROMPTS = [
  { key: "alt_explanation", label: "Propose an alternative explanation", enabled: true },
  { key: "confounding", label: "Identify a confounding variable", enabled: true },
  { key: "clarify", label: "Ask a clarifying question", enabled: true },
  { key: "evidence_gap", label: "Point out a gap between the evidence and the claim", enabled: false },
  { key: "improve", label: "Suggest an improvement to the method", enabled: false },
];

export type PartVisibility = "hidden" | "visible" | "open";

export const LIMITS = {
  bodyMax: 4000, // formatting tags count towards this
  qaMax: 500,
  qaReplyMax: 1000,
  qaPerMinute: 5,
  emailMax: 120,
  timerMaxMinutes: 600,
  imageMaxBytes: 3 * 1024 * 1024,
  tableMaxRows: 30,
  tableMaxCols: 8,
  cellMax: 80,
  nameMax: 60,
  classMax: 20,
  critiqueMax: 1000,
  critiqueLabelMax: 120,
  critiquePromptCount: 20,
  instructionFileBytes: 500_000_000,
  instructionBlockCount: 12,
  instructionTitleMax: 120,
  instructionTextMax: 5000,
  guidingQuestionMax: 500,
  questionOptionCount: MAX_QUESTION_OPTIONS,
  taskQuestionCount: 20,
  chatMessageMax: 600,
  chatPerMinute: 10,
  botNameMax: 40,
  shortAnswerMax: 1500,
  questionHintCount: 20,
  entryTagMax: 60,
  entryTagCount: 30,
  designHintMax: 500,
  passwordMin: 12,
  passwordMax: 200,
};

export const ONLINE_WINDOW_MS = 15000;
