// `@` in My Day's add field: the project being typed and the projects that match it.

export interface ProjectChoice {
  id: string
  title: string
}

/** The `@…` being typed at `caret`: where its `@` is and the text after it. Null when there is none. */
export function atQuery(text: string, caret: number): { start: number; query: string } | null {
  const start = text.lastIndexOf('@', caret - 1)
  if (start < 0) return null
  // An `@` inside a word (an e-mail address) is text, and so is `@` followed by a space.
  if (start > 0 && !/\s/.test(text[start - 1]!)) return null
  const query = text.slice(start + 1, caret)
  if (query.startsWith(' ') || /[@\n]/.test(query)) return null
  return { start, query }
}

const isSubsequence = (needle: string, hay: string): boolean => {
  let i = 0
  for (const ch of hay) if (ch === needle[i]) i++
  return i === needle.length
}

/** How well `title` matches `query`: 0 prefix, 1 a word's prefix, 2 letters in order; null for none. */
function score(title: string, query: string): number | null {
  const t = title.toLowerCase()
  const q = query.toLowerCase().trim()
  if (q === '' || t.startsWith(q)) return 0
  if (t.split(/\s+/).some((w) => w.startsWith(q))) return 1
  if (isSubsequence(q.replace(/\s+/g, ''), t.replace(/\s+/g, ''))) return 2
  return null
}

/** The projects matching `query`, best first, ties in tree order; at most `limit`. */
export function matchProjects(
  projects: readonly ProjectChoice[],
  query: string,
  limit = 6,
): ProjectChoice[] {
  return projects
    .map((p, i) => ({ p, i, s: score(p.title, query) }))
    .filter((x): x is { p: ProjectChoice; i: number; s: number } => x.s !== null)
    .sort((a, b) => a.s - b.s || a.i - b.i)
    .slice(0, limit)
    .map((x) => x.p)
}

/** `text` without the `@…` from `start` to `caret`, and where the caret goes. */
export function stripAt(
  text: string,
  start: number,
  caret: number,
): { text: string; caret: number } {
  const before = text.slice(0, start)
  let after = text.slice(caret)
  if (before.endsWith(' ') && after.startsWith(' ')) after = after.slice(1)
  return { text: before + after, caret: start }
}
