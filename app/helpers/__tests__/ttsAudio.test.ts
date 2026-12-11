import { TextToSpeech } from 'react-native-nobodywho';

import { synthesizeSpeech } from '../ttsAudio';

const WAV = Uint8Array.from([1, 2, 3]);

describe('synthesizeSpeech', () => {
  test('synthesizes the trimmed text in one call, however long', async () => {
    const synthesize = jest.fn(async () => WAV);
    const synth = { synthesize } as unknown as TextToSpeech;
    // Well over Kokoro's old ~509-phoneme cap: nobodywho splits it natively.
    const text = 'This sentence is spoken aloud. '.repeat(60).trim();

    await expect(synthesizeSpeech(synth, `  ${text}\n`)).resolves.toBe(WAV);

    expect(synthesize).toHaveBeenCalledTimes(1);
    expect(synthesize).toHaveBeenCalledWith(text);
  });

  test('resolves to undefined without calling the engine when there is nothing to say', async () => {
    const synthesize = jest.fn(async () => WAV);
    const synth = { synthesize } as unknown as TextToSpeech;

    await expect(synthesizeSpeech(synth, '  \n ')).resolves.toBeUndefined();

    expect(synthesize).not.toHaveBeenCalled();
  });

  test('passes an engine failure through', async () => {
    const synthesize = jest.fn(async () => {
      throw new Error('backend exploded');
    });
    const synth = { synthesize } as unknown as TextToSpeech;

    await expect(synthesizeSpeech(synth, 'hello world')).rejects.toThrow(
      'backend exploded',
    );
  });
});
