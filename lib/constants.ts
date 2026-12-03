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
export const PEER_REACTIONS = [{key:"like",emoji:"⭐",label:"Star"},{key:"heart",emoji:"❤️",label:"Heart"},{key:"question",emoji:"❓",label:"Question"},{key:"thumb",emoji:"👍",label:"Thumbs up"},{key:"idea",emoji:"💡",label:"Interesting"},{key:"clap",emoji:"👏",label:"Applause"}] as const;
export type PeerReaction = (typeof PEER_REACTIONS)[number]["key"];
export interface InstructionFile { name: string; size: number; url: string; previewUrl: string | null }
export interface InstructionBlock { id: string; title: string; text: string; webLink: string; questions: string[]; attachment?: InstructionFile | null; pdf?: InstructionFile | null }
export interface DesignTagHint { tag: string; hint: string }
export interface CritiquePrompt { key: string; label: string; enabled: boolean }

export const PART_TITLES: Record<number, string> = {
  1: "Part 1: Designing the Investigation",
  2: "Part 2: Enacting the Investigation",
  3: "Part 3: Reflecting on the Investigation",
};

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
  taskQuestionCount: 20,
  entryTagMax: 60,
  entryTagCount: 30,
  designHintMax: 500,
  passwordMin: 12,
  passwordMax: 200,
};

export const ONLINE_WINDOW_MS = 15000;
