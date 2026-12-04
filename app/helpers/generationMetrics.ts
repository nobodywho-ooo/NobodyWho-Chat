// Per-turn generation metrics shown under an assistant message: how fast the
// model produced tokens (tok/s) and how long it took to emit the first one
// (time to first token, ms). Both the typed chat path and the voice-assistant
// turn compute them the same way so a voice turn shows the same numbers as a
// typed one once it lands in the chat screen.

// Below this, the time between the first token and the end measures event
// delivery, not decoding. A runtime that pushes its answer as snapshots (Apple
// Foundation Models) can hand over the whole answer in one burst at the end,
// and ~15 tokens over a 1 ms window would read as 15000 tok/s.
const MIN_DECODE_WINDOW_MS = 100;

export const computeGenerationMetrics = (
  startedAt: number,
  firstTokenAt: number | undefined,
  tokenCount: number,
): { tokensPerSecond?: number; timeToFirstToken?: number } => {
  if (firstTokenAt === undefined || tokenCount === 0) {
    return {};
  }

  const now = Date.now();
  const timeToFirstToken = firstTokenAt - startedAt;
  const decodeMs = now - firstTokenAt;

  // Answer that arrived all at once is measured over the whole turn instead, it includes the prompt processing
  const generationMs = Math.max(
    decodeMs >= MIN_DECODE_WINDOW_MS ? decodeMs : now - startedAt,
    1,
  );

  return {
    tokensPerSecond: tokenCount / (generationMs / 1000),
    timeToFirstToken,
  };
};
