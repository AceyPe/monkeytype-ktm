import * as DB from "../db";
import * as AccountView from "../states/account-view";
import * as ResultFilters from "../elements/account/result-filters";
import * as ThemeColors from "../elements/theme-colors";
import * as ChartController from "../controllers/chart-controller";
import Config, * as UpdateConfig from "../config";
import * as MiniResultChartModal from "../modals/mini-result-chart";
import * as PbTables from "../elements/account/pb-tables";
import * as Focus from "../test/focus";
import * as TodayTracker from "../test/today-tracker";
import * as Notifications from "../elements/notifications";
import Page from "./page";
import * as DateTime from "../utils/date-and-time";
import * as Misc from "../utils/misc";
import * as Arrays from "../utils/arrays";
import * as Numbers from "@monkeytype/util/numbers";
import { get as getTypingSpeedUnit } from "../utils/typing-speed-units";
import * as Profile from "../elements/profile";
import { format } from "date-fns/format";
import * as ConnectionState from "../states/connection";
import * as Skeleton from "../utils/skeleton";
import type { ScaleChartOptions, LinearScaleOptions } from "chart.js";
import * as ConfigEvent from "../observables/config-event";
import * as ActivePage from "../states/active-page";
import * as AccountAdminNotes from "../elements/account-admin-notes";
import { MAX_BULK_HIDDEN_RESULTS } from "@monkeytype/contracts/results";
import { getAuthenticatedUser, getPublicProfileDisplayName } from "../firebase";
import * as Loader from "../elements/loader";
import * as ResultBatches from "../elements/result-batches";
import Format from "../utils/format";
import * as TestActivity from "../elements/test-activity";
import { ChartData } from "@monkeytype/schemas/results";
import { Mode, Mode2, Mode2Custom } from "@monkeytype/schemas/shared";
import { ResultFiltersGroupItem } from "@monkeytype/schemas/users";
import { findLineByLeastSquares } from "../utils/numbers";
import defaultResultFilters from "../constants/default-result-filters";
import { SnapshotResult } from "../constants/default-snapshot";
import Ape from "../ape";
import { AccountChart } from "@monkeytype/schemas/configs";
import { SortedTableWithLimit } from "../utils/sorted-table";

let filterDebug = false;
//toggle filterdebug
export function toggleFilterDebug(): void {
  filterDebug = !filterDebug;
  if (filterDebug) {
    console.log("filterDebug is on");
  }
}

let filteredResults: SnapshotResult<Mode>[] = [];

/** "all", "practice" or "contest:<id>": the history's type filter. */
let typeFilter = "all";

function resultTypeKey(result: SnapshotResult<Mode>): string {
  return result.contest === undefined
    ? "practice"
    : `contest:${result.contest.id}`;
}

const PARTIAL_EMPTY_CELL = "-";

/** A contest attempt restored without its stats, see Result.partial. */
function isPartialResult(result: SnapshotResult<Mode>): boolean {
  return result.partial === true;
}

function resultTypeLabel(result: SnapshotResult<Mode>): string {
  return result.contest?.title ?? "practice";
}

/** Lists practice and every contest found in the loaded results. */
/** Hidden from the user (by an admin or the anticheat review); only admins get these. */
function isHiddenResult(result: SnapshotResult<Mode>): boolean {
  return result.hidden !== undefined;
}

/** Admin view: the tests ticked for hiding or unhiding at once, by result id. */
const selectedResultIds = new Set<string>();
let selectionUid: string | undefined = undefined;
let lastToggledResultId: string | undefined = undefined;

/** Drops the selection when the admin moves to another user. */
function syncSelectionWithViewedUser(): void {
  const uid = AccountView.getViewedUid();
  if (uid === selectionUid) return;
  selectionUid = uid;
  selectedResultIds.clear();
  lastToggledResultId = undefined;
}

/** Admin view only: the box that ticks the result, then the button that hides it or shows it again. */
function hideButtonHtml(result: SnapshotResult<Mode>): string {
  if (!AccountView.isViewingOtherUser()) return "";
  const checked = selectedResultIds.has(result._id) ? "checked" : "";
  return `<div class="resultAdminCell"><label class="resultSelect"><input type="checkbox" class="resultSelectBox" data-result-id="${result._id}" ${checked} /></label>${singleHideButtonHtml(result)}</div>`;
}

function singleHideButtonHtml(result: SnapshotResult<Mode>): string {
  if (isHiddenResult(result)) {
    const why =
      result.hidden?.by === "anticheat"
        ? " (rejected by the anti-cheat review)"
        : "";
    return `<button class="resultHideButton hiddenResult" data-result-id="${result._id}" aria-label="Hidden from the user, their stats and the leaderboards${why}. Click to show it again." data-balloon-pos="up" data-balloon-length="large"><i class="fas fa-fw fa-eye-slash"></i> unhide</button>`;
  }
  return `<button class="resultHideButton" data-result-id="${result._id}" aria-label="Hide from the user, their stats and the leaderboards (admins still see it)" data-balloon-pos="up" data-balloon-length="large"><i class="fas fa-fw fa-eye-slash"></i> hide</button>`;
}

function updateTypeFilterOptions(results: SnapshotResult<Mode>[]): void {
  const contests = new Map<string, string>();
  for (const result of results) {
    if (result.contest !== undefined) {
      contests.set(resultTypeKey(result), result.contest.title);
    }
  }
  if (typeFilter !== "all" && typeFilter !== "practice") {
    if (!contests.has(typeFilter)) typeFilter = "all";
  }

  const select = $(".pageAccount .group.aboveHistory .typeFilter");
  select.empty();
  select.append($("<option>").val("all").text("all types"));
  select.append($("<option>").val("practice").text("practice"));
  for (const [key, title] of contests) {
    select.append($("<option>").val(key).text(title));
  }
  select.val(typeFilter);
}
let visibleTableLines = 0;
let testActivityEl: HTMLElement | null;
let historyTable: SortedTableWithLimit<SnapshotResult<Mode>>;

function loadMoreLines(lineIndex?: number): void {
  if (filteredResults === undefined || filteredResults.length === 0) return;
  let newVisibleLines;
  if (Numbers.isSafeNumber(lineIndex) && lineIndex > visibleTableLines) {
    newVisibleLines = Math.ceil(lineIndex / 10) * 10;
  } else {
    newVisibleLines = visibleTableLines + 10;
  }

  visibleTableLines = newVisibleLines;
  if (visibleTableLines >= filteredResults.length) {
    $(".pageAccount .loadMoreButton").addClass("hidden");
  } else {
    $(".pageAccount .loadMoreButton").removeClass("hidden");
  }

  historyTable.setLimit(newVisibleLines);
  historyTable.updateBody();
  updateBulkHideBar();
}

function buildResultRow(result: SnapshotResult<Mode>): HTMLTableRowElement {
  let diff = result.difficulty;
  if (diff === undefined) {
    diff = "normal";
  }

  let icons = `<span aria-label="${result.language?.replace(
    "_",
    " ",
  )}" data-balloon-pos="up"><i class="fas fa-fw fa-globe-americas"></i></span>`;

  if (diff === "normal") {
    icons += `<span aria-label="${result.difficulty}" data-balloon-pos="up"><i class="far fa-fw fa-star"></i></span>`;
  } else if (diff === "expert") {
    icons += `<span aria-label="${result.difficulty}" data-balloon-pos="up"><i class="fas fa-fw fa-star-half-alt"></i></span>`;
  } else if (diff === "master") {
    icons += `<span aria-label="${result.difficulty}" data-balloon-pos="up"><i class="fas fa-fw fa-star"></i></span>`;
  }

  if (result.punctuation) {
    icons += `<span aria-label="punctuation" data-balloon-pos="up"><i class="fas fa-fw fa-at"></i></span>`;
  }

  if (result.numbers) {
    icons += `<span aria-label="numbers" data-balloon-pos="up"><i class="fas fa-fw fa-hashtag"></i></span>`;
  }

  if (result.blindMode) {
    icons += `<span aria-label="blind mode" data-balloon-pos="up"><i class="fas fa-fw fa-eye-slash"></i></span>`;
  }

  if (result.lazyMode) {
    icons += `<span aria-label="lazy mode" data-balloon-pos="up"><i class="fas fa-fw fa-couch"></i></span>`;
  }

  if (result.funbox !== undefined && result.funbox.length > 0) {
    icons += `<span aria-label="${result.funbox
      .map((it) => it.replace(/_/g, " "))
      .join(
        ", ",
      )}" data-balloon-pos="up"><i class="fas fa-gamepad"></i></span>`;
  }

  if (result.chartData === "toolong" || result.testDuration > 122) {
    icons += `<span class="miniResultChartButton disabled" aria-label="Graph history is not available for long tests" data-balloon-pos="up"><i class="fas fa-fw fa-chart-line"></i></span>`;
  } else {
    icons += `<span class="miniResultChartButton" aria-label="View graph" data-balloon-pos="up"><i class="fas fa-fw fa-chart-line"></i></span>`;
  }

  let tagNames = "no tags";

  if (result.tags !== undefined && result.tags.length > 0) {
    tagNames = "";
    result.tags.forEach((tag) => {
      AccountView.getAccountSnapshot()?.tags?.forEach((snaptag) => {
        if (tag === snaptag._id) {
          tagNames += snaptag.display + ", ";
        }
      });
    });
    tagNames = tagNames.substring(0, tagNames.length - 2);
  }

  let restags;
  if (result.tags === undefined) {
    restags = "[]";
  } else {
    restags = JSON.stringify(result.tags);
  }

  const isActive = result.tags !== undefined && result.tags.length > 0;
  const icon =
    result.tags !== undefined && result.tags.length > 1 ? "fa-tags" : "fa-tag";

  const resultTagsButton = AccountView.isViewingOtherUser()
    ? `<span class="resultTagsReadOnly ${
        isActive ? "active" : ""
      }" aria-label="${tagNames}" data-balloon-pos="up"><i class="fas fa-fw ${icon}"></i></span>`
    : `<button class="textButton resultEditTagsButton ${
        isActive ? "active" : ""
      }" data-result-id="${
        result._id
      }" data-tags='${restags}' aria-label="${tagNames}" data-balloon-pos="up"><i class="fas fa-fw ${icon}"></i></button>`;

  let pb = "";
  if (result.isPb) {
    pb = '<i class="fas fa-crown"></i>';
  } else {
    pb = "";
  }

  const mode2 = result.mode === "custom" ? "" : result.mode2;

  const date = new Date(result.timestamp);

  const element = document.createElement("tr");
  element.classList.add("resultRow");
  element.dataset["id"] = result._id;
  if (isHiddenResult(result)) element.classList.add("hiddenResult");
  const hideButton = hideButtonHtml(result);

  if (isPartialResult(result)) {
    // only the time, the mode and sometimes the wpm of this attempt are known
    const wpm = result.wpm as number | undefined;
    element.classList.add("partialResult");
    element.innerHTML = `
    <td></td>
    <td>${
      wpm === undefined
        ? PARTIAL_EMPTY_CELL
        : Format.typingSpeed(wpm, { showDecimalPlaces: true })
    }</td>
    <td>${PARTIAL_EMPTY_CELL}</td>
    <td>${PARTIAL_EMPTY_CELL}</td>
    <td>${PARTIAL_EMPTY_CELL}</td>
    <td>${PARTIAL_EMPTY_CELL}</td>
    <td>${result.mode} ${mode2}</td>
    <td class="infoIcons"><span class="miniResultChartButton" aria-label="View graph" data-balloon-pos="up"><i class="fas fa-fw fa-chart-line"></i></span></td>
    <td>${resultTagsButton}</td>
    <td class="resultType">${Misc.escapeHTML(resultTypeLabel(result))}</td>
    <td>${format(date, "dd MMM yyyy")}<br>
    ${format(date, "HH:mm")}
    </td>
    <td class="adminOnlyColumn">${hideButton}</td>
    `;
    return element;
  }

  const charStats = result.charStats.join("/");

  element.innerHTML = `
    <td>${pb}</td>
    <td>${Format.typingSpeed(result.wpm, { showDecimalPlaces: true })}</td>
    <td>${Format.typingSpeed(result.rawWpm, { showDecimalPlaces: true })}</td>
    <td>${Format.percentage(result.acc, { showDecimalPlaces: true })}</td>
    <td>${Format.percentage(result.consistency, {
      showDecimalPlaces: true,
    })}</td>
    <td>${charStats}</td>
    <td>${result.mode} ${mode2}</td>
    <td class="infoIcons">${icons}</td>
    <td>${resultTagsButton}</td>
    <td class="resultType">${Misc.escapeHTML(resultTypeLabel(result))}</td>
    <td>${format(date, "dd MMM yyyy")}<br>
    ${format(date, "HH:mm")}
    </td>
    <td class="adminOnlyColumn">${hideButton}</td>
    `;

  return element;
}

async function updateChartColors(): Promise<void> {
  await ChartController.accountHistory.updateColors();
  await Misc.sleep(0);
  await ChartController.accountActivity.updateColors();
  await Misc.sleep(0);
  await ChartController.accountHistogram.updateColors();
  await Misc.sleep(0);
}

function reset(): void {
  historyTable.setData([]);
  historyTable.updateBody();
  selectedResultIds.clear();
  updateBulkHideBar();

  ChartController.accountHistogram.getDataset("count").data = [];
  ChartController.accountActivity.getDataset("count").data = [];
  ChartController.accountActivity.getDataset("avgWpm").data = [];
  ChartController.accountHistory.getDataset("wpm").data = [];
  ChartController.accountHistory.getDataset("pb").data = [];
  ChartController.accountHistory.getDataset("acc").data = [];
  ChartController.accountHistory.getDataset("wpmAvgTen").data = [];
  ChartController.accountHistory.getDataset("accAvgTen").data = [];
  ChartController.accountHistory.getDataset("wpmAvgHundred").data = [];
  ChartController.accountHistory.getDataset("accAvgHundred").data = [];
}

let totalSecondsFiltered = 0;
let chartData: ChartController.HistoryChartData[] = [];
let accChartData: ChartController.AccChartData[] = [];

async function fillContent(): Promise<void> {
  console.log("updating account page");
  ThemeColors.update();

  const snapshot = AccountView.getAccountSnapshot();
  if (!snapshot) return;

  PbTables.update(snapshot.personalBests);
  await Profile.update("account", snapshot);

  TestActivity.init(
    testActivityEl as HTMLElement,
    snapshot.testActivity,
    new Date(snapshot.addedAt),
  );
  void ResultBatches.update();

  chartData = [];
  accChartData = [];
  const wpmChartData: number[] = [];
  visibleTableLines = 0;

  let topWpm = 0;
  let topMode = "";
  let testRestarts = 0;
  let totalWpm = 0;
  let testCount = 0;

  let last10 = 0;
  let wpmLast10total = 0;

  let topAcc = 0;
  let totalAcc = 0;
  let totalAcc10 = 0;

  const rawWpm = {
    total: 0,
    count: 0,
    last10Total: 0,
    last10Count: 0,
    max: 0,
  };

  let totalEstimatedWords = 0;

  // let totalSeconds = 0;
  totalSecondsFiltered = 0;

  let topCons = 0;
  let totalCons = 0;
  let totalCons10 = 0;
  let consCount = 0;

  type ActivityChartData = Record<
    number,
    {
      restarts: number;
      amount: number;
      time: number;
      maxWpm: number;
      totalWpm: number;
      totalAcc: number;
      totalCon: number;
    }
  >;

  const activityChartData: ActivityChartData = {};
  const histogramChartData: number[] = [];
  const typingSpeedUnit = getTypingSpeedUnit(Config.typingSpeedUnit);

  filteredResults = [];
  $(".pageAccount .history table tbody").empty();
  updateTypeFilterOptions(AccountView.getAccountSnapshot()?.results ?? []);

  AccountView.getAccountSnapshot()?.results?.forEach((result) => {
    // totalSeconds += tt;

    //apply filters
    try {
      if (typeFilter !== "all" && resultTypeKey(result) !== typeFilter) {
        if (filterDebug) {
          console.log(`skipping result due to type filter`, result);
        }
        return;
      }

      if (!ResultFilters.getFilter("pb", result.isPb ? "yes" : "no")) {
        if (filterDebug) {
          console.log(`skipping result due to pb filter`, result);
        }
        return;
      }

      let resdiff = result.difficulty;
      if (resdiff === undefined) {
        resdiff = "normal";
      }
      if (!ResultFilters.getFilter("difficulty", resdiff)) {
        if (filterDebug) {
          console.log(`skipping result due to difficulty filter`, result);
        }
        return;
      }
      if (!ResultFilters.getFilter("mode", result.mode)) {
        if (filterDebug) {
          console.log(`skipping result due to mode filter`, result);
        }
        return;
      }

      if (result.mode === "time") {
        let timefilter: Mode2<"time"> | "custom" = "custom";
        if (
          ["15", "30", "60", "120"].includes(
            `${result.mode2}`, //legacy results could have a number in mode2
          )
        ) {
          timefilter = `${result.mode2}` as `${number}`;
        }
        if (
          !ResultFilters.getFilter(
            "time",
            timefilter as "custom" | "15" | "30" | "60" | "120",
          )
        ) {
          if (filterDebug) {
            console.log(`skipping result due to time filter`, result);
          }
          return;
        }
      } else if (result.mode === "words") {
        let wordfilter: Mode2Custom<"words"> = "custom";
        if (
          ["10", "25", "50", "100", "200"].includes(
            `${result.mode2}`, //legacy results could have a number in mode2
          )
        ) {
          wordfilter = `${result.mode2}` as `${number}`;
        }
        if (
          !ResultFilters.getFilter(
            "words",
            wordfilter as "custom" | "10" | "25" | "50" | "100",
          )
        ) {
          if (filterDebug) {
            console.log(`skipping result due to word filter`, result);
          }
          return;
        }
      }

      if (result.quoteLength !== null) {
        let filter: keyof typeof defaultResultFilters.quoteLength | undefined =
          undefined;
        if (result.quoteLength === 0) {
          filter = "short";
        } else if (result.quoteLength === 1) {
          filter = "medium";
        } else if (result.quoteLength === 2) {
          filter = "long";
        } else if (result.quoteLength === 3) {
          filter = "too long";
        }
        if (
          filter !== undefined &&
          !ResultFilters.getFilter("quoteLength", filter)
        ) {
          if (filterDebug) {
            console.log(`skipping result due to quoteLength filter`, result);
          }
          return;
        }
      }

      let langFilter = ResultFilters.getFilter("language", result.language);

      if (
        //legacy value for english_1k
        (result.language as string) === "english_expanded" &&
        ResultFilters.getFilter("language", "english_1k")
      ) {
        langFilter = true;
      }
      if (!langFilter) {
        if (filterDebug) {
          console.log(`skipping result due to language filter`, result);
        }
        return;
      }

      let puncfilter: ResultFiltersGroupItem<"punctuation"> = "off";
      if (result.punctuation) {
        puncfilter = "on";
      }
      if (!ResultFilters.getFilter("punctuation", puncfilter)) {
        if (filterDebug) {
          console.log(`skipping result due to punctuation filter`, result);
        }
        return;
      }

      let numfilter: ResultFiltersGroupItem<"numbers"> = "off";
      if (result.numbers) {
        numfilter = "on";
      }
      if (!ResultFilters.getFilter("numbers", numfilter)) {
        if (filterDebug) {
          console.log(`skipping result due to numbers filter`, result);
        }
        return;
      }

      if (result.funbox === undefined || result.funbox.length === 0) {
        if (!ResultFilters.getFilter("funbox", "none")) {
          if (filterDebug) {
            console.log(`skipping result due to funbox filter`, result);
          }
          return;
        }
      } else {
        let counter = 0;
        for (const f of result.funbox) {
          if (ResultFilters.getFilter("funbox", f)) {
            counter++;
            break;
          }
        }
        if (counter === 0) {
          if (filterDebug) {
            console.log(`skipping result due to funbox filter`, result);
          }
          return;
        }
      }

      let tagHide = true;
      if (result.tags === undefined || result.tags.length === 0) {
        //no tags, show when no tag is enabled
        if ((AccountView.getAccountSnapshot()?.tags?.length ?? 0) > 0) {
          if (ResultFilters.getFilter("tags", "none")) tagHide = false;
        } else {
          tagHide = false;
        }
      } else {
        //tags exist
        const validTags = AccountView.getAccountSnapshot()?.tags?.map(
          (t) => t._id,
        );

        if (validTags === undefined) return;

        result.tags.forEach((tag) => {
          //check if i even need to check tags anymore
          if (!tagHide) return;
          //check if tag is valid
          if (validTags?.includes(tag)) {
            //tag valid, check if filter is on
            if (ResultFilters.getFilter("tags", tag)) tagHide = false;
          } else {
            //tag not found in valid tags, meaning probably deleted
            if (ResultFilters.getFilter("tags", "none")) tagHide = false;
          }
        });
      }

      if (tagHide) {
        if (filterDebug) {
          console.log(`skipping result due to tag filter`, result);
        }
        return;
      }

      const timeSinceTest = Math.abs(result.timestamp - Date.now()) / 1000;

      let datehide = true;

      if (
        ResultFilters.getFilter("date", "all") ||
        (ResultFilters.getFilter("date", "last_day") &&
          timeSinceTest <= 86400) ||
        (ResultFilters.getFilter("date", "last_week") &&
          timeSinceTest <= 604800) ||
        (ResultFilters.getFilter("date", "last_month") &&
          timeSinceTest <= 2592000) ||
        (ResultFilters.getFilter("date", "last_3months") &&
          timeSinceTest <= 7776000)
      ) {
        datehide = false;
      }

      if (datehide) {
        if (filterDebug) {
          console.log(`skipping result due to date filter`, result);
        }
        return;
      }

      filteredResults.push(result);
    } catch (e) {
      Notifications.add(
        "Something went wrong when filtering. Resetting filters.",
        0,
      );
      console.log(result);
      console.error(e);
      ResultFilters.reset();
      ResultFilters.updateActive();
      void update();
      return;
    }
    //filters done
    //=======================================

    // listed in the table, but it has no stats for the averages and charts
    if (isPartialResult(result)) return;
    // hidden results are listed for admins but never counted
    if (isHiddenResult(result)) return;

    totalEstimatedWords += Math.round((result.wpm / 60) * result.testDuration);

    const resultDate = new Date(result.timestamp);
    resultDate.setSeconds(0);
    resultDate.setMinutes(0);
    resultDate.setHours(0);
    resultDate.setMilliseconds(0);
    const resultTimestamp = resultDate.getTime();

    const dataForTimestamp = activityChartData[resultTimestamp];

    if (dataForTimestamp !== undefined) {
      dataForTimestamp.amount++;
      dataForTimestamp.restarts += result.restartCount ?? 0;
      dataForTimestamp.time +=
        result.testDuration +
        (result.incompleteTestSeconds ?? 0) -
        (result.afkDuration ?? 0);
      if (result.wpm > dataForTimestamp.maxWpm) {
        dataForTimestamp.maxWpm = result.wpm;
      }
      dataForTimestamp.totalWpm += result.wpm;
      dataForTimestamp.totalAcc += result.acc;
      dataForTimestamp.totalCon += result.consistency ?? 0;
    } else {
      activityChartData[resultTimestamp] = {
        amount: 1,
        restarts: result.restartCount ?? 0,
        time:
          result.testDuration +
          (result.incompleteTestSeconds ?? 0) -
          (result.afkDuration ?? 0),
        maxWpm: result.wpm,
        totalWpm: result.wpm,
        totalAcc: result.acc,
        totalCon: result.consistency ?? 0,
      };
    }

    const bucketSize = typingSpeedUnit.histogramDataBucketSize;
    const bucket = Math.floor(
      Math.round(typingSpeedUnit.fromWpm(result.wpm)) / bucketSize,
    );

    //grow array if needed
    if (histogramChartData.length <= bucket) {
      for (let i = histogramChartData.length; i <= bucket; i++) {
        histogramChartData.push(0);
      }
    }
    (histogramChartData[bucket] as number)++;

    let tt = 0;
    if (
      result.testDuration === undefined &&
      result.mode2 !== "custom" &&
      result.mode2 !== "zen"
    ) {
      //test finished before testDuration field was introduced - estimate
      if (result.mode === "time") {
        tt = parseInt(result.mode2);
      } else if (result.mode === "words") {
        tt = (parseInt(result.mode2) / result.wpm) * 60;
      }
    } else {
      tt = parseFloat(result.testDuration as unknown as string); //legacy results could have a string here
    }
    if (result.incompleteTestSeconds !== undefined) {
      tt += result.incompleteTestSeconds;
    } else if (result.restartCount !== undefined && result.restartCount > 0) {
      tt += (tt / 4) * result.restartCount;
    }

    // if (result.incompleteTestSeconds !== undefined) {
    //   tt += result.incompleteTestSeconds;
    // } else if (result.restartCount !== undefined && result.restartCount > 0) {
    //   tt += (tt / 4) * result.restartCount;
    // }
    totalSecondsFiltered += tt;

    if (last10 < 10) {
      last10++;
      wpmLast10total += result.wpm;
      totalAcc10 += result.acc;
      if (result.consistency !== undefined) {
        totalCons10 += result.consistency;
      }
    }
    testCount++;

    if (result.consistency !== undefined) {
      consCount++;
      totalCons += result.consistency;
      if (result.consistency > topCons) {
        topCons = result.consistency;
      }
    }

    if (result.rawWpm !== null) {
      if (rawWpm.last10Count < 10) {
        rawWpm.last10Count++;
        rawWpm.last10Total += result.rawWpm;
      }
      rawWpm.total += result.rawWpm;
      rawWpm.count++;
      if (result.rawWpm > rawWpm.max) {
        rawWpm.max = result.rawWpm;
      }
    }

    if (result.acc > topAcc) {
      topAcc = result.acc;
    }

    totalAcc += result.acc;

    if (result.restartCount !== undefined) {
      testRestarts += result.restartCount;
    }

    chartData.push({
      x: filteredResults.length,
      y: Numbers.roundTo2(typingSpeedUnit.fromWpm(result.wpm)),
      wpm: Numbers.roundTo2(typingSpeedUnit.fromWpm(result.wpm)),
      acc: result.acc,
      mode: result.mode,
      mode2: result.mode2,
      punctuation: result.punctuation,
      language: result.language,
      timestamp: result.timestamp,
      difficulty: result.difficulty,
      raw: Numbers.roundTo2(typingSpeedUnit.fromWpm(result.rawWpm)),
      isPb: result.isPb ?? false,
    });

    wpmChartData.push(result.wpm);

    accChartData.push({
      x: filteredResults.length,
      y: result.acc,
      errorRate: 100 - result.acc,
    });

    if (result.wpm > topWpm) {
      topWpm = result.wpm;
      if (result.mode === "custom") {
        topMode = result.mode;
      } else {
        const puncsctring = result.punctuation ? ",<br>with punctuation" : "";
        const numbsctring = result.numbers ? ",<br>with numbers" : "";
        topMode = result.mode + " " + result.mode2 + puncsctring + numbsctring;
      }
    }

    totalWpm += result.wpm;
  });

  historyTable.setData(filteredResults);
  updateBulkHideBar();

  $(".pageAccount .group.history table thead tr td:nth-child(2)").text(
    Config.typingSpeedUnit,
  );

  await Misc.sleep(0);
  loadMoreLines();
  ////////

  const activityChartData_timeAndAmount: ChartController.ActivityChartDataPoint[] =
    [];
  const activityChartData_avgWpm: ChartController.ActivityChartDataPoint[] = [];
  const wpmStepSize = typingSpeedUnit.historyStepSize;

  // let lastTimestamp = 0;
  for (const date of Object.keys(activityChartData)) {
    const dateInt = parseInt(date);
    const dataPoint = activityChartData[dateInt];

    if (dataPoint === undefined) continue;

    activityChartData_timeAndAmount.push({
      x: dateInt,
      y: dataPoint.time / 60,
      amount: dataPoint.amount,
      restarts: dataPoint.restarts,
      maxWpm: Numbers.roundTo2(typingSpeedUnit.fromWpm(dataPoint.maxWpm)),
      avgWpm: Numbers.roundTo2(dataPoint.totalWpm / dataPoint.amount),
      avgAcc: Numbers.roundTo2(dataPoint.totalAcc / dataPoint.amount),
      avgCon: Numbers.roundTo2(dataPoint.totalCon / dataPoint.amount),
    });
    activityChartData_avgWpm.push({
      x: dateInt,
      y: Numbers.roundTo2(
        typingSpeedUnit.fromWpm(dataPoint.totalWpm) / dataPoint.amount,
      ),
    });
  }

  const accountActivityScaleOptions = (
    ChartController.accountActivity.options as ScaleChartOptions<"bar" | "line">
  ).scales;

  const accountActivityAvgWpmOptions = accountActivityScaleOptions[
    "avgWpm"
  ] as LinearScaleOptions;

  accountActivityAvgWpmOptions.title.text = "Average " + Config.typingSpeedUnit;
  accountActivityAvgWpmOptions.ticks.stepSize = wpmStepSize;

  ChartController.accountActivity.getDataset("count").data =
    activityChartData_timeAndAmount;
  ChartController.accountActivity.getDataset("avgWpm").data =
    activityChartData_avgWpm;

  const histogramChartDataBucketed: { x: number; y: number }[] = [];
  const labels: string[] = [];

  const bucketSize = typingSpeedUnit.histogramDataBucketSize;
  const bucketSizeUpperBound = bucketSize - (bucketSize <= 1 ? 0.01 : 1);

  histogramChartData.forEach((amount: number, i: number) => {
    const bucket = i * bucketSize;
    labels.push(`${bucket} - ${bucket + bucketSizeUpperBound}`);
    histogramChartDataBucketed.push({
      x: bucket,
      y: amount,
    });
  });

  ChartController.accountHistogram.data.labels = labels;
  ChartController.accountHistogram.getDataset("count").data =
    histogramChartDataBucketed;

  const accountHistoryScaleOptions = (
    ChartController.accountHistory.options as ScaleChartOptions<"line">
  ).scales;

  const accountHistoryWpmOptions = accountHistoryScaleOptions[
    "wpm"
  ] as LinearScaleOptions;
  accountHistoryWpmOptions.title.text = typingSpeedUnit.fullUnitString;

  if (chartData.length > 0) {
    // get pb points
    let currentPb = 0;
    const pb: { x: number; y: number }[] = [];

    for (let i = chartData.length - 1; i >= 0; i--) {
      const a = chartData[i] as ChartController.HistoryChartData;
      if (a.y > currentPb) {
        currentPb = a.y;
        pb.push(a);
      }
    }

    // add last point to pb
    pb.push({
      x: 1,
      y: Arrays.lastElementFromArray(pb)?.y as number,
    });

    const avgTen = [];
    const avgTenAcc = [];
    const avgHundred = [];
    const avgHundredAcc = [];

    for (let i = 0; i < chartData.length; i++) {
      // calculate averages of 10
      const subsetTen = chartData.slice(i, i + 10);
      const accSubsetTen = accChartData.slice(i, i + 10);
      const avgTenValue =
        subsetTen.reduce((acc, { y }) => acc + y, 0) / subsetTen.length;
      const accAvgTenValue =
        accSubsetTen.reduce((acc, { y }) => acc + y, 0) / accSubsetTen.length;

      avgTen.push({ x: i + 1, y: avgTenValue });
      avgTenAcc.push({ x: i + 1, y: accAvgTenValue });

      // calculate averages of 100
      const subsetHundred = chartData.slice(i, i + 100);
      const accSubsetHundred = accChartData.slice(i, i + 100);
      const avgHundredValue =
        subsetHundred.reduce((acc, { y }) => acc + y, 0) / subsetHundred.length;
      const accAvgHundredValue =
        accSubsetHundred.reduce((acc, { y }) => acc + y, 0) /
        accSubsetHundred.length;
      avgHundred.push({ x: i + 1, y: avgHundredValue });
      avgHundredAcc.push({ x: i + 1, y: accAvgHundredValue });
    }

    ChartController.accountHistory.getDataset("wpm").data = chartData;
    ChartController.accountHistory.getDataset("pb").data = pb;
    ChartController.accountHistory.getDataset("acc").data = accChartData;
    ChartController.accountHistory.getDataset("wpmAvgTen").data = avgTen;
    ChartController.accountHistory.getDataset("accAvgTen").data = avgTenAcc;
    ChartController.accountHistory.getDataset("wpmAvgHundred").data =
      avgHundred;
    ChartController.accountHistory.getDataset("accAvgHundred").data =
      avgHundredAcc;

    ChartController.accountHistory.getScale("x").max = chartData.length + 1;
  }

  const wpms = chartData.map((r) => r.y);
  const minWpm = Math.min(...wpms);
  const maxWpm = Math.max(...wpms);
  const minWpmChartVal = isFinite(minWpm) ? minWpm : 0;
  const maxWpmChartVal = isFinite(maxWpm) ? maxWpm : 0;
  const maxWpmChartValWithBuffer =
    Math.floor(maxWpmChartVal) +
    (wpmStepSize - (Math.floor(maxWpmChartVal) % wpmStepSize));

  // let accuracies = accChartData.map((r) => r.y);
  accountHistoryWpmOptions.max = maxWpmChartValWithBuffer;

  accountHistoryWpmOptions.ticks.stepSize = wpmStepSize;

  ChartController.accountHistory.getScale("pb").max = maxWpmChartValWithBuffer;
  ChartController.accountHistory.getScale("wpmAvgTen").max =
    maxWpmChartValWithBuffer;
  ChartController.accountHistory.getScale("wpmAvgHundred").max =
    maxWpmChartValWithBuffer;

  if (!Config.startGraphsAtZero) {
    const minWpmChartValFloor =
      Math.floor(minWpmChartVal / wpmStepSize) * wpmStepSize;

    ChartController.accountHistory.getScale("wpm").min = minWpmChartValFloor;
    ChartController.accountHistory.getScale("pb").min = minWpmChartValFloor;
    ChartController.accountHistory.getScale("wpmAvgTen").min =
      minWpmChartValFloor;
    ChartController.accountHistory.getScale("wpmAvgHundred").min =
      minWpmChartValFloor;
  } else {
    ChartController.accountHistory.getScale("wpm").min = 0;
    ChartController.accountHistory.getScale("pb").min = 0;
    ChartController.accountHistory.getScale("wpmAvgTen").min = 0;
    ChartController.accountHistory.getScale("wpmAvgHundred").min = 0;
  }

  if (chartData === undefined || chartData.length === 0) {
    $(".pageAccount .group.noDataError").removeClass("hidden");
    $(".pageAccount .group.chart").addClass("hidden");
    $(".pageAccount .group.dailyActivityChart").addClass("hidden");
    $(".pageAccount .group.histogramChart").addClass("hidden");
    $(".pageAccount .group.aboveHistory").addClass("hidden");
    $(".pageAccount .group.history").addClass("hidden");
    $(".pageAccount .triplegroup.stats").addClass("hidden");
    $(".pageAccount .group.estimatedWordsTyped").addClass("hidden");
    // partial results have no stats to chart but are still listed
    if (filteredResults.length > 0) {
      $(".pageAccount .group.noDataError").addClass("hidden");
      $(".pageAccount .group.aboveHistory").removeClass("hidden");
      $(".pageAccount .group.history").removeClass("hidden");
    }
  } else {
    $(".pageAccount .group.noDataError").addClass("hidden");
    $(".pageAccount .group.chart").removeClass("hidden");
    $(".pageAccount .group.dailyActivityChart").removeClass("hidden");
    $(".pageAccount .group.histogramChart").removeClass("hidden");
    $(".pageAccount .group.aboveHistory").removeClass("hidden");
    $(".pageAccount .group.history").removeClass("hidden");
    $(".pageAccount .triplegroup.stats").removeClass("hidden");
    $(".pageAccount .group.estimatedWordsTyped").removeClass("hidden");
  }

  $(".pageAccount .timeTotalFiltered .val").text(
    DateTime.secondsToString(Math.round(totalSecondsFiltered), true, true),
  );

  const speedUnit = Config.typingSpeedUnit;

  $(".pageAccount .highestWpm .title").text(`highest ${speedUnit}`);
  $(".pageAccount .highestWpm .val").text(Format.typingSpeed(topWpm));

  $(".pageAccount .averageWpm .title").text(`average ${speedUnit}`);
  $(".pageAccount .averageWpm .val").text(
    Format.typingSpeed(totalWpm / testCount),
  );

  $(".pageAccount .averageWpm10 .title").text(
    `average ${speedUnit} (last 10 tests)`,
  );
  $(".pageAccount .averageWpm10 .val").text(
    Format.typingSpeed(wpmLast10total / last10),
  );

  $(".pageAccount .highestRaw .title").text(`highest raw ${speedUnit}`);
  $(".pageAccount .highestRaw .val").text(Format.typingSpeed(rawWpm.max));

  $(".pageAccount .averageRaw .title").text(`average raw ${speedUnit}`);
  $(".pageAccount .averageRaw .val").text(
    Format.typingSpeed(rawWpm.total / rawWpm.count),
  );

  $(".pageAccount .averageRaw10 .title").text(
    `average raw ${speedUnit} (last 10 tests)`,
  );
  $(".pageAccount .averageRaw10 .val").text(
    Format.typingSpeed(rawWpm.last10Total / rawWpm.last10Count),
  );

  $(".pageAccount .highestWpm .mode").html(topMode);
  $(".pageAccount .testsTaken .val").text(testCount);

  $(".pageAccount .highestAcc .val").text(Format.accuracy(topAcc));
  $(".pageAccount .avgAcc .val").text(Format.accuracy(totalAcc / testCount));
  $(".pageAccount .avgAcc10 .val").text(Format.accuracy(totalAcc10 / last10));

  if (totalCons === 0 || totalCons === undefined) {
    $(".pageAccount .avgCons .val").text("-");
    $(".pageAccount .avgCons10 .val").text("-");
  } else {
    $(".pageAccount .highestCons .val").text(Format.percentage(topCons));

    $(".pageAccount .avgCons .val").text(
      Format.percentage(totalCons / consCount),
    );

    $(".pageAccount .avgCons10 .val").text(
      Format.percentage(totalCons10 / Math.min(last10, consCount)),
    );
  }

  $(".pageAccount .testsStarted .val").text(`${testCount + testRestarts}`);
  $(".pageAccount .testsCompleted .val").text(
    `${testCount}(${Math.floor(
      (testCount / (testCount + testRestarts)) * 100,
    )}%)`,
  );

  $(".pageAccount .testsCompleted .avgres").text(`
    ${(testRestarts / testCount).toFixed(1)} restarts per completed test
  `);

  const wpmPoints = filteredResults
    .filter((r) => !isPartialResult(r))
    .map((r) => r.wpm)
    .reverse();

  const trend = findLineByLeastSquares(wpmPoints);
  if (trend) {
    const wpmChange = trend[1][1] - trend[0][1];
    const wpmChangePerHour = wpmChange * (3600 / totalSecondsFiltered);
    const plus = wpmChangePerHour > 0 ? "+" : "";
    $(".pageAccount .group.chart .below .text").text(
      `Speed change per hour spent typing: ${
        plus + Format.typingSpeed(wpmChangePerHour, { showDecimalPlaces: true })
      } ${Config.typingSpeedUnit}`,
    );
  }
  $(".pageAccount .estimatedWordsTyped .val").text(totalEstimatedWords);

  if (chartData.length || accChartData.length) {
    ChartController.updateAccountChartButtons();
    ChartController.accountHistory.options.animation = false;
    ChartController.accountHistory.update();
    delete ChartController.accountHistory.options.animation;
  }
  await Misc.sleep(0);
  ChartController.accountActivity.update();
  ChartController.accountHistogram.update();
  Focus.set(false);
  $(".page.pageAccount").css("height", "unset"); //weird safari fix
  setTimeout(() => {
    Profile.updateNameFontSize("account");
  }, 0);
}

export async function downloadResults(offset?: number): Promise<void> {
  if (AccountView.isViewingOtherUser()) {
    if (await AccountView.downloadResults(offset)) {
      ResultFilters.updateActive();
    }
    return;
  }

  const results = await DB.getUserResults(offset);
  if (!results && !ConnectionState.get()) {
    Notifications.add("Could not get results - you are offline", -1, {
      duration: 5,
    });
    return;
  }

  TodayTracker.addAllFromToday();
  if (results) {
    ResultFilters.updateActive();
  }
}

async function update(): Promise<void> {
  await downloadResults();
  try {
    await Misc.sleep(0);
    await fillContent();
  } catch (e) {
    console.error(e);
    Notifications.add(`Something went wrong: ${e}`, -1);
  }
}

export function updateTagsForResult(resultId: string, tagIds: string[]): void {
  const tagNames: string[] = [];

  if (tagIds.length > 0) {
    for (const tag of tagIds) {
      AccountView.getAccountSnapshot()?.tags?.forEach((snaptag) => {
        if (tag === snaptag._id) {
          tagNames.push(snaptag.display);
        }
      });
    }
  }

  const el = $(
    `.pageAccount .resultEditTagsButton[data-result-id='${resultId}']`,
  );

  el.attr("data-tags", JSON.stringify(tagIds));

  if (tagIds.length > 0) {
    el.attr("aria-label", tagNames.join(", "));
    el.addClass("active");
    if (tagIds.length > 1) {
      el.html(`<i class="fas fa-fw fa-tags"></i>`);
    } else {
      el.html(`<i class="fas fa-fw fa-tag"></i>`);
    }
  } else {
    el.attr("aria-label", "no tags");
    el.removeClass("active");
    el.html(`<i class="fas fa-fw fa-tag"></i>`);
  }
}

$(".pageAccount button.toggleResultsOnChart").on("click", () => {
  const newValue = [...Config.accountChart] as AccountChart;
  newValue[0] = newValue[0] === "on" ? "off" : "on";
  UpdateConfig.setAccountChart(newValue);
});

$(".pageAccount button.toggleAccuracyOnChart").on("click", () => {
  const newValue = [...Config.accountChart] as AccountChart;
  newValue[1] = newValue[1] === "on" ? "off" : "on";
  UpdateConfig.setAccountChart(newValue);
});

$(".pageAccount button.toggleAverage10OnChart").on("click", () => {
  const newValue = [...Config.accountChart] as AccountChart;
  newValue[2] = newValue[2] === "on" ? "off" : "on";
  UpdateConfig.setAccountChart(newValue);
});

$(".pageAccount button.toggleAverage100OnChart").on("click", () => {
  const newValue = [...Config.accountChart] as AccountChart;
  newValue[3] = newValue[3] === "on" ? "off" : "on";
  UpdateConfig.setAccountChart(newValue);
});

$(".pageAccount .loadMoreButton").on("click", () => {
  loadMoreLines();
});

$(".pageAccount #accountHistoryChart").on("click", () => {
  const index: number = ChartController.accountHistoryActiveIndex;
  loadMoreLines(index);
  if (window === undefined) return;

  const resultId = filteredResults[index]?._id;
  if (resultId === undefined) {
    throw new Error("Cannot find result for index " + index);
  }
  const element = $(`.resultRow[data-id="${resultId}"`);
  $(".resultRow").removeClass("active");

  element[0]?.scrollIntoView({
    block: "center",
  });

  element.addClass("active");
});

$(".pageAccount").on("click", ".miniResultChartButton", async (event) => {
  const target = $(event.currentTarget);
  const resultId: string = target.parents("tr").data("id") as string;
  if (target.hasClass("loading")) return;
  if (target.hasClass("disabled")) return;

  const result = filteredResults.find((it) => it._id === resultId);
  if (result === undefined) return;

  if (isPartialResult(result)) {
    Notifications.add("Data is not available", 0);
    return;
  }

  let chartData = result.chartData as ChartData;

  if (chartData === undefined) {
    //need to load full result
    target.addClass("loading");
    target.attr("aria-label", null);
    target.html('<i class="fas fa-fw fa-spin fa-circle-notch"></i>');
    Loader.show();

    const viewedUid = AccountView.getViewedUid();
    const response =
      viewedUid !== undefined
        ? await Ape.results.getByIdForUserAsAdmin({
            params: { uid: viewedUid, resultId: result._id },
          })
        : await Ape.results.getById({
            params: { resultId: result._id },
          });
    Loader.hide();

    target.html('<i class="fas fa-fw fa-chart-line"></i>');
    target.removeClass("loading");

    if (response.status !== 200) {
      Notifications.add("Error fetching result: " + response.body.message, -1);
      return;
    }

    chartData = response.body.data.chartData as ChartData;

    //update local cache
    result.chartData = chartData;
    const dbResult = AccountView.getAccountSnapshot()?.results?.find(
      (it) => it._id === result._id,
    );
    if (dbResult !== undefined) {
      dbResult["chartData"] = result.chartData;
    }

    if (response.body.data.chartData === "toolong") {
      target.attr(
        "aria-label",
        "Graph history is not available for long tests",
      );
      target.attr("data-baloon-pos", "up");
      target.addClass("disabled");

      Notifications.add("Graph history is not available for long tests", 0);
      return;
    }
  }
  target.attr("aria-label", "View graph");
  MiniResultChartModal.show(chartData);
});

$(".pageAccount .group.topFilters, .pageAccount .filterButtons").on(
  "click",
  "button",
  () => {
    setTimeout(() => {
      void update();
    }, 0);
  },
);

$(".pageAccount .group.presetFilterButtons").on(
  "click",
  ".filterBtns .filterPresets .select-filter-preset",
  async (e) => {
    await ResultFilters.setFilterPreset($(e.target).data("id") as string);
    void update();
  },
);

$(".pageAccount .content .group.aboveHistory .typeFilter").on("change", (e) => {
  typeFilter = ($(e.currentTarget).val() as string | undefined) ?? "all";
  void update();
});

$(".pageAccount .content .group.aboveHistory .exportCSV").on("click", () => {
  void Misc.downloadResultsCSV(filteredResults);
});

$(".pageAccount .profile").on("click", ".details .copyLink", () => {
  const snapshot = AccountView.getAccountSnapshot();
  if (!snapshot) return;
  const { name } = snapshot;
  const url = `${location.origin}/profile/${name}`;

  navigator.clipboard.writeText(url).then(
    function () {
      Notifications.add("URL Copied to clipboard", 0);
    },
    function () {
      alert("Failed to copy using the Clipboard API. Here's the link: " + url);
    },
  );
});

$(".pageAccount button.loadMoreResults").on("click", async () => {
  const offset = AccountView.getAccountSnapshot()?.results?.length ?? 0;

  Loader.show();
  ResultBatches.disableButton();

  await downloadResults(offset);
  await fillContent();
  Loader.hide();
});

/**
 * Hides the result from the viewed user, or shows it again, and updates its
 * row. Returns an error message on failure.
 */
async function setResultHidden(
  result: SnapshotResult<Mode>,
  hide: boolean,
): Promise<string | undefined> {
  const viewedUid = AccountView.getViewedUid();
  if (viewedUid === undefined) return "No user is being viewed";
  const response = await Ape.results.setHiddenAsAdmin({
    params: { uid: viewedUid, resultId: result._id },
    body: { hidden: hide },
  });
  if (response.status !== 200) return response.body.message;

  applyHiddenMark(result, response.body.data.hidden);
  return undefined;
}

/** Records the result's hidden mark from the server and redraws its row. */
function applyHiddenMark(
  result: SnapshotResult<Mode>,
  hidden: SnapshotResult<Mode>["hidden"] | null,
): void {
  if (hidden === null || hidden === undefined) {
    delete result.hidden;
  } else {
    result.hidden = hidden;
    // hiding takes back a personal best it set
    result.isPb = undefined;
  }
  // swap just this row in place instead of re-rendering the whole page
  historyTable.refreshRow(result);
}

const HIDE_CONFIRM_TEXT =
  "The user won't see it any more, and it won't count in their stats, the site stats or any leaderboard. A test still waiting for the anti-cheat review is rejected. Admins still see it here and can show it again.";

function findViewedResult(
  resultId: string | undefined,
): SnapshotResult<Mode> | undefined {
  if (resultId === undefined) return undefined;
  return AccountView.getAccountSnapshot()?.results?.find(
    (it) => it._id === resultId,
  );
}

$(".pageAccount").on("click", ".resultHideButton", async (event) => {
  const target = $(event.currentTarget);
  if (target.prop("disabled") === true) return;
  const result = findViewedResult(target.attr("data-result-id"));
  if (result === undefined) return;
  const hide = !isHiddenResult(result);
  if (hide && !confirm(`Hide this test? ${HIDE_CONFIRM_TEXT}`)) return;

  target.prop("disabled", true);
  Loader.show();
  const error = await setResultHidden(result, hide);
  Loader.hide();
  target.prop("disabled", false);

  if (error !== undefined) {
    Notifications.add(
      `Failed to ${hide ? "hide" : "show"} the test: ${error}`,
      -1,
    );
    return;
  }
  Notifications.add(hide ? "Test hidden" : "Test shown again", 1);
  updateBulkHideBar();
  void AccountAdminNotes.refresh();
});

/** The ticked results that are loaded, in history order. */
function getSelectedResults(): SnapshotResult<Mode>[] {
  const results = AccountView.getAccountSnapshot()?.results ?? [];
  return results.filter((it) => selectedResultIds.has(it._id));
}

function getShownResultIds(): string[] {
  return $(".pageAccount .history tbody .resultSelectBox")
    .toArray()
    .map((el) => el.dataset["resultId"] ?? "")
    .filter((id) => id !== "");
}

/** Shows how many tests are ticked and what can be done with them. */
function updateBulkHideBar(): void {
  syncSelectionWithViewedUser();
  const selected = getSelectedResults();
  const toHide = selected.filter((it) => !isHiddenResult(it)).length;
  const toUnhide = selected.length - toHide;
  const bar = $(".pageAccount .bulkHideBar");
  bar.toggleClass("hidden", selected.length === 0);
  bar
    .find(".count")
    .text(
      `${selected.length} test${selected.length === 1 ? "" : "s"} selected`,
    );
  bar
    .find(".bulkHide")
    .toggleClass("hidden", toHide === 0)
    .find("span")
    .text(`hide ${toHide}`);
  bar
    .find(".bulkUnhide")
    .toggleClass("hidden", toUnhide === 0)
    .find("span")
    .text(`unhide ${toUnhide}`);

  const shown = getShownResultIds();
  const shownSelected = shown.filter((id) => selectedResultIds.has(id)).length;
  const all = $(".pageAccount .history .resultSelectAll");
  all.prop("checked", shown.length > 0 && shownSelected === shown.length);
  all.prop("indeterminate", shownSelected > 0 && shownSelected < shown.length);
}

$(".pageAccount").on("click", ".resultSelectBox", (event) => {
  syncSelectionWithViewedUser();
  const box = event.currentTarget as HTMLInputElement;
  const resultId = box.dataset["resultId"];
  if (resultId === undefined) return;
  const checked = box.checked;

  // shift-click ticks (or unticks) every shown test between this and the last one
  let ids = [resultId];
  const shown = getShownResultIds();
  const from =
    lastToggledResultId !== undefined ? shown.indexOf(lastToggledResultId) : -1;
  const to = shown.indexOf(resultId);
  if (event.shiftKey && from !== -1 && to !== -1) {
    ids = shown.slice(Math.min(from, to), Math.max(from, to) + 1);
  }
  lastToggledResultId = resultId;

  for (const id of ids) {
    if (checked) selectedResultIds.add(id);
    else selectedResultIds.delete(id);
  }
  $(".pageAccount .history tbody .resultSelectBox").each((_, el) => {
    const input = el as HTMLInputElement;
    input.checked = selectedResultIds.has(input.dataset["resultId"] ?? "");
  });
  updateBulkHideBar();
});

$(".pageAccount").on("change", ".resultSelectAll", (event) => {
  syncSelectionWithViewedUser();
  const checked = (event.currentTarget as HTMLInputElement).checked;
  for (const id of getShownResultIds()) {
    if (checked) selectedResultIds.add(id);
    else selectedResultIds.delete(id);
  }
  $(".pageAccount .history tbody .resultSelectBox").prop("checked", checked);
  updateBulkHideBar();
});

$(".pageAccount").on("click", ".bulkHideBar .bulkClear", () => {
  selectedResultIds.clear();
  $(".pageAccount .history tbody .resultSelectBox").prop("checked", false);
  updateBulkHideBar();
});

$(".pageAccount").on(
  "click",
  ".bulkHideBar .bulkHide, .bulkHideBar .bulkUnhide",
  async (event) => {
    const hide = $(event.currentTarget).hasClass("bulkHide");
    const results = getSelectedResults().filter(
      (it) => isHiddenResult(it) !== hide,
    );
    if (results.length === 0) return;
    const count = `${results.length} test${results.length === 1 ? "" : "s"}`;
    if (hide && !confirm(`Hide ${count}? ${HIDE_CONFIRM_TEXT}`)) return;

    const buttons = $(".pageAccount .bulkHideBar button");
    buttons.prop("disabled", true);
    Loader.show();
    let done = 0;
    let firstError: string | undefined = undefined;
    const viewedUid = AccountView.getViewedUid();
    const byId = new Map(results.map((it) => [it._id, it]));
    const ids = [...byId.keys()];
    // one request per batch the server accepts, not one per test
    for (let i = 0; viewedUid !== undefined && i < ids.length; ) {
      const batch = ids.slice(i, i + MAX_BULK_HIDDEN_RESULTS);
      i += MAX_BULK_HIDDEN_RESULTS;
      const response = await Ape.results.setManyHiddenAsAdmin({
        params: { uid: viewedUid },
        body: { resultIds: batch, hidden: hide },
      });
      if (response.status !== 200) {
        firstError ??= response.body.message;
        break;
      }
      for (const item of response.body.data.results) {
        const result = byId.get(item.resultId);
        if (result === undefined) continue;
        if (item.error !== undefined) {
          firstError ??= item.error;
          continue;
        }
        applyHiddenMark(result, item.hidden);
        selectedResultIds.delete(result._id);
        done++;
      }
    }
    Loader.hide();
    buttons.prop("disabled", false);

    const verb = hide ? "hidden" : "shown again";
    if (firstError !== undefined) {
      Notifications.add(
        `${done} of ${results.length} tests ${verb}. Failed: ${firstError}`,
        -1,
      );
    } else {
      Notifications.add(`${done} test${done === 1 ? "" : "s"} ${verb}`, 1);
    }
    updateBulkHideBar();
    void AccountAdminNotes.refresh();
  },
);

/** Marks the page as an admin's read-only view of another user, or clears it. */
function updateAdminViewBanner(): void {
  const viewing = AccountView.isViewingOtherUser();
  const content = $(".pageAccount .content");
  content.find(".adminViewBanner").remove();
  content.toggleClass("adminView", viewing);
  content.find(".profile .editProfileButton").toggleClass("hidden", viewing);
  void AccountAdminNotes.show();

  if (!viewing) return;

  const uid = AccountView.getViewedUid() ?? "";
  const snapshot = AccountView.getAccountSnapshot();
  const name =
    (snapshot !== undefined
      ? getPublicProfileDisplayName({ ...snapshot, uid })
      : "") || "Member";
  const banner = $(
    `<div class="adminViewBanner"><i class="fas icon fa-user-shield"></i><p></p><a class="button" router-link></a></div>`,
  );
  banner.find("p").text(`Admin view: you are viewing ${name}'s account stats`);
  const mongoId = AccountView.getViewedMongoId() ?? "";
  banner
    .find("a")
    .attr(
      "href",
      mongoId !== ""
        ? `/profile/${encodeURIComponent(mongoId)}?id`
        : `/profile/${encodeURIComponent(uid)}?isUid`,
    )
    .text("back to profile");
  content.prepend(banner);
}

ConfigEvent.subscribe((eventKey) => {
  if (ActivePage.get() === "account" && eventKey === "typingSpeedUnit") {
    void update();
  }
});

export const page = new Page<undefined>({
  id: "account",
  element: $(".page.pageAccount"),
  path: "/account",
  loadingOptions: {
    loadingMode: () => {
      if (AccountView.getAccountSnapshot()?.results === undefined) {
        return "sync";
      } else {
        return "none";
      }
    },
    loadingPromise: async () => {
      if (AccountView.getAccountSnapshot() === null) {
        throw new Error(
          "Looks like your account data didn't download correctly. Please refresh the page.<br>If this error persists, please contact support.",
        );
      }
      return downloadResults();
    },
    style: "bar",
    keyframes: [
      {
        percentage: 90,
        durationMs: 2000,
        text: "Downloading results...",
      },
    ],
  },
  afterHide: async (): Promise<void> => {
    reset();
    typeFilter = "all";
    $(".pageAccount .content .adminViewBanner").remove();
    Skeleton.remove("pageAccount");
  },
  beforeShow: async (): Promise<void> => {
    Skeleton.append("pageAccount", "main");
    const snapshot = AccountView.getAccountSnapshot();
    await ResultFilters.appendDropdowns(update);
    ResultFilters.updateActive();
    await Misc.sleep(0);

    testActivityEl = document.querySelector(
      ".page.pageAccount .testActivity",
    ) as HTMLElement;

    TestActivity.initYearSelector(
      testActivityEl,
      "current",
      snapshot !== undefined ? new Date(snapshot.addedAt).getFullYear() : 2020,
    );

    if (historyTable === undefined) {
      historyTable = new SortedTableWithLimit<SnapshotResult<Mode>>({
        limit: 10,
        table: ".pageAccount .content .history table",
        data: filteredResults,
        buildRow: (val) => {
          return buildResultRow(val);
        },
        initialSort: { property: "timestamp", descending: true },
      });
    }

    updateAdminViewBanner();

    await update().then(() => {
      void updateChartColors();
      $(".pageAccount .content .accountVerificatinNotice").remove();
      if (
        !AccountView.isViewingOtherUser() &&
        getAuthenticatedUser()?.emailVerified === false
      ) {
        $(".pageAccount .content").prepend(
          `<div class="accountVerificatinNotice"><i class="fas icon fa-exclamation-triangle"></i><p>Your email address is still not verified</p><button class="sendVerificationEmail">resend verification email</button></div>`,
        );
      }
      ResultBatches.showOrHideIfNeeded();
    });
  },
});

$(() => {
  Skeleton.save("pageAccount");
});
