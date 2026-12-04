import type { TableData } from "@/components/ui";
import type { DesignTagHint, InstructionBlock, InstructionFile } from "@/lib/constants";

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
  questions?: { id: number; text: string }[];
  entryTags?: string[];
  submission?: Submission;
  individualSubmission?: Submission;
  entryCount?: number;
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
  expired?: boolean;
  notStarted?: boolean;
  startedCount?: number;
  expiredCount?: number;
}
export interface StateResp {
  unassigned?: boolean;
  student: { id: number; name: string; class: string; classNo: string; email?: string };
  session: { title: string; archived: boolean };
  group: { id: number; name: string; members: { id: number; name: string; class: string; classNo: string; me: boolean; online: boolean }[] };
  parts: PartInfo[];
  entryTags: string[];
  /** Optional responsible-AI pages the teacher has chosen to show. */
  ai?: { guideVisible: boolean; declarationVisible: boolean };
  serverTime: number;
}
export type SaveStatus = "idle" | "unsaved" | "saving" | "saved" | "error";
