import type { ContestResultSummary } from "@monkeytype/schemas/contest-results";
import Ape from "../ape";
import * as ActiveMiniContest from "../contest/active-mini-contest";
import { getTodaysContest } from "../utils/contest-today";

const element = $("#contestBestScore");
const valueElement = element.find(".contestBestScoreValue");
const detailsElement = element.find(".contestBestScoreDetails");

function render(summary: ContestResultSummary | null): void {
  if (summary === null) {
    valueElement.text("—");
    detailsElement.text("");
    return;
  }
  valueElement.text(`${summary.wpm} wpm`);
  // cpm is characters per minute, the same 5 characters per word as wpm
  detailsElement.text(
    `${Math.round(summary.acc)}% acc · ${Math.round(summary.wpm * 5)} cpm`,
  );
}

export async function refresh(): Promise<void> {
  const miniContest = ActiveMiniContest.get();
  if (miniContest !== null) {
    const response = await Ape.miniContests.getBestResult({
      params: { slug: miniContest.slug },
    });
    render(response.status === 200 ? response.body.data : null);
    return;
  }

  const contest = await getTodaysContest();
  if (contest === null) {
    render(null);
    return;
  }

  const response = await Ape.contests.getTodayBestResult();
  if (response.status === 200) {
    render(response.body.data);
    return;
  }

  render(null);
}

export function update(summary: ContestResultSummary): void {
  render(summary);
}

export function show(): void {
  element.removeClass("hidden");
}

export function hide(): void {
  element.addClass("hidden");
  render(null);
}
