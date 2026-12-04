/*
 * Responsible AI use: the student guidance page and the AI-use declaration.
 * Both pages are optional per session and stay hidden from students until the teacher shows them.
 */
import { route, forbidden } from "../router";
import { all, num, audit } from "../db";
import { requireStudent, ownSession, ownSetupSession, mustBeActive } from "../authz";
import { aiPolicyFor, saveAiPolicy, declarationFor, saveDeclaration, DEFAULT_AI_GUIDE, DEFAULT_DECLARATION, AI_LIMITS } from "../ai-policy";

/* ---------- Teacher ---------- */

route("GET", "/teacher/sessions/:id/ai-policy", (ctx) => {
  const s = ownSetupSession(ctx, ctx.params.id);
  return { ...aiPolicyFor(num(s.id)), defaults: { guideText: DEFAULT_AI_GUIDE, declaration: DEFAULT_DECLARATION }, limits: AI_LIMITS };
});

route("PUT", "/teacher/sessions/:id/ai-policy", (ctx) => {
  const s = ownSetupSession(ctx, ctx.params.id);
  mustBeActive(s);
  const policy = saveAiPolicy(num(s.id), ctx.body || {});
  audit("staff", ctx.auth.staff!.id, "ai_policy.update", `session:${num(s.id)}:${Object.keys(ctx.body || {}).join(",")}`);
  return policy;
});

route("GET", "/teacher/sessions/:id/ai-declarations", (ctx) => {
  const s = ownSession(ctx, ctx.params.id);
  const sid = num(s.id);
  const rows = all(
    `SELECT st.id, st.name, st.class, st.class_no, g.name AS group_name, d.choices_json, d.tools, d.details, d.updated_at
       FROM students st LEFT JOIN groups g ON g.id=st.group_id
       LEFT JOIN ai_declarations d ON d.student_id=st.id AND d.session_id=st.session_id
      WHERE st.session_id=? AND st.placeholder=0
      ORDER BY st.class, CAST(st.class_no AS INTEGER), st.name`,
    sid
  );
  return {
    students: rows.map((r) => ({
      id: num(r.id),
      name: String(r.name),
      class: String(r.class),
      classNo: String(r.class_no),
      groupName: r.group_name == null ? "" : String(r.group_name),
      declaration: r.choices_json == null ? null : { choices: JSON.parse(String(r.choices_json)) as string[], tools: String(r.tools), details: String(r.details), updatedAt: num(r.updated_at) },
    })),
  };
});

/* ---------- Student ---------- */

route("GET", "/student/ai-guide", (ctx) => {
  const sc = requireStudent(ctx, { allowArchived: true });
  const p = aiPolicyFor(num(sc.session.id));
  if (!p.guideVisible) throw forbidden("Your teacher has not shared the AI guidance yet.", "ai_guide_hidden");
  return { text: p.guideText };
});

route("GET", "/student/ai-declaration", (ctx) => {
  const sc = requireStudent(ctx, { allowArchived: true });
  const sid = num(sc.session.id);
  const p = aiPolicyFor(sid);
  if (!p.declarationVisible) throw forbidden("Your teacher has not opened the AI-use declaration yet.", "ai_declaration_hidden");
  return { config: p.declaration, declaration: declarationFor(sid, num(sc.student.id)), limits: AI_LIMITS, archived: sc.session.status !== "active" };
});

route("PUT", "/student/ai-declaration", (ctx) => {
  const sc = requireStudent(ctx);
  const sid = num(sc.session.id);
  if (!aiPolicyFor(sid).declarationVisible) throw forbidden("Your teacher has not opened the AI-use declaration yet.", "ai_declaration_hidden");
  const declaration = saveDeclaration(sid, num(sc.student.id), ctx.body || {});
  return { declaration };
});
