import { thinkingPreviewMarkdown } from '../AssistantMessage/thinkingPreview';

const TAIL = 100;

const preview = (thinking: string) => thinkingPreviewMarkdown(thinking, TAIL);

// `after` padded to exactly TAIL characters: the tail a plain cut keeps.
const tailOf = (after: string) => after.padEnd(TAIL, '.');

// Reasoning 4×TAIL long whose last TAIL characters are `after`, so the plain cut
// lands exactly on the first line of `after`, right below `before`.
const cutBetween = (before: string, after: string): string =>
  `${'filler'.padEnd(3 * TAIL - before.length - 1, '.')}\n${before}${tailOf(
    after,
  )}`;

// `count` lines of prose, numbered so each one is unique.
const prose = (count: number): string =>
  Array.from(
    { length: count },
    (_, index) => `Step ${index}: weigh the next option.`,
  ).join('\n');

describe('thinkingPreviewMarkdown', () => {
  test('keeps short reasoning whole, without blank lines', () => {
    expect(preview('line one\n\n\nline two\n  \nline three')).toBe(
      'line one\nline two\nline three',
    );
  });

  test('keeps only the tail of long reasoning, cut on a line boundary', () => {
    const thinking = prose(200);
    const result = preview(thinking);

    expect(thinking.endsWith(`\n${result}`)).toBe(true);
    expect(result.length).toBeGreaterThanOrEqual(TAIL);
    expect(result.length).toBeLessThan(3 * TAIL);
  });

  test('strips blank lines from the tail', () => {
    const thinking = cutBetween('', 'first\n\n\nsecond');

    expect(preview(thinking)).toBe(
      tailOf('first\n\n\nsecond').replace(/\n+/g, '\n'),
    );
  });

  test('moves the cut only once per tailChars of streamed text', () => {
    const thinking = prose(100);
    let previous = preview(thinking.slice(0, 2 * TAIL));
    let moves = 0;

    for (let length = 2 * TAIL + 1; length <= thinking.length; length++) {
      const next = preview(thinking.slice(0, length));
      if (!next.startsWith(previous)) {
        moves++;
      }
      previous = next;
    }

    expect(moves).toBeGreaterThan(0);
    expect(moves).toBeLessThanOrEqual(
      Math.floor((thinking.length - 2 * TAIL) / TAIL),
    );
  });

  test('keeps a single line with nowhere to cut whole', () => {
    const thinking = 'a'.repeat(5 * TAIL);

    expect(preview(thinking)).toBe(thinking);
  });

  describe('code fences', () => {
    test('reopens a fence the cut lands inside', () => {
      const thinking = cutBetween(
        'Let me write it.\n```python\ndef answer():\n',
        '    return 42\n```\nThat works.',
      );

      expect(preview(thinking)).toBe(
        `\`\`\`python\n${tailOf('    return 42\n```\nThat works.')}`,
      );
    });

    test('leaves a fence closed above the cut alone', () => {
      const thinking = cutBetween(
        '```python\nx = 1\n```\n',
        'So x is one.\nNext, y.',
      );

      expect(preview(thinking)).toBe(tailOf('So x is one.\nNext, y.'));
    });

    test.each([
      ['a backtick line inside a tilde fence', '~~~\n```\n', '~~~'],
      ['a shorter fence inside a longer one', '````md\n```\n', '````md'],
      ['a fence with an info string', '```\n```js\n', '```'],
    ])('is not closed by %s', (_, before, opener) => {
      const thinking = cutBetween(before, 'still code\n```\n~~~\n````\nAfter.');

      expect(preview(thinking).split('\n')[0]).toBe(opener);
      expect(preview(thinking).split('\n')[1]).toBe('still code');
    });

    test('ignores inline code written with triple backticks', () => {
      const thinking = cutBetween(
        '```print(x)``` shows the value.\n',
        'Then check the output.',
      );

      expect(preview(thinking)).toBe(tailOf('Then check the output.'));
    });

    test('starts at the list item when the fence is nested in it', () => {
      const before = '1. Install it:\n    ```sh\n';
      const after = '    npm install\n    ```\n2. Run it.';

      expect(preview(cutBetween(before, after))).toBe(
        `${before}${tailOf(after)}`,
      );
    });
  });

  describe('indented lines', () => {
    test.each([
      ['spaces', '    - detail one\n    - detail two\n- Option B'],
      ['a tab', '\t- detail one\n- Option B'],
      ['a blank line first', '\n    - detail one\n- Option B'],
    ])(
      'starts at the parent line instead of a line indented with %s',
      (_, after) => {
        const thinking = cutBetween('- Option A\n', after);

        expect(preview(thinking)).toBe(
          `- Option A\n${tailOf(after).replace(/^\n/, '')}`,
        );
      },
    );

    test('keeps a nested item indented less than a code block', () => {
      const thinking = cutBetween('- Option A\n', '  - detail\n- Option B');

      expect(preview(thinking)).toBe(tailOf('  - detail\n- Option B'));
    });
  });

  describe('display math', () => {
    test('starts at the opening $$ when the cut lands inside the math', () => {
      const after = 'x = \\frac{a}{b}\n$$\nwhich is the answer.';
      const thinking = cutBetween('So we get\n$$\n', after);

      expect(preview(thinking)).toBe(`$$\n${tailOf(after)}`);
    });

    test('leaves math closed above the cut alone', () => {
      const thinking = cutBetween(
        '$$\nx = 1\n$$\nand inline $$y$$ too\n',
        'Then more.',
      );

      expect(preview(thinking)).toBe(tailOf('Then more.'));
    });

    test('ignores $$ inside a code fence', () => {
      const thinking = cutBetween('```sh\necho $$\n```\n', 'Then more.');

      expect(preview(thinking)).toBe(tailOf('Then more.'));
    });

    test('keeps the plain cut rather than going back further than tailChars', () => {
      const thinking = cutBetween(`$$\n${'term\n'.repeat(40)}`, 'z\n$$\nEnd.');

      expect(preview(thinking)).toBe(tailOf('z\n$$\nEnd.'));
    });
  });
});
