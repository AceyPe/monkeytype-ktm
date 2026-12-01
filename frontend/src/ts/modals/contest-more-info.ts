import AnimatedModal from "../utils/animated-modal";
import { focusWords } from "../test/test-ui";
import {
  getMiniContestEndMs,
  getMiniContestStartMs,
  type Contest,
  type MiniContest,
} from "@monkeytype/schemas/contests";
import {
  formatContestEndUtc,
  formatContestStartUtc,
  formatMarathonCountdownVerbose,
  getContestEndMs,
} from "../utils/contest-marathon";
import {
  getContestInfoText,
  renderContestInfo,
  type ContestInfoVariant,
} from "../utils/contest-info";

let countdownTarget: number | null = null;
let countdownIntervalId: number | undefined;

const modal = new AnimatedModal({
  dialogId: "contestMoreInfoModal",
  setup: async (modalElement): Promise<void> => {
    modalElement
      .querySelector(".contestMoreInfoCloseButton")
      ?.addEventListener("click", () => {
        void hide();
      });
  },
  customEscapeHandler: (): void => {
    void hide();
  },
  customWrapperClickHandler: (event): void => {
    if (event.target === modal.getWrapper()) {
      void hide();
    }
  },
});

function updateCountdown(): void {
  if (countdownTarget === null) return;
  const text = formatMarathonCountdownVerbose(countdownTarget - Date.now());
  for (const element of modal
    .getModal()
    .querySelectorAll(".contestMoreInfoCountdown")) {
    element.textContent = text;
  }
}

function stopCountdown(): void {
  window.clearInterval(countdownIntervalId);
  countdownIntervalId = undefined;
}

function getVariant(contest: Contest | MiniContest): ContestInfoVariant {
  if ("slug" in contest) return "mini";
  return contest.date > Date.now() ? "upcoming" : "active";
}

/** Start and end as shown in the text, mini-contests run for their duration. */
function getTimes(contest: Contest | MiniContest): {
  countdownTarget: number;
  start: string;
  end: string;
} {
  const variant = getVariant(contest);
  if ("slug" in contest) {
    const startMs = getMiniContestStartMs(contest) ?? contest.date;
    const endMs = getMiniContestEndMs(contest) ?? getContestEndMs(startMs);
    return {
      countdownTarget: endMs,
      start: formatContestStartUtc(startMs),
      // legacy mini-contests still run until the end of their UTC day
      end:
        contest.durationMinutes === undefined
          ? formatContestEndUtc(startMs)
          : formatContestStartUtc(endMs),
    };
  }
  return {
    // before the start it counts down to the start, after that to the end
    countdownTarget:
      variant === "upcoming" ? contest.date : getContestEndMs(contest.date),
    start: formatContestStartUtc(contest.date),
    end: formatContestEndUtc(contest.date),
  };
}

function populateModal(contest: Contest | MiniContest, name: string): void {
  const variant = getVariant(contest);
  const times = getTimes(contest);
  countdownTarget = times.countdownTarget;

  const body = modal.getModal().querySelector(".contestMoreInfoBody");
  if (body !== null) {
    body.innerHTML = renderContestInfo(getContestInfoText(contest, variant), {
      name,
      start: times.start,
      end: times.end,
      prizes: contest.prizes,
    });
  }
  updateCountdown();
}

export async function show(
  contest: Contest | MiniContest,
  displayName: string,
): Promise<void> {
  populateModal(contest, displayName);
  stopCountdown();
  countdownIntervalId = window.setInterval(updateCountdown, 1000);
  await modal.show({
    afterAnimation: async () => {
      updateCountdown();
    },
  });
}

export async function hide(): Promise<void> {
  stopCountdown();
  await modal.hide({
    afterAnimation: async () => {
      focusWords();
    },
  });
}
