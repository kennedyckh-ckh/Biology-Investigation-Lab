import type { TableData } from "@/components/ui";
import type { CritiquePrompt, DesignTagHint, InstructionBlock, InstructionFile } from "@/lib/constants";

export interface PartCfg {
  part: number;
  instructions: string;
  instructionBlocks: InstructionBlock[];
  webLink: string;
  attachment: InstructionFile | null;
  diagram: InstructionFile | null;
  tagHints: DesignTagHint[];
  tagHintsVisible: boolean;
  visibility: "hidden" | "visible" | "open";
  questions: { id: number; text: string }[];
  entryTags: string[];
  critiquePrompts: CritiquePrompt[];
}
export interface SessionDetail {
  id: number;
  title: string;
  joinCode: string;
  status: "active" | "archived";
  anonymiseSharing: boolean;
  groupSubmissionEnabled: boolean;
  enabledReactions: import("@/lib/constants").PeerReaction[];
  groupSubmissionEnabled: boolean;
  enabledReactions: import("@/lib/constants").PeerReaction[];
  critiquePrompts: { key: string; label: string; enabled: boolean }[];
  entryTags: string[];
  designTagHints: DesignTagHint[];
  designHintsVisible: boolean;
  aiCriteria: string;
  pedagogyNotes: string;
  source: { templateId: number; title: string; importedVersion: number; currentVersion: number | null } | null;
  parts: PartCfg[];
  groups: { id: number; name: string; pin: string; seatCap: number | null; members: number; students: RosterStudent[] }[];
  unassigned: RosterStudent[];
}
export interface RosterStudent { id: number; name: string; class: string; classNo: string; joined: boolean; entries: number; groupId: number }
export interface TEntry {
  id: number;
  part: number;
  groupId: number;
  groupName: string;
  author: { name: string; class: string; classNo: string };
  tag: string | null;
  body: string;
  hasImage: boolean;
  table: TableData | null;
  createdAt: number;
  updatedAt: number;
  shared: boolean;
}
export interface StatusResp {
  status: string;
  serverTime: number;
  timers: { part: number; timer: { startedAt: number; endsAt: number; enforce: boolean; expired?: boolean } | null }[];
  designHintsVisible: boolean;
  designHintCount: number;
  hints: { part: number; visible: boolean; count: number }[];
  unassignedCount: number;
  parts: { part: number; title: string; visibility: "hidden" | "visible" | "open" }[];
  groups: {
    id: number;
    name: string;
    members: { id: number; name: string; class: string; classNo: string; online: boolean; individualSubmissions: { part: number; revision: number; status: "draft" | "submitted" | "revising" }[] }[];
    parts: { part: number; submission: { status: "draft" | "submitted" | "revising"; revision: number; submittedAt: number | null }; entryCount: number; editing: number }[];
  }[];
  summary: { part: number; activeGroups: number; submitted: number; missing: string[] }[];
  recovery: { id: number; name: string; class: string; classNo: string; group: string; createdAt: number }[];
  overrides: { part: number; reason: string; at: number; missing: { name: string }[] }[];
}
