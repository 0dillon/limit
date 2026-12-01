/**
 * Accumulates streamed LLM tokens and emits speakable sentence chunks.
 */
export function createChunker(minLength = 24) {
  let buffer = '';

  return {
    push(piece: string): string[] {
      buffer += piece;
      const ready: string[] = [];
      for (;;) {
        const match = /[.!?](?:\s|$)/.exec(buffer);
        if (!match) break;
        const cut = match.index + 1;
        if (cut < minLength && buffer.length < minLength * 2) break;
        const sentence = buffer.slice(0, cut).trim();
        buffer = buffer.slice(cut).trimStart();
        if (sentence) ready.push(sentence);
      }
      return ready;
    },
    flush(): string[] {
      const rest = buffer.trim();
      buffer = '';
      return rest ? [rest] : [];
    }
  };
}
