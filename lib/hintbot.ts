/*
 * Hint chatbot for the part-level "ask for a nudge" panel.
 *
 * The teacher uploads a PDF (their answer key or notes). This bot retrieves the passages that best match the
 * student's question, then replies with a Socratic prompt that points at the relevant idea WITHOUT stating,
 * quoting or paraphrasing the answer. It is deliberately deterministic: no model is called, so it cannot leak
 * an answer it was not given and it works without any API key.
 */
import { pdfPassages } from "./pdf-text";

export interface Passage {
  heading: string;
  body: string;
}

const STOP = new Set(
  "about above after again against answer answers because been before being below between both cannot could does doing down during each from further have having here into itself just more most other over same should some such than that their them then there these they this those through under until very want were what when where which while will with would your yours please help tell give show explain why how the and for are can you our its it's not but all any get use used using".split(" ")
);

function terms(text: string): string[] {
  return Array.from(
    new Set(
      text
        .toLowerCase()
        .replace(/[^a-z0-9\s-]/g, " ")
        .split(/\s+/)
        .filter((w) => w.length > 3 && !STOP.has(w))
    )
  );
}

export function passagesFromText(text: string): Passage[] {
  return pdfPassages(text);
}

/** Ranks passages by how many of the question's terms they contain (heading matches count double). */
export function rankPassages(question: string, passages: Passage[], limit = 2): Passage[] {
  const words = terms(question);
  if (!words.length) return [];
  return passages
    .map((p) => {
      const head = p.heading.toLowerCase();
      const body = p.body.toLowerCase();
      const score = words.reduce((n, w) => n + (head.includes(w) ? 2 : 0) + (body.includes(w) ? 1 : 0), 0);
      return { p, score };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((x) => x.p);
}

function hash(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return Math.abs(h);
}

const GENERIC = [
  "I can't give you the answer, but I can help you find it. What is the one thing your investigation is trying to find out, and what evidence would count as a fair test?",
  "Good questions are often about the gap between a claim and the evidence. What have you actually observed so far, and what are you assuming?",
  "Before I nudge you: what do you already think the answer is, and what made you think that? Check your plan against the notes, then tell me which part still feels uncertain.",
  "Try this: say your claim in one sentence, then list the evidence for it and one thing that could make it wrong. Which of those is weakest right now?",
  "I won't hand you the answer. Re-read the section that covers your question and look for the variables, the control and the evidence. What changes, what stays the same, and what will you measure?",
];

const FOLLOW_UPS = [
  "Which part of that section matches your setup, and which part does not?",
  "What would you expect to see if that idea were true?",
  "Can you rewrite your question so it can be answered by a measurement?",
  "What is one thing you would change if you repeated the investigation?",
  "How would you explain that to a classmate in one sentence?",
];

/**
 * Builds a non-answer reply. `passages` come from the teacher's PDF; the reply only names the relevant
 * section and asks the student to reason, so the answer itself is never revealed.
 */
export function nudgeReply(question: string, passages: Passage[]): string {
  const q = question.trim();
  const best = rankPassages(q, passages, 2);
  const seed = hash(q.toLowerCase());
  const opener = GENERIC[seed % GENERIC.length];
  if (!best.length) return opener;

  const topics = best
    .map((p) => p.heading.replace(/\s+/g, " ").trim())
    .filter((h) => h && h.length <= 70 && h !== "Overview");
  const focus = topics.length ? `Take another look at the part about “${topics[0]}” in the reference notes.` : "Take another look at the reference notes for this part.";
  const follow = FOLLOW_UPS[seed % FOLLOW_UPS.length];
  return `${opener}\n\n${focus} ${follow}`;
}
