import type { TextToSpeech } from 'react-native-nobodywho';

// Synthesize `text` to a WAV ready to write and play. Resolves to undefined
// when there is nothing to say, so callers skip playback instead of driving
// the player with an empty file.
//
// Every engine nobodywho loads takes text of any length and splits it itself
// (Kokoro too, since nobodywho 7), so this is one native call. It can't be
// interrupted — nobodywho's TextToSpeech has no cancel — so a caller that may
// have moved on checks that before and after, not during.
export const synthesizeSpeech = async (
  engine: TextToSpeech,
  text: string,
): Promise<Uint8Array | undefined> => {
  const spoken = text.trim();

  return spoken ? engine.synthesize(spoken) : undefined;
};
