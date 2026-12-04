import { get, run, now, num } from "./db";
import { bad } from "./router";

/*
 * Responsible AI use, per session:
 *  - a guidance page for students (teacher-edited text, hidden until the teacher shows it)
 *  - an AI-use declaration page with teacher-customisable options (hidden until the teacher shows it)
 */

export const AI_LIMITS = {
  guideMax: 8000,
  introMax: 1500,
  optionMax: 160,
  optionCount: 12,
  toolsMax: 200,
  detailsMax: 2000,
};

/** Draft guidance for teachers to edit. Uses the same simple formatting tags as part instructions. */
export const DEFAULT_AI_GUIDE = `[b]Using AI responsibly in this investigation[/b]
Your teacher will tell you whether and how AI tools (such as chatbots) may be used. These are draft guidelines; follow your teacher's version.

[b]Do[/b]
- Do your own thinking first. Write your own hypothesis, plan and explanation before asking an AI anything.
- Use AI as a tutor, not a writer: ask it to explain a concept, check your understanding or suggest what you might have missed.
- Check everything an AI tells you against your textbook, your teacher or your own data. AI can sound confident and still be wrong.
- Keep your own data real. Results, measurements and observations must come from your group's investigation.
- Say when you used AI and how, using the AI-use declaration if your teacher has opened it.
- Protect privacy. Don't put your name, classmates' names, photos of people or other personal details into an AI tool.

[b]Don't[/b]
- Don't paste the task questions into an AI and copy its answer into your entry.
- Don't use AI to invent, change or "tidy up" data you did not collect.
- Don't present AI-written text as your own words.
- Don't rely on AI for safety decisions in practical work. Ask your teacher.

[b]Good questions to ask an AI[/b]
- "Can you explain what a controlled variable is, with an example that is not about my experiment?"
- "What are common sources of error when measuring the rate of a reaction?"
- "Here is my explanation. What parts are unclear?" (after you have written it yourself)

[b]Remember[/b]
Your teacher wants to see [i]your[/i] reasoning. If you are unsure whether a use of AI is allowed, ask before you use it.`;

export interface DeclarationConfig {
  intro: string;
  options: string[];
  /** Ask which AI tools were used. */
  askTools: boolean;
  /** Ask the student to describe how they used AI. */
  askDetails: boolean;
}

export const DEFAULT_DECLARATION: DeclarationConfig = {
  intro: "Tell your teacher honestly whether and how you used AI tools in this investigation. Choose every option that applies. Being open about AI use is part of doing science with integrity.",
  options: [
    "I did not use any AI tools.",
    "I used AI to understand background concepts or terms.",
    "I used AI to brainstorm ideas, which I then developed myself.",
    "I used AI to help plan or improve my investigation design.",
    "I used AI to help analyse or present my data (for example, graphs or calculations).",
    "I used AI to check grammar, spelling or clarity of my own writing.",
    "I used AI to generate some text that I included, and I have marked or explained it.",
  ],
  askTools: true,
  askDetails: true,
};

export interface AiPolicy {
  guideVisible: boolean;
  guideText: string;
  /** true when the teacher has not edited the guidance yet, so the draft is shown. */
  guideIsDraft: boolean;
  declarationVisible: boolean;
  declaration: DeclarationConfig;
}

export function aiPolicyFor(sessionId: number): AiPolicy {
  const r = get("SELECT * FROM ai_policy WHERE session_id=?", sessionId);
  const guideText = r?.guide_text == null ? DEFAULT_AI_GUIDE : String(r.guide_text);
  let declaration = DEFAULT_DECLARATION;
  if (r?.declaration_json != null) {
    try {
      declaration = { ...DEFAULT_DECLARATION, ...(JSON.parse(String(r.declaration_json)) as Partial<DeclarationConfig>) };
    } catch {
      /* keep defaults */
    }
  }
  return {
    guideVisible: !!num(r?.guide_visible ?? 0),
    guideText,
    guideIsDraft: r?.guide_text == null,
    declarationVisible: !!num(r?.declaration_visible ?? 0),
    declaration,
  };
}

function ensureRow(sessionId: number) {
  run("INSERT OR IGNORE INTO ai_policy(session_id) VALUES(?)", sessionId);
}

/** Validates and saves whichever fields are present in the request body. */
export function saveAiPolicy(sessionId: number, b: Record<string, unknown>) {
  ensureRow(sessionId);
  if ("guideVisible" in b) {
    if (typeof b.guideVisible !== "boolean") throw bad("Choose whether to show the AI guidance page.");
    run("UPDATE ai_policy SET guide_visible=? WHERE session_id=?", b.guideVisible ? 1 : 0, sessionId);
  }
  if ("declarationVisible" in b) {
    if (typeof b.declarationVisible !== "boolean") throw bad("Choose whether to show the AI-use declaration page.");
    run("UPDATE ai_policy SET declaration_visible=? WHERE session_id=?", b.declarationVisible ? 1 : 0, sessionId);
  }
  if ("guideText" in b) {
    // null restores the draft guidance.
    if (b.guideText === null) run("UPDATE ai_policy SET guide_text=NULL WHERE session_id=?", sessionId);
    else {
      if (typeof b.guideText !== "string") throw bad("Guidance must be text.");
      if (b.guideText.length > AI_LIMITS.guideMax) throw bad(`Guidance is too long (max ${AI_LIMITS.guideMax} characters).`);
      run("UPDATE ai_policy SET guide_text=? WHERE session_id=?", b.guideText, sessionId);
    }
  }
  if ("declaration" in b) {
    if (b.declaration === null) run("UPDATE ai_policy SET declaration_json=NULL WHERE session_id=?", sessionId);
    else {
      const d = b.declaration as Partial<DeclarationConfig>;
      if (!d || typeof d !== "object") throw bad("Declaration settings are missing.");
      const intro = typeof d.intro === "string" ? d.intro.trim() : "";
      if (intro.length > AI_LIMITS.introMax) throw bad(`The introduction is too long (max ${AI_LIMITS.introMax} characters).`);
      if (!Array.isArray(d.options)) throw bad("Add at least one option.");
      const options = d.options.map((o) => (typeof o === "string" ? o.trim() : "")).filter(Boolean);
      if (!options.length) throw bad("Add at least one option.");
      if (options.length > AI_LIMITS.optionCount) throw bad(`Use at most ${AI_LIMITS.optionCount} options.`);
      if (options.some((o) => o.length > AI_LIMITS.optionMax)) throw bad(`Each option can be at most ${AI_LIMITS.optionMax} characters.`);
      if (new Set(options).size !== options.length) throw bad("Each option must be different.");
      const cfg: DeclarationConfig = { intro, options, askTools: d.askTools !== false, askDetails: d.askDetails !== false };
      run("UPDATE ai_policy SET declaration_json=? WHERE session_id=?", JSON.stringify(cfg), sessionId);
    }
  }
  return aiPolicyFor(sessionId);
}

export interface Declaration {
  choices: string[];
  tools: string;
  details: string;
  updatedAt: number;
}

export function declarationFor(sessionId: number, studentId: number): Declaration | null {
  const r = get("SELECT * FROM ai_declarations WHERE session_id=? AND student_id=?", sessionId, studentId);
  if (!r) return null;
  return { choices: JSON.parse(String(r.choices_json)) as string[], tools: String(r.tools), details: String(r.details), updatedAt: num(r.updated_at) };
}

export function saveDeclaration(sessionId: number, studentId: number, b: Record<string, unknown>): Declaration {
  const cfg = aiPolicyFor(sessionId).declaration;
  if (!Array.isArray(b.choices)) throw bad("Choose at least one option.");
  // Only the options the teacher currently offers are accepted.
  const choices = [...new Set(b.choices.filter((c): c is string => typeof c === "string" && cfg.options.includes(c)))];
  if (!choices.length) throw bad("Choose at least one option.", "no_choice");
  const tools = cfg.askTools && typeof b.tools === "string" ? b.tools.trim() : "";
  const details = cfg.askDetails && typeof b.details === "string" ? b.details.trim() : "";
  if (tools.length > AI_LIMITS.toolsMax) throw bad(`Tool names are too long (max ${AI_LIMITS.toolsMax} characters).`);
  if (details.length > AI_LIMITS.detailsMax) throw bad(`Your description is too long (max ${AI_LIMITS.detailsMax} characters).`);
  run(
    "INSERT INTO ai_declarations(session_id,student_id,choices_json,tools,details,updated_at) VALUES(?,?,?,?,?,?) ON CONFLICT(session_id,student_id) DO UPDATE SET choices_json=excluded.choices_json, tools=excluded.tools, details=excluded.details, updated_at=excluded.updated_at",
    sessionId, studentId, JSON.stringify(choices), tools, details, now()
  );
  return declarationFor(sessionId, studentId)!;
}

/** Copies the AI settings (not student declarations) when a session is copied. */
export function copyAiPolicy(fromSessionId: number, toSessionId: number) {
  const r = get("SELECT * FROM ai_policy WHERE session_id=?", fromSessionId);
  if (!r) return;
  run(
    "INSERT OR REPLACE INTO ai_policy(session_id,guide_visible,guide_text,declaration_visible,declaration_json) VALUES(?,?,?,?,?)",
    toSessionId, num(r.guide_visible), r.guide_text ?? null, num(r.declaration_visible), r.declaration_json ?? null
  );
}
