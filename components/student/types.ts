import type { TableData } from "@/components/ui";
import type { DesignTagHint, GuidingQuestion, InstructionBlock, InstructionFile } from "@/lib/constants";

export interface Entry {
  id: number;
  part: number;
  studentId: number;
  author: { name: string; class: string; classNo: string };
  tag: string | null;
  body: string;
  hasImage: boolean;
  table: TableData | null;
  createdAt: number;
  updatedAt: number;
  mine?: boolean;
}
export interface Submission {
  status: "draft" | "submitted" | "revising";
  revision: number;
  submittedAt: number | null;
}
export interface PartInfo {
  part: number;
  title: string;
  locked: boolean;
  instructions?: string;
  instructionBlocks?: InstructionBlock[];
  webLink?: string;
  attachment?: InstructionFile | null;
  diagram?: InstructionFile | null;
  designTagHints?: DesignTagHint[];
  questions?: (GuidingQuestion & { id: number; key: string })[];
  questionHintKeys?: string[];
  /** The teacher's name for this part's hint helper. */
  hintChatName?: string;
  entryTags?: string[];
  /** "individual": each student writes and sees only their own entries in this part. */
  entryMode?: "group" | "individual";
  /** False when the teacher wants this part to collect only answers to the guiding questions. */
  entriesEnabled?: boolean;
  stageSettingsEnabled?: boolean;
  /** True when the teacher has turned on the PDF-based hint helper for this part. */
  hintChat?: boolean;
  submission?: Submission;
  individualSubmission?: Submission;
  answerSubmission?: Submission;
  entryCount?: number;
  /** A student-started timer has not been started yet: show the timer, not the instructions or questions. */
  awaitingStart?: boolean;
  /** Optional time limit the teacher set for this part. */
  timer?: StudentTimer | null;
}
/** "class": started by the teacher for everyone. "student": each student presses Start for their own countdown. */
export interface StudentTimer {
  mode?: "class" | "student";
  durationMs?: number;
  startedAt: number;
  endsAt: number;
  enforce: boolean;
  /** Teacher allows submitting after an enforced timer reaches zero. */
  allowSubmitAfter?: boolean;
  expired?: boolean;
  notStarted?: boolean;
  startedCount?: number;
  expiredCount?: number;
  /** The teacher reopened this student's part after their time ran out. */
  unlocked?: boolean;
}
export interface StateResp {
  unassigned?: boolean;
  student: { id: number; name: string; class: string; classNo: string; email?: string };
  session: { title: string; archived: boolean; resultsVisible?: boolean };
  group: { id: number; name: string; members: { id: number; name: string; class: string; classNo: string; me: boolean; online: boolean }[] };
  parts: PartInfo[];
  entryTags: string[];
  /** Optional responsible-AI pages the teacher has chosen to show. */
  ai?: { guideVisible: boolean; declarationVisible: boolean };
  serverTime: number;
}
export type SaveStatus = "idle" | "unsaved" | "saving" | "saved" | "error";
