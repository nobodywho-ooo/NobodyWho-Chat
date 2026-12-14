// The collapsed ThinkingBlock shows a four-line window onto the end of the
// reasoning, but the markdown renderer lays out every character it is handed.
// Handing it the whole reasoning on each streamed flush made every flush cost
// more than the last, so it gets only a tail instead.

// Text kept below the cut: several times what four lines hold in the widest
// chat column, so the window never runs short.
export const PREVIEW_TAIL_CHARS = 2000;

// A line indented this far opens an indented code block when it starts the
// markdown, though it was list or paragraph content in the whole reasoning.
const CODE_INDENT = 4;

// Fence lines, and runs of `$` (display math is delimited by `$$`).
const MARKS = /^[ \t]*(`{3,}|~{3,})([^\n]*)$|\$+/gm;

interface Span {
  // Where the span opens: the opening fence's line, or the opening `$$`.
  from: number;
  // Where it closes: the closing fence's line, or the closing `$$`; null
  // while still open at the end of the scan.
  to: number | null;
}

interface FenceSpan extends Span {
  line: string;
  indent: number;
}

const stripBlankLines = (text: string): string =>
  text
    .split('\n')
    .filter(line => line.trim().length > 0)
    .join('\n');

// Columns of leading whitespace on the first non-blank line at or after
// `from`, which is the line the tail starts with once blank lines are gone.
const leadingIndent = (text: string, from: number): number => {
  let column = 0;
  for (let index = from; index < text.length; index++) {
    const char = text[index];
    if (char === ' ') {
      column++;
    } else if (char === '\t') {
      column += 4 - (column % 4);
    } else if (char === '\n' || char === '\r') {
      column = 0;
    } else {
      return column;
    }
  }
  return 0;
};

const lineStartOf = (text: string, index: number): number =>
  index === 0 ? 0 : text.lastIndexOf('\n', index - 1) + 1;

const previousLineStart = (text: string, lineStart: number): number =>
  lineStart <= 1 ? 0 : text.lastIndexOf('\n', lineStart - 2) + 1;

// A cut at `index` leaves the span's opener behind but keeps its closer.
const cuts = (span: Span, index: number): boolean =>
  span.from < index && (span.to === null || span.to >= index);

// The fenced code blocks and `$$` math spans that open before `end`.
const scanSpans = (text: string, end: number) => {
  const fences: FenceSpan[] = [];
  const maths: Span[] = [];
  let fence: { span: FenceSpan; marker: string } | null = null;
  let math: Span | null = null;

  MARKS.lastIndex = 0;
  for (
    let match = MARKS.exec(text);
    match !== null && match.index < end;
    match = MARKS.exec(text)
  ) {
    const [whole, run, info] = match;

    if (run === undefined) {
      if (fence !== null || whole.length !== 2) {
        continue;
      }
      if (math === null) {
        math = { from: match.index, to: null };
        maths.push(math);
      } else {
        math.to = match.index;
        math = null;
      }
      continue;
    }

    if (fence === null) {
      // CommonMark: a backtick fence's info string has no backticks, so
      // ```this``` is inline code rather than a fence.
      if (run[0] === '`' && info.includes('`')) {
        continue;
      }
      // A fence ends the paragraph, and a `$$` it left open with it.
      if (math !== null) {
        math.to = match.index;
        math = null;
      }
      const span: FenceSpan = {
        from: match.index,
        to: null,
        line: whole,
        indent: leadingIndent(whole, 0),
      };
      fences.push(span);
      fence = { span, marker: run };
      continue;
    }

    if (
      run[0] === fence.marker[0] &&
      run.length >= fence.marker.length &&
      info.trim() === ''
    ) {
      fence.span.to = match.index;
      fence = null;
    }
  }

  return { fences, maths };
};

// The markdown the collapsed ThinkingBlock renders: the reasoning without blank
// lines and, once it is long, only its tail.
//
// The tail starts on a line boundary, and that boundary only moves once per
// `tailChars` of streamed text, so between moves each flush appends to the same
// text instead of re-wrapping it. A cut inside a fenced code block reopens the
// fence; a cut inside `$$` math or before an indented line moves back to where
// that started, so the tail renders as the whole reasoning would have.
export const thinkingPreviewMarkdown = (
  thinking: string,
  tailChars: number = PREVIEW_TAIL_CHARS,
): string => {
  if (thinking.length < 2 * tailChars) {
    return stripBlankLines(thinking);
  }

  const target =
    Math.floor((thinking.length - tailChars) / tailChars) * tailChars;
  const lineStart = lineStartOf(thinking, target);
  const { fences, maths } = scanSpans(thinking, lineStart);
  // Moving back is for short constructs; past this, keep the plain cut rather
  // than let one huge block or a stray `$$` grow the tail without bound.
  const furthest = lineStart - tailChars;

  let cut = lineStart;
  while (cut > 0) {
    const fence = fences.find(span => cuts(span, cut));
    const math = fence ? undefined : maths.find(span => cuts(span, cut));
    let next: number;

    if (fence && fence.indent < CODE_INDENT) {
      return stripBlankLines(`${fence.line}\n${thinking.slice(cut)}`);
    } else if (fence) {
      // Reopened at the top level, a fence indented this far would be an
      // indented code block, so the tail starts at the fence's own line.
      next = fence.from;
    } else if (math) {
      next = lineStartOf(thinking, math.from);
    } else if (leadingIndent(thinking, cut) >= CODE_INDENT) {
      next = previousLineStart(thinking, cut);
    } else {
      break;
    }

    if (next < furthest) {
      cut = lineStart;
      break;
    }
    cut = next;
  }

  return stripBlankLines(thinking.slice(cut));
};
