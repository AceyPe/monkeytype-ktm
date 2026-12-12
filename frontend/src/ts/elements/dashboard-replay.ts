import type { Replay } from "@monkeytype/schemas/results";
import { escapeHtml } from "../utils/contest-marathon";
import { splitIntoCharacters } from "../utils/strings";

/**
 * Plays back a stored test replay inside a container (admin review). Same
 * actions as the result page's replay (test/replay.ts), drawn with its own
 * markup so it can live in the dashboard. Returns a function that stops it.
 */
export function mountReplay(
  container: HTMLElement,
  replay: Replay,
): () => void {
  container.innerHTML = `
    <div class="replayControls">
      <button type="button" class="textButton replayPlay" aria-label="play">
        <i class="fas fa-play"></i>
      </button>
      <button type="button" class="textButton replayRestart" aria-label="restart">
        <i class="fas fa-undo"></i>
      </button>
      <select class="replaySpeed" aria-label="speed">
        <option value="0.5">0.5x</option>
        <option value="1" selected>1x</option>
        <option value="2">2x</option>
      </select>
      <span class="replayTime">0.0s</span>
    </div>
    <div class="replayWords"></div>`;

  const wordsEl = container.querySelector(".replayWords") as HTMLElement;
  const playButton = container.querySelector(".replayPlay") as HTMLElement;
  const timeEl = container.querySelector(".replayTime") as HTMLElement;
  const speedEl = container.querySelector(".replaySpeed") as HTMLSelectElement;
  const events = replay.events;
  const lastTime = events[events.length - 1]?.time ?? 0;

  let index = 0;
  let wordPos = 0;
  let curPos = 0;
  let replayTime = 0;
  let playing = false;
  let frame = 0;
  let lastWall = 0;

  function renderWords(): void {
    wordsEl.innerHTML = replay.words
      .map(
        (word) =>
          `<div class="word">${splitIntoCharacters(word)
            .map((c) => `<letter>${escapeHtml(c)}</letter>`)
            .join("")}</div>`,
      )
      .join("");
  }

  function apply(event: Replay["events"][number]): void {
    let word = wordsEl.children[wordPos] as HTMLElement | undefined;
    if (word === undefined) return;

    if (event.action === "correctLetter") {
      word.children[curPos]?.classList.add("correct");
      curPos++;
    } else if (event.action === "incorrectLetter") {
      if (curPos >= word.children.length) {
        const extra = document.createElement("letter");
        extra.className = "extra";
        extra.textContent = String(event.value ?? "");
        word.appendChild(extra);
      }
      word.children[curPos]?.classList.add("incorrect");
      curPos++;
    } else if (
      event.action === "setLetterIndex" &&
      typeof event.value === "number"
    ) {
      curPos = event.value;
      for (const letter of [...word.children].slice(curPos)) {
        if (letter.classList.contains("extra")) letter.remove();
        else letter.className = "";
      }
    } else if (event.action === "submitCorrectWord") {
      wordPos++;
      curPos = 0;
    } else if (event.action === "submitErrorWord") {
      word.classList.add("error");
      wordPos++;
      curPos = 0;
    } else if (event.action === "backWord") {
      wordPos = Math.max(0, wordPos - 1);
      word = wordsEl.children[wordPos] as HTMLElement | undefined;
      if (word === undefined) return;
      curPos = word.children.length;
      while (curPos > 0 && word.children[curPos - 1]?.className === "") {
        curPos--;
      }
      word.classList.remove("error");
    }
    // keep the typing position in view
    (wordsEl.children[wordPos] as HTMLElement | undefined)?.scrollIntoView({
      block: "nearest",
    });
  }

  function setPlaying(value: boolean): void {
    playing = value;
    playButton.innerHTML = `<i class="fas fa-${value ? "pause" : "play"}"></i>`;
    playButton.setAttribute("aria-label", value ? "pause" : "play");
  }

  function tick(now: number): void {
    if (!playing) return;
    replayTime += (now - lastWall) * Number(speedEl.value);
    lastWall = now;
    while (index < events.length && (events[index]?.time ?? 0) <= replayTime) {
      apply(events[index] as Replay["events"][number]);
      index++;
    }
    timeEl.textContent = `${(Math.min(replayTime, lastTime) / 1000).toFixed(1)}s / ${(lastTime / 1000).toFixed(1)}s`;
    if (index >= events.length) {
      setPlaying(false);
      return;
    }
    frame = requestAnimationFrame(tick);
  }

  function restart(): void {
    cancelAnimationFrame(frame);
    setPlaying(false);
    index = 0;
    wordPos = 0;
    curPos = 0;
    replayTime = 0;
    renderWords();
    timeEl.textContent = `0.0s / ${(lastTime / 1000).toFixed(1)}s`;
  }

  playButton.addEventListener("click", () => {
    if (playing) {
      cancelAnimationFrame(frame);
      setPlaying(false);
      return;
    }
    if (index >= events.length) restart();
    setPlaying(true);
    lastWall = performance.now();
    frame = requestAnimationFrame(tick);
  });
  container.querySelector(".replayRestart")?.addEventListener("click", restart);

  restart();
  return () => {
    cancelAnimationFrame(frame);
    playing = false;
  };
}
