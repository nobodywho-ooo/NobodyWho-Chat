import { MarkdownStyle } from 'react-native-enriched-markdown';

export const getMarkdownStyle = (
  isDarkMode: boolean,
  color: string,
): MarkdownStyle => {
  if (!isDarkMode) return {};

  return {
    h1: { color },
    h2: { color },
    h3: { color },
    paragraph: { color },
    strong: { color },
    em: { color },
    strikethrough: { color },
    underline: { color },
    link: { color },
    code: { color, backgroundColor: '#1E1E1E' },
    codeBlock: { color },
    blockquote: { color, backgroundColor: '#1E1E1E' },
    list: { color },
    math: { color },
    inlineMath: { color },
    thematicBreak: { color: '#444444' },
  };
};

const BLANK_LINE = /^\s*$/;

// A code fence at any indentation. Past three spaces CommonMark reads it as
// indented code instead, but taking it for a fence only keeps more lines in one
// block, which never changes how they render.
const FENCE = /^[ \t]*(`{3,}|~{3,})(.*)$/;

// A list item: a bullet, or one to nine digits and `.` or `)`, then a space or
// the end of the line (an empty item).
const LIST_ITEM = /^[ \t]*(?:[-+*]|\d{1,9}[.)])(?:[ \t]|$)/;

// The start of a line still being written that could yet become a list item.
const LIST_ITEM_START = /^(?:[-+*]|\d{1,9}[.)]?)$/;

interface Fence {
  marker: string;
  length: number;
}

const openFence = (line: string): Fence | null => {
  const match = FENCE.exec(line);
  if (match === null) {
    return null;
  }

  const [, run, info] = match;

  // A backtick fence's info string cannot hold a backtick: ```a``` is code
  // inline in a paragraph.
  if (run[0] === '`' && info.includes('`')) {
    return null;
  }

  return { marker: run[0], length: run.length };
};

const closesFence = (line: string, fence: Fence): boolean => {
  const match = FENCE.exec(line);

  return (
    match !== null &&
    match[1][0] === fence.marker &&
    match[1].length >= fence.length &&
    match[2].trim() === ''
  );
};

// Whether a line after a blank line starts a block of its own rather than
// carrying on the one above: an indented line is a list item's next paragraph or
// more indented code, and after a list another item belongs to the same (loose)
// list. A line still being written that could yet become an item does not start
// a block for now.
const startsBlock = (
  line: string,
  isComplete: boolean,
  afterList: boolean,
): boolean => {
  if (line[0] === ' ' || line[0] === '\t') {
    return false;
  }

  if (!afterList) {
    return true;
  }

  if (LIST_ITEM.test(line)) {
    return false;
  }

  return isComplete || !LIST_ITEM_START.test(line);
};

interface BlockRange {
  start: number;
  // Where the block's text ends, before the blank lines that part it from the
  // next block.
  end: number;
}

// The top-level blocks of markdown that is still being written.
//
// Every block but the last is finished: text appended later never changes it. A
// block ends at a blank line outside a code fence, once the next line has begun
// in a way that cannot carry it on (see startsBlock). The last block runs to the
// end of the text, trailing blank lines included.
//
// So a block start is a safe place to cut the text: no code fence is open there,
// inline marks and math never span the blank line above it, and its first line is
// not indented, so it can't turn into indented code when it starts the text.
const streamingBlocks = (markdown: string): BlockRange[] => {
  const lines = markdown.split('\n');
  const lastLine = lines.length - 1; // Still being written: no newline yet.
  const blocks: BlockRange[] = [];
  let start = 0;
  // Where the first blank line after the block's text starts, or -1.
  let blankAt = -1;
  let hasText = false;
  let afterList = false;
  let fence: Fence | null = null;
  let next = 0;

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    const lineStart = next;
    next += line.length + 1;

    if (fence !== null) {
      if (closesFence(line, fence)) {
        fence = null;
      }
      continue;
    }

    if (BLANK_LINE.test(line)) {
      if (hasText && blankAt === -1) {
        blankAt = lineStart;
      }
      continue;
    }

    if (blankAt !== -1) {
      if (startsBlock(line, index < lastLine, afterList)) {
        // Up to the newline before the blank line.
        blocks.push({ start, end: blankAt - 1 });
        start = lineStart;
        afterList = false;
      }
      blankAt = -1;
    }

    hasText = true;
    fence = openFence(line);
    afterList ||= LIST_ITEM.test(line);
  }

  blocks.push({ start, end: markdown.length });

  return blocks;
};

// Splits markdown that is still being written into its top-level blocks, so a
// renderer can draw each finished block once and redraw only the last one as it
// grows.
//
// Splitting there keeps the look of one text: fenced code, loose lists and a list
// item's later paragraphs stay whole, and inline marks, math included, never
// span a blank line. Only a reference link defined in a later block is left
// undefined in an earlier one.
export const splitStreamingMarkdown = (markdown: string): string[] =>
  streamingBlocks(markdown).map(({ start, end }) => markdown.slice(start, end));

// A line indented less than four columns: a fence on it still opens a fence
// when it starts the text.
const TOP_LEVEL_LINE = /^ {0,3}\S/;

// Runs of `$`: a run of exactly two opens or closes display math.
const DOLLARS = /\$+/g;

const togglesMath = (line: string): boolean => {
  let delimiters = 0;
  for (const [run] of line.matchAll(DOLLARS)) {
    if (run.length === 2) {
      delimiters += 1;
    }
  }
  return delimiters % 2 === 1;
};

const lineStartOf = (text: string, index: number): number =>
  index === 0 ? 0 : text.lastIndexOf('\n', index - 1) + 1;

// The tail from `cut`, a line start inside a block that begins at `blockStart`.
// A fence the cut lands in is reopened above the tail, so the code still renders
// as code and its closing fence still closes it. A cut inside `$$` math moves
// back to the line that opened it, unless that is more than `tailChars` further.
const tailInsideBlock = (
  markdown: string,
  blockStart: number,
  cut: number,
  tailChars: number,
): string => {
  let fence: { fence: Fence; line: string } | null = null;
  // Where the line that opened math still open at the cut starts, or -1.
  let mathFrom = -1;
  let next = blockStart;

  for (const line of markdown.slice(blockStart, cut - 1).split('\n')) {
    const lineStart = next;
    next += line.length + 1;

    if (fence !== null) {
      if (closesFence(line, fence.fence)) {
        fence = null;
      }
      continue;
    }

    const opened = openFence(line);
    if (opened !== null) {
      fence = { fence: opened, line };
      // A fence ends the paragraph, and the math it left open with it.
      mathFrom = -1;
    } else if (togglesMath(line)) {
      mathFrom = mathFrom === -1 ? lineStart : -1;
    }
  }

  // Above the tail, a fence indented four columns or more (nested in a list
  // item) would be indented code, not a fence. Its lines are left to render as
  // indented code, which they look like anyway.
  if (fence !== null && TOP_LEVEL_LINE.test(fence.line)) {
    return `${fence.line}\n${markdown.slice(cut)}`;
  }

  if (mathFrom !== -1 && mathFrom >= cut - tailChars) {
    return markdown.slice(mathFrom);
  }

  return markdown.slice(cut);
};

// The end of markdown that is still being written, for a view that only shows
// its last lines: laying out the whole text on every streamed flush costs more
// with each flush.
//
// Short text is kept whole. Past `2 × tailChars`, the tail keeps between
// `tailChars` and about `3 × tailChars` of text, and where it starts only moves
// once per `tailChars` of streamed text, so between moves each flush appends to
// the same text.
//
// The tail starts at a block start (see streamingBlocks), so it renders as it
// would within the whole text. Only when a single block longer than `tailChars`
// spans the cut does the tail start at a line inside it (see tailInsideBlock).
export const streamingMarkdownTail = (
  markdown: string,
  tailChars: number,
): string => {
  if (markdown.length < 2 * tailChars) {
    return markdown;
  }

  const target =
    Math.floor((markdown.length - tailChars) / tailChars) * tailChars;

  let blockStart = 0;
  for (const { start } of streamingBlocks(markdown)) {
    if (start > target) {
      break;
    }
    blockStart = start;
  }

  if (blockStart >= target - tailChars) {
    return markdown.slice(blockStart);
  }

  const cut = lineStartOf(markdown, target);

  return cut === blockStart
    ? markdown.slice(cut)
    : tailInsideBlock(markdown, blockStart, cut, tailChars);
};
