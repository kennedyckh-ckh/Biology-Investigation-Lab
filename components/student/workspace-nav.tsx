import type { PartInfo } from "./types";
import { partIcon, WorkspaceIcon, type IconName } from "@/components/workspace-icon";

export type StudentTab = number | "class" | "qa" | "ai-guide" | "ai-declare";
type Tab = StudentTab;
export interface AiTabs { guideVisible: boolean; declarationVisible: boolean }

export function visibleStudentTab(parts: PartInfo[], selected: Tab, ai?: AiTabs): Tab {
  const fallback = parts[0]?.part ?? "class";
  // The Q&A wall comes after Part 3, so it exists only once Part 3 is visible to students.
  if (selected === "qa") return parts.some((p) => p.part === 3) ? "qa" : fallback;
  // The responsible-AI pages exist only while the teacher shows them.
  if (selected === "ai-guide") return ai?.guideVisible ? "ai-guide" : fallback;
  if (selected === "ai-declare") return ai?.declarationVisible ? "ai-declare" : fallback;
  return selected === "class" || parts.some((p) => p.part === selected) ? selected : fallback;
}

function NavButton({ active, onClick, icon, children }: { active: boolean; onClick: () => void; icon: IconName; children: React.ReactNode }) {
  return (
    <button type="button" aria-current={active ? "page" : undefined} onClick={onClick} className={`flex shrink-0 items-center gap-1.5 whitespace-nowrap border-b-2 px-2.5 py-3 text-sm font-semibold sm:px-4 ${active ? "border-blue-700 bg-blue-50 text-blue-900" : "border-transparent text-slate-600 hover:bg-blue-50 hover:text-blue-900"}`}>
      <WorkspaceIcon name={icon} className="h-3.5 w-3.5" />{children}
    </button>
  );
}

export function WorkspaceNav({ parts, tab, onTab, showQa = false, ai }: { parts: PartInfo[]; tab: Tab; onTab: (tab: Tab) => void; showQa?: boolean; ai?: AiTabs }) {
  return <nav className="border-b border-blue-200 bg-white" aria-label="Parts">
    <div className="mx-auto flex max-w-7xl gap-1 overflow-x-auto px-4 sm:px-6">
      {ai?.guideVisible && <NavButton active={tab === "ai-guide"} onClick={() => onTab("ai-guide")} icon="spark">Using AI responsibly</NavButton>}
      {parts.map((p) => (
        <button key={p.part} type="button" aria-current={tab === p.part ? "page" : undefined} onClick={() => onTab(p.part)} className={`flex shrink-0 items-center gap-1.5 whitespace-nowrap border-b-2 px-2.5 py-3 text-sm font-semibold sm:px-4 ${tab === p.part ? "border-blue-700 bg-blue-50 text-blue-900" : "border-transparent text-slate-600 hover:bg-blue-50 hover:text-blue-900"}`}>
          <WorkspaceIcon name={p.locked ? "lock" : partIcon(p.part)} className="h-3.5 w-3.5" />
          {p.submission?.status === "submitted" && <span aria-label="Submitted">✓</span>}
          Part {p.part}
          <span className="ml-1 hidden font-normal sm:inline">· {p.title.replace(/^Part\s\d+:\s*/i, "")}</span>
        </button>
      ))}
      {showQa && parts.some((p) => p.part === 3) && <NavButton active={tab === "qa"} onClick={() => onTab("qa")} icon="question">Q&amp;A wall</NavButton>}
      <NavButton active={tab === "class"} onClick={() => onTab("class")} icon="board">Class board</NavButton>
      {ai?.declarationVisible && <NavButton active={tab === "ai-declare"} onClick={() => onTab("ai-declare")} icon="task">AI-use declaration</NavButton>}
    </div>
  </nav>;
}
