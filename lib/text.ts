/* Shared by server and client. Formatting is stored as simple tags such as [b]…[/b] (see components/rich-text.tsx). */
const TAG_RE = /\[(\/?)(b|i|u|small|large|xl)\]/g;

/** Removes formatting tags so exports, spreadsheets and AI prompts see plain text. List markers stay as typed. */
export function plainText(text: string): string {
  return text.replace(TAG_RE, "");
}

/** Lower-case, tag-free, single-spaced text used to compare pasted snippets with the final entry. */
export function normalise(text: string): string {
  return plainText(text).replace(/\s+/g, " ").trim().toLowerCase();
}
