import { splitStreamingMarkdown } from '../markdown';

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
      'So the answer is $x^2$.',
      '---',
      'Done.',
    ]);
  });
});
