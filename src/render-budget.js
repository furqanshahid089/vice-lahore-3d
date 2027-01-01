// Adjust resolution after sustained frame-rate changes. The quality preset remains the upper limit.
export function createRenderBudget() {
  let maximum = 1, ratio = 1, seconds = 0, frames = 0, goodWindows = 0;
  return {
    reset(max) { maximum = ratio = max; seconds = frames = goodWindows = 0; },
    sample(frameSeconds) {
      if (!Number.isFinite(frameSeconds) || frameSeconds <= 0) return null;
      if (frameSeconds > 1) { seconds = frames = goodWindows = 0; return null; }
      seconds += frameSeconds; frames++;
      if (seconds < 2.5) return null;
      const fps = frames / seconds;
      seconds = frames = 0;
      let next = ratio;
      if (fps < 38) { next = Math.max(Math.min(0.75, maximum), ratio - 0.15); goodWindows = 0; }
      else if (fps > 52 && ++goodWindows >= 3) { next = Math.min(maximum, ratio + 0.1); goodWindows = 0; }
      else if (fps <= 52) goodWindows = 0;
      if (Math.abs(next - ratio) < 0.01) return null;
      ratio = next; return ratio;
    },
  };
}
