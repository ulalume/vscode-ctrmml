interface TextEdit {
  range: { start: { line: number; character: number }; end: { line: number; character: number } };
  new_text: string;
}

/** The text after edits that do not overlap, each a place in the text before them. */
export function applyEdits(text: string, edits: TextEdit[]): string {
  const starts = [0];
  for (let at = 0; (at = text.indexOf("\n", at) + 1) > 0; ) starts.push(at);
  const offset = ({ line, character }: TextEdit["range"]["start"]) =>
    line < starts.length ? starts[line] + character : text.length;
  return edits
    .map(({ range, new_text }) => ({
      start: offset(range.start),
      end: offset(range.end),
      new_text,
    }))
    .sort((a, b) => b.start - a.start)
    .reduce(
      (after, { start, end, new_text }) => after.slice(0, start) + new_text + after.slice(end),
      text
    );
}
