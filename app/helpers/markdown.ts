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

// Splits markdown that is still being written into its top-level blocks, so a
// renderer can draw each finished block once and redraw only the last one as it
// grows.
//
// Every block but the last is finished: text appended later never changes it. A
// block ends at a blank line outside a code fence, once the next line has begun
// in a way that cannot carry it on (see startsBlock). The last block runs to the
// end of the text, trailing blank lines included.
//
// Splitting there keeps the look of one text: fenced code, loose lists and a list
// item's later paragraphs stay whole, and inline marks, math included, never
// span a blank line. Only a reference link defined in a later block is left
// undefined in an earlier one.
export const splitStreamingMarkdown = (markdown: string): string[] => {
  const lines = markdown.split('\n');
  const lastLine = lines.length - 1; // Still being written: no newline yet.
  const blocks: string[] = [];
  let start = 0;
  let blankAt = -1;
  let hasText = false;
  let afterList = false;
  let fence: Fence | null = null;

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];

    if (fence !== null) {
      if (closesFence(line, fence)) {
        fence = null;
      }
      continue;
    }

    if (BLANK_LINE.test(line)) {
      if (hasText && blankAt === -1) {
        blankAt = index;
      }
      continue;
    }

    if (blankAt !== -1) {
      if (startsBlock(line, index < lastLine, afterList)) {
        blocks.push(lines.slice(start, blankAt).join('\n'));
        start = index;
        afterList = false;
      }
      blankAt = -1;
    }

    hasText = true;
    fence = openFence(line);
    afterList ||= LIST_ITEM.test(line);
  }

  blocks.push(lines.slice(start).join('\n'));

  return blocks;
};
