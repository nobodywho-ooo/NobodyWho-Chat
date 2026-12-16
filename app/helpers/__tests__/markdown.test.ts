import { splitStreamingMarkdown, streamingMarkdownTail } from '../markdown';

describe('splitStreamingMarkdown', () => {
  test('splits paragraphs at blank lines', () => {
    expect(splitStreamingMarkdown('One.\n\nTwo.\n\n\nThree')).toEqual([
      'One.',
      'Two.',
      'Three',
    ]);
  });

  test('keeps a paragraph that wraps over several lines whole', () => {
    expect(splitStreamingMarkdown('One,\nstill one.\n\nTwo')).toEqual([
      'One,\nstill one.',
      'Two',
    ]);
  });

  test('leaves trailing blank lines in the last block', () => {
    expect(splitStreamingMarkdown('One.\n\n')).toEqual(['One.\n\n']);
  });

  test('leading blank lines make no empty block', () => {
    expect(splitStreamingMarkdown('\n\nOne.\n\nTwo')).toEqual([
      '\n\nOne.',
      'Two',
    ]);
  });

  test('returns the whole text as one block when it has no blank line', () => {
    expect(splitStreamingMarkdown('')).toEqual(['']);
    expect(splitStreamingMarkdown('# Title\nText')).toEqual(['# Title\nText']);
  });

  test('keeps a fenced code block with blank lines in it whole', () => {
    expect(
      splitStreamingMarkdown('Intro\n\n```py\na = 1\n\nb = 2\n```\n\nAfter'),
    ).toEqual(['Intro', '```py\na = 1\n\nb = 2\n```', 'After']);
  });

  test('keeps a fence that is not closed yet in the last block', () => {
    expect(splitStreamingMarkdown('Intro\n\n```\na\n\nb')).toEqual([
      'Intro',
      '```\na\n\nb',
    ]);
  });

  test('closes a fence only with the same marker, at least as long', () => {
    expect(
      splitStreamingMarkdown('~~~~\na\n\n```\n\n~~~\n\nb\n~~~~\n\nc'),
    ).toEqual(['~~~~\na\n\n```\n\n~~~\n\nb\n~~~~', 'c']);
  });

  test('does not take inline triple backticks for a fence', () => {
    expect(splitStreamingMarkdown('Run ```ls``` first.\n\nThen')).toEqual([
      'Run ```ls``` first.',
      'Then',
    ]);
  });

  test('keeps a loose list and its items’ later paragraphs together', () => {
    expect(
      splitStreamingMarkdown(
        '1. First\n\n2. Second\n\n   More on the second.\n\n- other\n\nAfter',
      ),
    ).toEqual([
      '1. First\n\n2. Second\n\n   More on the second.\n\n- other',
      'After',
    ]);
  });

  test('keeps indented code after a paragraph with it', () => {
    expect(splitStreamingMarkdown('Code:\n\n    a\n\n    b\n\nAfter')).toEqual([
      'Code:\n\n    a\n\n    b',
      'After',
    ]);
  });

  test('splits a list from a paragraph that starts after it', () => {
    expect(splitStreamingMarkdown('Intro\n\n- a\n- b\n\nAfter')).toEqual([
      'Intro',
      '- a\n- b',
      'After',
    ]);
  });

  test('waits on a line after a list until it can tell it is not an item', () => {
    expect(splitStreamingMarkdown('- a\n\n1')).toEqual(['- a\n\n1']);
    expect(splitStreamingMarkdown('- a\n\n1.')).toEqual(['- a\n\n1.']);
    expect(splitStreamingMarkdown('- a\n\n*')).toEqual(['- a\n\n*']);
    expect(splitStreamingMarkdown('- a\n\n1.5 is')).toEqual(['- a', '1.5 is']);
    expect(splitStreamingMarkdown('- a\n\n**Bold')).toEqual(['- a', '**Bold']);
    expect(splitStreamingMarkdown('- a\n\n1\n')).toEqual(['- a', '1\n']);
  });

  test('keeps a fence open past a closing fence indented four columns more', () => {
    expect(
      splitStreamingMarkdown(
        '```md\nExample:\n    ```\n\nstill code\n```\n\nAfter',
      ),
    ).toEqual(['```md\nExample:\n    ```\n\nstill code\n```', 'After']);
  });

  test.each([
    ['a comment', '<!--\nnote\n\nstill hidden\n-->'],
    ['a <pre>', '<pre>\nline one\n\nline two\n</pre>'],
    ['a <script>', '<script type="module">\na();\n\nb();\n</SCRIPT>'],
    ['a processing instruction', '<?php\necho 1;\n\necho 2;\n?>'],
    ['a declaration', '<!DOCTYPE\n\nhtml>'],
    ['a CDATA section', '<![CDATA[\na\n\nb\n]]>'],
  ])('keeps raw HTML with blank lines in it whole: %s', (_, html) => {
    expect(splitStreamingMarkdown(`Intro\n\n${html}\n\nAfter`)).toEqual([
      'Intro',
      html,
      'After',
    ]);
  });

  test('ends raw HTML on the line that closes it', () => {
    expect(
      splitStreamingMarkdown('<!-- note -->\n\nAfter\n\n<pre>x</pre>\n\nEnd'),
    ).toEqual(['<!-- note -->', 'After', '<pre>x</pre>', 'End']);
  });

  test('keeps raw HTML that is not closed yet in the last block', () => {
    expect(splitStreamingMarkdown('Intro\n\n<!--\na\n\nb')).toEqual([
      'Intro',
      '<!--\na\n\nb',
    ]);
  });

  test('splits HTML that a blank line ends', () => {
    expect(
      splitStreamingMarkdown('<div>\na\n\nb\n</div>\n\n<preface>\n\nc'),
    ).toEqual(['<div>\na', 'b\n</div>', '<preface>', 'c']);
  });

  test('never changes a finished block as the text grows', () => {
    const text = [
      'Let me think.',
      '',
      '1. First, the **setup**:',
      '',
      '   ```js',
      '   const a = 1;',
      '',
      '   const b = 2;',
      '   ```',
      '',
      '2. Then the rest.',
      '',
      '',
      '```',
      'code',
      '',
      'more code',
      '```',
      '',
      '- a',
      '-b is not an item',
      '',
      '12. twelve',
      '',
      '    indented',
      '',
      '> quoted',
      '',
      '<!--',
      'hidden',
      '',
      'still hidden',
      '-->',
      '',
      '```md',
      '    ```',
      '',
      'still code',
      '```',
      '',
      'So the answer is $x^2$.',
      '',
      '---',
      '',
      'Done.',
    ].join('\n');

    let finished: string[] = [];
    for (let length = 0; length <= text.length; length += 1) {
      const blocks = splitStreamingMarkdown(text.slice(0, length));
      const nowFinished = blocks.slice(0, -1);

      expect(nowFinished.slice(0, finished.length)).toEqual(finished);
      finished = nowFinished;
    }

    expect(splitStreamingMarkdown(text)).toEqual([
      'Let me think.',
      [
        '1. First, the **setup**:',
        '',
        '   ```js',
        '   const a = 1;',
        '',
        '   const b = 2;',
        '   ```',
        '',
        '2. Then the rest.',
      ].join('\n'),
      '```\ncode\n\nmore code\n```',
      '- a\n-b is not an item\n\n12. twelve\n\n    indented',
      '> quoted',
      '<!--\nhidden\n\nstill hidden\n-->',
      '```md\n    ```\n\nstill code\n```',
      'So the answer is $x^2$.',
      '---',
      'Done.',
    ]);
  });
});

describe('streamingMarkdownTail', () => {
  const TAIL = 100;

  const tail = (markdown: string) => streamingMarkdownTail(markdown, TAIL);

  // `after` padded to exactly TAIL characters: the tail a plain cut keeps.
  const tailOf = (after: string) => after.padEnd(TAIL, '.');

  // Text 4×TAIL long whose last TAIL characters are `after`, so the cut lands
  // on the first line of `after`, right below `before`. With no blank line in
  // either, the whole text is one block longer than TAIL.
  const cutBetween = (before: string, after: string): string =>
    `${'filler'.padEnd(3 * TAIL - before.length - 1, '.')}\n${before}${tailOf(
      after,
    )}`;

  // A paragraph that ends 52 characters before the cut, then a blank line: the
  // next block starts 50 characters before it.
  const paragraphAbove = `${'filler'.padEnd(3 * TAIL - 52, '.')}\n\n`;

  // `count` steps, numbered so each one is unique.
  const steps = (count: number, separator: string): string =>
    Array.from(
      { length: count },
      (_, index) => `Step ${index}: weigh the next option.`,
    ).join(separator);

  test('keeps short text whole', () => {
    const text = 'One.\n\nTwo.'.padEnd(2 * TAIL - 1, '.');

    expect(tail(text)).toBe(text);
  });

  test.each([
    ['paragraphs', '\n\n'],
    ['lines', '\n'],
  ])('keeps only the end of long text, cut between %s', (_, separator) => {
    const text = steps(200, separator);
    const result = tail(text);

    expect(text.endsWith(`${separator}${result}`)).toBe(true);
    expect(result.length).toBeGreaterThanOrEqual(TAIL);
    expect(result.length).toBeLessThan(3 * TAIL);
  });

  test('starts at the block the cut lands in', () => {
    const block = 'Second paragraph,\nstill going'.padEnd(150, '.');

    expect(tail(`${paragraphAbove}${block}`)).toBe(block);
  });

  test('keeps a fenced block with blank lines in it whole', () => {
    const block = `\`\`\`py\n${'x = 1\n\n'.repeat(20)}\`\`\``;

    expect(tail(`${paragraphAbove}${block}\n\nDone.`)).toBe(
      `${block}\n\nDone.`,
    );
  });

  test('keeps raw HTML with blank lines in it whole', () => {
    const block = `<!--\n${'hidden\n\n'.repeat(20)}-->`;

    expect(tail(`${paragraphAbove}${block}\n\nDone.`)).toBe(
      `${block}\n\nDone.`,
    );
  });

  test('starts at the list item an indented paragraph belongs to', () => {
    const block = `- Option A\n\n${'    More on option A'.padEnd(150, '.')}`;

    expect(tail(`${paragraphAbove}${block}`)).toBe(block);
  });

  test.each([
    ['paragraphs', '\n\n'],
    ['lines', '\n'],
  ])('moves the cut only once per tailChars of streamed %s', (_, separator) => {
    const text = steps(100, separator);
    let previous = tail(text.slice(0, 2 * TAIL));
    let moves = 0;

    for (let length = 2 * TAIL + 1; length <= text.length; length++) {
      const next = tail(text.slice(0, length));
      if (!next.startsWith(previous)) {
        moves++;
      }
      previous = next;
    }

    expect(moves).toBeGreaterThan(0);
    expect(moves).toBeLessThanOrEqual(
      Math.floor((text.length - 2 * TAIL) / TAIL),
    );
  });

  test('keeps a single line with nowhere to cut whole', () => {
    const text = 'a'.repeat(5 * TAIL);

    expect(tail(text)).toBe(text);
  });

  describe('inside a block longer than tailChars', () => {
    test('cuts at the line the cut lands on', () => {
      expect(tail(cutBetween('Above.\n', 'first\nsecond'))).toBe(
        tailOf('first\nsecond'),
      );
    });

    test('reopens a fence the cut lands inside', () => {
      const text = cutBetween(
        'Let me write it.\n```python\ndef answer():\n',
        '    return 42\n```\nThat works.',
      );

      expect(tail(text)).toBe(
        `\`\`\`python\n${tailOf('    return 42\n```\nThat works.')}`,
      );
    });

    test('leaves a fence closed above the cut alone', () => {
      const text = cutBetween(
        '```python\nx = 1\n```\n',
        'So x is one.\nNext, y.',
      );

      expect(tail(text)).toBe(tailOf('So x is one.\nNext, y.'));
    });

    test.each([
      ['a backtick line inside a tilde fence', '~~~\n```\n', '~~~'],
      ['a shorter fence inside a longer one', '````md\n```\n', '````md'],
      ['a fence with an info string', '```\n```js\n', '```'],
    ])('is not closed by %s', (_, before, opener) => {
      const lines = tail(
        cutBetween(before, 'still code\n```\n~~~\n````\nAfter.'),
      ).split('\n');

      expect(lines[0]).toBe(opener);
      expect(lines[1]).toBe('still code');
    });

    test('does not close a fence on one indented four columns more', () => {
      const after = 'still code\n```\nAfter.';

      expect(tail(cutBetween('```md\nExample:\n    ```\n', after))).toBe(
        `\`\`\`md\n${tailOf(after)}`,
      );
    });

    test('starts at the line that opened raw HTML the cut lands in', () => {
      const after = 'still hidden\n-->\nShown.';

      expect(tail(cutBetween('Notes:\n<!--\n', after))).toBe(
        `<!--\n${tailOf(after)}`,
      );
    });

    test('ignores inline code written with triple backticks', () => {
      const text = cutBetween(
        '```print(x)``` shows the value.\n',
        'Then check the output.',
      );

      expect(tail(text)).toBe(tailOf('Then check the output.'));
    });

    test('leaves a fence nested in a list item to render as indented code', () => {
      const after = '    npm install\n    ```\n2. Run it.';

      expect(tail(cutBetween('1. Install it:\n    ```sh\n', after))).toBe(
        tailOf(after),
      );
    });

    test('starts at the opening $$ when the cut lands inside the math', () => {
      const after = 'x = \\frac{a}{b}\n$$\nwhich is the answer.';

      expect(tail(cutBetween('So we get\n$$\n', after))).toBe(
        `$$\n${tailOf(after)}`,
      );
    });

    test('leaves math closed above the cut alone', () => {
      const text = cutBetween(
        '$$\nx = 1\n$$\nand inline $$y$$ too\n',
        'Then more.',
      );

      expect(tail(text)).toBe(tailOf('Then more.'));
    });

    test('ignores $$ inside a fence', () => {
      const text = cutBetween('```sh\necho $$\n```\n', 'Then more.');

      expect(tail(text)).toBe(tailOf('Then more.'));
    });

    test('takes a fence for the end of math left open above it', () => {
      const text = cutBetween('Costs $$ more.\n```\ncode\n```\n', 'Then.');

      expect(tail(text)).toBe(tailOf('Then.'));
    });

    test('keeps the plain cut rather than go back further than tailChars', () => {
      const text = cutBetween(`$$\n${'term\n'.repeat(40)}`, 'z\n$$\nEnd.');

      expect(tail(text)).toBe(tailOf('z\n$$\nEnd.'));
    });
  });
});
