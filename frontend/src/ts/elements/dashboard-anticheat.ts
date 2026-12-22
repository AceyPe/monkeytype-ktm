import Ape from "../ape";
import * as Notifications from "./notifications";
import { SimpleModal } from "../utils/simple-modal";
import { escapeHtml } from "../utils/contest-marathon";
import { format } from "date-fns";
import { mountReplay } from "./dashboard-replay";
import AnimatedModal from "../utils/animated-modal";
import type {
  GetAnticheatEvidenceResponse,
  GetAnticheatFlagsResponse,
  ReviewAnticheatAttemptRequest,
} from "@monkeytype/contracts/admin";

type FlaggedUser = GetAnticheatFlagsResponse["data"][number];
type Evidence = GetAnticheatEvidenceResponse["data"][number];
type View = "pending" | "flagged" | "accepted" | "rejected";
type ReviewStatus = NonNullable<Evidence["review"]>["status"];
type ReviewAction = ReviewAnticheatAttemptRequest["action"];

const USER_LIMIT = 30;
const REVIEWED_LIMIT = 100;

const panel = (): JQuery => $(".page.pageDashboard .anticheatPanel");

const state = {
  view: "pending" as View,
  loading: false,
  error: undefined as string | undefined,
  flagged: [] as FlaggedUser[],
  /** attempts held off the leaderboards, waiting for a decision */
  pending: [] as Evidence[],
  /** held attempts an admin put on the leaderboards */
  accepted: [] as Evidence[],
  /**
   * filters of every tab: the server applies them to the tests, the flagged
   * users (all loaded) are filtered here by the search only
   */
  filter: { search: "", minWpm: "", maxWpm: "" },
  filterLoading: false,
  /** held attempts an admin kept off the leaderboards */
  rejected: [] as Evidence[],
  /** evidence ids with a review request in flight */
  reviewing: new Set<string>(),
  /** the user whose evidence is open in the popup */
  selectedUid: null as string | null,
  userEvidence: null as Evidence[] | null,
  userLoading: false,
  busy: false,
};

let requestId = 0;
let userRequestId = 0;
/** replay players, keyed by the box they play in */
const players = new Map<HTMLElement, () => void>();

/** Stops the players inside root, before its content is replaced. */
function stopPlayersIn(root: HTMLElement | undefined): void {
  if (root === undefined) return;
  for (const [box, stop] of players) {
    if (root.contains(box)) {
      stop();
      players.delete(box);
    }
  }
}

// ---- measurements ----------------------------------------------------------

type MetricInfo = {
  label: string;
  hint: string;
  format?: "percent" | "ms";
  /** true when the value is outside the usual human range (rough guide) */
  unusual?: (value: number, all: Record<string, number | null>) => boolean;
};

/**
 * Labels for the measurements the anticheat service stores. Ranges are a
 * rough guide for reviewers, not rules: the service doesn't use them.
 */
const metricInfo: Record<string, MetricInfo> = {
  keystrokes: { label: "keystrokes", hint: "keydowns analysed" },
  holdMeanMs: {
    label: "avg key hold",
    hint: "how long a key stays down; people: about 60-150 ms",
    format: "ms",
  },
  holdCv: {
    label: "hold variation",
    hint: "spread of hold times; very low = machine-like",
    unusual: (v) => v < 0.12,
  },
  holdSkew: {
    label: "hold skew",
    hint: "people lean right (a few long presses), above ~0.3; near 0 = random-number bell curve",
    unusual: (v) => v < 0.3,
  },
  gapMedianMs: {
    label: "median gap",
    hint: "time between keydowns",
    format: "ms",
  },
  gapCv: {
    label: "gap variation",
    hint: "spread of gaps; very low = fixed delay",
    unusual: (v) => v < 0.15,
  },
  gapSkew: {
    label: "gap skew",
    hint: "people have a long tail of slow gaps, usually above ~0.8",
    unusual: (v) => v < 0.25,
  },
  longestGapMs: {
    label: "longest gap",
    hint: "people hesitate somewhere: usually several times the median gap",
    format: "ms",
    unusual: (v, all) => {
      const median = all["gapMedianMs"];
      return typeof median === "number" && median > 0 && v < median * 3;
    },
  },
  pauseShare: {
    label: "pauses",
    hint: "share of gaps that are pauses (2.5x the median); people: a few percent",
    format: "percent",
    unusual: (v) => v < 0.02,
  },
  gapAutocorr: {
    label: "speed drift",
    hint: "do neighbouring gaps resemble each other; people drift (above ~0.05), random delays don't",
    unusual: (v) => v < 0.05,
  },
  rolloverRatio: {
    label: "rollover",
    hint: "keys pressed while another is held; fast typists do it a lot",
    format: "percent",
  },
  maxKeysHeld: {
    label: "max keys held",
    hint: "most keys down at the same moment",
  },
  bigramSplitHalfR: {
    label: "letter-pair consistency",
    hint: "people type each letter pair at a steady speed of their own (above ~0.3); needs key codes",
    unusual: (v) => v < 0.1,
  },
  sameFingerRatio: {
    label: "same-finger slowdown",
    hint: "same-finger pairs vs alternating hands; people above ~1.1, but non-standard fingering lowers it; needs key codes",
  },
};

function formatMetric(value: number, info: MetricInfo | undefined): string {
  if (info?.format === "percent") return `${(value * 100).toFixed(1)}%`;
  if (info?.format === "ms") return `${Math.round(value)} ms`;
  return Number.isInteger(value) ? String(value) : value.toFixed(3);
}

function metricsHtml(metrics: Evidence["metrics"]): string {
  if (metrics === undefined || metrics === null) {
    return `<div class="noMetrics">No measurements (recorded before they were added, or no usable key log)</div>`;
  }
  const rows = Object.entries(metrics).map(([key, value]) => {
    const info = metricInfo[key];
    const label = escapeHtml(info?.label ?? key);
    const hint = escapeHtml(info?.hint ?? "");
    if (value === null) {
      return `<div class="metric na" title="${hint}"><span>${label}</span><span>n/a</span></div>`;
    }
    const unusual = info?.unusual?.(value, metrics) === true;
    return `<div class="metric ${unusual ? "unusual" : ""}" title="${hint}"><span>${label}</span><span>${escapeHtml(formatMetric(value, info))}</span></div>`;
  });
  return `<div class="metrics">${rows.join("")}</div>`;
}

// ---- rendering -------------------------------------------------------------

function profileUrl(uid: string): string {
  return `/profile/${encodeURIComponent(uid)}?isUid`;
}

function userLabel(uid: string, name: string | undefined): string {
  return escapeHtml(name !== undefined && name !== "" ? name : uid);
}

function leaderboardLabel(review: NonNullable<Evidence["review"]>): string {
  const lb = review.leaderboard;
  return lb.kind === "contest"
    ? `contest ${lb.contestName ?? lb.contestId}`
    : `practice · ${lb.language} ${lb.mode} ${lb.mode2}`;
}

const statusLabels: Record<ReviewStatus, string> = {
  pending: "held · waiting for review",
  accepted: "accepted onto the leaderboard",
  rejected: "rejected · kept off the leaderboard",
  kept: "rejected · kept off the leaderboard",
  banned: "rejected · banned (older review)",
};

function isRejected(status: ReviewStatus | undefined): boolean {
  return status === "rejected" || status === "kept" || status === "banned";
}

function reviewHtml(e: Evidence): string {
  const review = e.review;
  if (review === undefined) return "";
  const busy = state.reviewing.has(e.id) ? "disabled" : "";
  const button = (action: ReviewAction, icon: string, label: string): string =>
    `<button type="button" class="reviewAction" data-id="${escapeHtml(e.id)}" data-action="${action}" ${busy}><i class="fas fa-${icon}"></i> ${label}</button>`;

  let actions = "";
  if (review.status === "pending") {
    actions =
      button("accept", "check", "accept") + button("reject", "times", "reject");
  } else if (review.status === "accepted") {
    actions = button("reject", "times", "reject");
  } else if (isRejected(review.status)) {
    actions = button("accept", "check", "accept");
  }

  const reviewed =
    review.reviewedAt !== undefined
      ? `<span class="sub">${format(new Date(review.reviewedAt), "dd MMM HH:mm")}</span>`
      : "";
  return `
    <div class="reviewRow status-${review.status}">
      <span class="tag">${escapeHtml(leaderboardLabel(review))}</span>
      <span class="reviewStatus">${statusLabels[review.status]}</span>
      ${reviewed}
      <div class="reviewActions">${actions}</div>
    </div>`;
}

function evidenceHtml(e: Evidence, showUser: boolean): string {
  const signals =
    e.signals.length === 0
      ? `<div class="signal none">no signals</div>`
      : e.signals
          .map(
            (s) => `
        <div class="signal ${s.severity}">
          <span class="signalId">${escapeHtml(s.id)}</span>
          <span class="severity">${s.severity}</span>
          <span class="detail">${escapeHtml(s.detail)}</span>
        </div>`,
          )
          .join("");

  const keyCodes =
    e.keyCodes === undefined || e.keyCodes === null
      ? `<span class="tag warn">no key codes</span>`
      : "";

  const user = showUser
    ? `<button type="button" class="textButton openUser" data-uid="${escapeHtml(e.uid)}">${userLabel(e.uid, e.name)}</button>` +
      (e.email !== undefined && e.email !== ""
        ? `<span class="sub">${escapeHtml(e.email)}</span>`
        : "")
    : "";

  return `
    <div class="evidenceCard verdict-${escapeHtml(e.verdict)}" data-id="${escapeHtml(e.id)}">
      <div class="evidenceHeader">
        ${user}
        <span class="tag verdict">${escapeHtml(e.verdict)}</span>
        <span class="tag">${escapeHtml(e.source)}${e.contestId !== undefined ? " · contest" : ""}</span>
        <span class="tag">${escapeHtml(e.mode)} ${escapeHtml(e.mode2)}</span>
        ${keyCodes}
        ${showUser ? `<a class="textButton viewAccount" href="${profileUrl(e.uid)}" target="_blank" rel="noopener"><i class="fas fa-user"></i> view account</a>` : ""}
        <span class="time">${format(new Date(e.timestamp), "dd MMM yyyy HH:mm:ss")}</span>
      </div>
      <div class="evidenceStats">
        <span><b>${e.wpm.toFixed(1)}</b> wpm</span>
        <span><b>${e.rawWpm.toFixed(1)}</b> raw</span>
        <span><b>${e.acc.toFixed(0)}%</b> acc</span>
        <span><b>${e.testDuration.toFixed(1)}s</b></span>
      </div>
      ${reviewHtml(e)}
      <div class="signals">${signals}</div>
      ${metricsHtml(e.metrics)}
      ${
        e.hasReplay
          ? `<button type="button" class="textButton showReplay" data-id="${escapeHtml(e.id)}"><i class="fas fa-film"></i> replay</button>
             <div class="replayBox hidden" data-id="${escapeHtml(e.id)}"></div>`
          : `<div class="sub">no replay recorded</div>`
      }
    </div>`;
}

const emptyMessages: Record<View, string> = {
  pending: "Nothing waiting for review",
  flagged: "No flagged users",
  accepted: "No accepted tests",
  rejected: "No rejected tests",
};

/** The evidence the current tab lists (none for flagged users). */
function shownEvidence(): Evidence[] {
  switch (state.view) {
    case "pending":
      return state.pending;
    case "accepted":
      return state.accepted;
    case "rejected":
      return state.rejected;
    case "flagged":
      return [];
  }
}

function renderList(): void {
  const list = panel().find(".anticheatList");
  stopPlayersIn(list[0]);
  list.empty();

  if (state.view === "flagged") {
    const users = state.flagged.filter(matchesSearch);
    if (users.length === 0) {
      list.append(
        `<div class="empty">${state.flagged.length > 0 ? "No flagged users match this search" : "No flagged users"}</div>`,
      );
      return;
    }
    for (const u of users) {
      const active = state.selectedUid === u.uid ? "active" : "";
      const ac = u.anticheat;
      const fullName = [u.firstName, u.lastName].filter(Boolean).join(" ");
      list.append(`
        <button type="button" class="userRow ${active}" data-uid="${escapeHtml(u.uid)}">
          <div class="userName">${userLabel(u.uid, u.name)}${fullName !== "" ? ` <span class="sub">${escapeHtml(fullName)}</span>` : ""}${u.email !== undefined && u.email !== "" ? ` <span class="sub">${escapeHtml(u.email)}</span>` : ""}</div>
          <div class="reason">${escapeHtml(ac.flagReason ?? "")}</div>
          <div class="sub">
            ${ac.flaggedAt !== undefined ? format(new Date(ac.flaggedAt), "dd MMM HH:mm") + " · " : ""}
            ${ac.suspicious ?? 0} suspicious of ${ac.analyzed ?? 0} analysed
          </div>
        </button>`);
    }
    return;
  }

  if (state.filterLoading) {
    list.append(
      `<div class="loadingInline"><i class="fas fa-circle-notch fa-spin"></i></div>`,
    );
    return;
  }
  const items = shownEvidence();
  if (items.length === 0 && hasFilter()) {
    list.append(`<div class="empty">No tests match these filters</div>`);
    return;
  }
  if (items.length === 0) {
    list.append(`<div class="empty">${emptyMessages[state.view]}</div>`);
    return;
  }
  for (const e of items) list.append(evidenceHtml(e, true));
}

/** The popup's header: the user's name, flag state and flag actions. */
function renderDetailHeader(): void {
  const uid = state.selectedUid;
  if (uid === null) return;
  const flaggedUser = state.flagged.find((u) => u.uid === uid);
  const name = flaggedUser?.name ?? state.userEvidence?.[0]?.name ?? undefined;
  const isFlagged = flaggedUser !== undefined;
  const exempt = flaggedUser?.anticheat.exempt === true;
  const disabled = state.busy ? "disabled" : "";
  const held = heldIds().length;
  const acceptAll =
    held > 0
      ? `<button type="button" class="acceptAll" ${disabled}>
           <i class="fas fa-check-double"></i> accept all (${held})
         </button>`
      : "";

  const actions = isFlagged
    ? `<button type="button" class="clearFlag" ${disabled}>
         <i class="fas fa-check"></i> clear flag
       </button>
       <button type="button" class="clearAndExempt" ${disabled}>
         <i class="fas fa-user-shield"></i> clear and exempt
       </button>`
    : `<button type="button" class="flagUser" ${disabled}>
         <i class="fas fa-flag"></i> flag
       </button>`;

  $(userModal.getModal())
    .find(".detailHeaderBox")
    .html(
      `<div class="detailHeader">
        <div>
          <div class="detailTitle">${userLabel(uid, name)}</div>
          <div class="sub">${escapeHtml(uid)}${exempt ? " · exempt" : ""}</div>
          ${flaggedUser?.anticheat.flagReason !== undefined ? `<div class="reason">${escapeHtml(flaggedUser.anticheat.flagReason)}</div>` : ""}
        </div>
        <div class="detailActions">
          ${acceptAll}
          <button type="button" class="viewProfile">
            <i class="fas fa-user"></i> view profile
          </button>
          ${actions}
          <button type="button" class="textButton closeDetail" aria-label="close">
            <i class="fas fa-times"></i>
          </button>
        </div>
      </div>`,
    );
}

/** The whole popup: header and the user's evidence. */
function renderDetail(): void {
  renderDetailHeader();
  const list = $(userModal.getModal()).find(".evidenceList");
  stopPlayersIn(list[0]);
  if (state.userLoading) {
    list.html(
      `<div class="loadingInline"><i class="fas fa-circle-notch fa-spin"></i></div>`,
    );
  } else if (state.userEvidence === null || state.userEvidence.length === 0) {
    list.html(`<div class="empty">No stored evidence for this user</div>`);
  } else {
    list.html(state.userEvidence.map((e) => evidenceHtml(e, false)).join(""));
  }
}

function renderPendingCount(): void {
  const count = state.pending.filter(
    (e) => e.review?.status === "pending",
  ).length;
  panel()
    .find(".anticheatViewButtons .pendingCount")
    .text(count > 0 ? String(count) : "");
}

function render(): void {
  const el = panel();
  el.find(".loading").toggleClass("hidden", !state.loading);
  el.find(".error")
    .toggleClass("hidden", state.error === undefined)
    .find("p")
    .text(state.error ?? "");
  el.find(".anticheatBody").toggleClass(
    "hidden",
    state.loading || state.error !== undefined,
  );
  el.find(".anticheatFilters").toggleClass(
    "hidden",
    state.loading || state.error !== undefined,
  );
  // flagged users have no typing speed
  el.find(".filterMinWpm, .filterMaxWpm").toggleClass(
    "hidden",
    state.view === "flagged",
  );
  el.find(".anticheatViewButtons button").each(function () {
    $(this).toggleClass("active", $(this).attr("data-view") === state.view);
  });
  renderPendingCount();
  if (!state.loading && state.error === undefined) {
    renderList();
  } else {
    stopPlayersIn(el.find(".anticheatList")[0]);
  }
}

// ---- the user popup --------------------------------------------------------

const userModal = new AnimatedModal({
  dialogId: "anticheatUserModal",
  setup: async (modalEl): Promise<void> => {
    $(modalEl)
      .on("click", ".closeDetail", () => {
        void closeUser();
      })
      .on("click", ".viewProfile", () => {
        if (state.selectedUid !== null) {
          window.open(profileUrl(state.selectedUid), "_blank", "noopener");
        }
      })
      .on("click", ".acceptAll", () => {
        const count = heldIds().length;
        if (count > 0) {
          acceptAllModal.show([String(count)], { modalChain: userModal });
        }
      })
      .on("click", ".clearFlag", () => {
        if (state.selectedUid !== null) void clearFlag(state.selectedUid);
      })
      .on("click", ".clearAndExempt", () => {
        if (state.selectedUid !== null) {
          exemptModal.show([state.selectedUid], { modalChain: userModal });
        }
      })
      .on("click", ".flagUser", () => {
        if (state.selectedUid !== null) {
          flagModal.show([state.selectedUid], { modalChain: userModal });
        }
      })
      .on("click", ".reviewAction", onReviewActionClick)
      .on("click", ".showReplay", onShowReplayClick);
  },
  customEscapeHandler: (): void => {
    void closeUser();
  },
  customWrapperClickHandler: (event): void => {
    if (event.target === userModal.getWrapper()) void closeUser();
  },
});

function markActiveRow(): void {
  panel()
    .find(".userRow")
    .each(function () {
      $(this).toggleClass(
        "active",
        $(this).attr("data-uid") === state.selectedUid,
      );
    });
}

async function openUser(uid: string): Promise<void> {
  state.selectedUid = uid;
  markActiveRow();
  void userModal.show();
  await loadUser(uid);
}

async function closeUser(): Promise<void> {
  userRequestId++;
  await userModal.hide();
  stopPlayersIn(userModal.getModal());
  state.selectedUid = null;
  state.userEvidence = null;
  state.userLoading = false;
  markActiveRow();
}

// ---- loading ---------------------------------------------------------------

export async function load(): Promise<void> {
  const id = ++requestId;
  filterRequestId++;
  state.filterLoading = false;
  state.loading = true;
  state.error = undefined;
  render();

  const [flags, pending, accepted, rejected] = await Promise.all([
    Ape.admin.getAnticheatFlags(),
    Ape.admin.getAnticheatEvidence({ query: evidenceQuery("pending") }),
    Ape.admin.getAnticheatEvidence({ query: evidenceQuery("accepted") }),
    Ape.admin.getAnticheatEvidence({ query: evidenceQuery("rejected") }),
  ]);
  if (id !== requestId) return;

  state.loading = false;
  if (
    flags.status === 200 &&
    pending.status === 200 &&
    accepted.status === 200 &&
    rejected.status === 200
  ) {
    state.flagged = flags.body.data;
    state.pending = pending.body.data;
    state.accepted = accepted.body.data;
    state.rejected = rejected.body.data;
  } else {
    const failed = [flags, pending, accepted, rejected].find(
      (r) => r.status !== 200,
    );
    state.error = failed?.body.message ?? "Failed to load anticheat data";
    Notifications.add(state.error, -1);
  }
  render();
  if (state.selectedUid !== null) void loadUser(state.selectedUid);
}

// ---- filters ---------------------------------------------------------------

let filterRequestId = 0;
let filterTimer: ReturnType<typeof setTimeout> | undefined;

function parseWpm(value: string): number | undefined {
  if (value.trim() === "") return undefined;
  const wpm = Number(value);
  return Number.isFinite(wpm) && wpm >= 0 ? wpm : undefined;
}

function hasFilter(): boolean {
  const f = state.filter;
  return (
    f.search.trim() !== "" ||
    parseWpm(f.minWpm) !== undefined ||
    parseWpm(f.maxWpm) !== undefined
  );
}

/** A flagged user matching the search (username, name, email or uid). */
function matchesSearch(user: FlaggedUser): boolean {
  const search = state.filter.search.trim().toLowerCase();
  if (search === "") return true;
  return [user.name, user.firstName, user.lastName, user.email, user.uid].some(
    (field) => field?.toLowerCase().includes(search) === true,
  );
}

function evidenceQuery(review: "pending" | "accepted" | "rejected"): {
  limit: number;
  review: "pending" | "accepted" | "rejected";
  search?: string;
  minWpm?: number;
  maxWpm?: number;
} {
  const f = state.filter;
  const search = f.search.trim();
  const minWpm = parseWpm(f.minWpm);
  const maxWpm = parseWpm(f.maxWpm);
  return {
    limit: REVIEWED_LIMIT,
    review,
    ...(search !== "" ? { search: search.slice(0, 100) } : {}),
    ...(minWpm !== undefined ? { minWpm } : {}),
    ...(maxWpm !== undefined ? { maxWpm } : {}),
  };
}

/** Reloads the tests of every tab with the filters (flagged users need no reload). */
async function loadFiltered(): Promise<void> {
  const id = ++filterRequestId;
  state.filterLoading = true;
  if (!state.loading) renderList();

  const responses = await Promise.all(
    (["pending", "accepted", "rejected"] as const).map(async (review) =>
      Ape.admin.getAnticheatEvidence({ query: evidenceQuery(review) }),
    ),
  );
  if (id !== filterRequestId) return;

  state.filterLoading = false;
  const [pending, accepted, rejected] = responses;
  if (
    pending?.status === 200 &&
    accepted?.status === 200 &&
    rejected?.status === 200
  ) {
    state.pending = pending.body.data;
    state.accepted = accepted.body.data;
    state.rejected = rejected.body.data;
  } else {
    const failed = responses.find((r) => r.status !== 200);
    Notifications.add(failed?.body.message ?? "Failed to filter tests", -1);
  }
  if (!state.loading) {
    renderList();
    renderPendingCount();
  }
}

function onFilterInput(): void {
  const el = panel();
  const previous = state.filter;
  state.filter = {
    search: String(el.find(".filterSearch").val() ?? ""),
    minWpm: String(el.find(".filterMinWpm").val() ?? ""),
    maxWpm: String(el.find(".filterMaxWpm").val() ?? ""),
  };
  // the flagged users list filters as you type, no request needed
  if (state.view === "flagged" && !state.loading) renderList();
  if (JSON.stringify(previous) === JSON.stringify(state.filter)) return;
  clearTimeout(filterTimer);
  filterTimer = setTimeout(() => void loadFiltered(), 300);
}

async function loadUser(uid: string): Promise<void> {
  const id = ++userRequestId;
  state.selectedUid = uid;
  state.userLoading = true;
  state.userEvidence = null;
  renderDetail();

  const response = await Ape.admin.getAnticheatEvidence({
    query: { uid, limit: USER_LIMIT },
  });
  if (id !== userRequestId) return;

  state.userLoading = false;
  if (response.status === 200) {
    state.userEvidence = response.body.data;
  } else {
    Notifications.add(
      response.body.message ?? "Failed to load the user's evidence",
      -1,
    );
  }
  renderDetail();
}

/** Re-reads the flagged users only, without the loading screen. */
async function refreshFlags(): Promise<void> {
  const response = await Ape.admin.getAnticheatFlags();
  if (response.status !== 200) return;
  state.flagged = response.body.data;
  if (state.view === "flagged" && !state.loading) renderList();
  renderDetailHeader();
}

async function setFlag(
  uid: string,
  flagged: boolean,
  exempt?: boolean,
): Promise<{ ok: boolean; message: string }> {
  const response = await Ape.admin.setAnticheatFlag({
    body: { uid, flagged, ...(exempt !== undefined ? { exempt } : {}) },
  });
  if (response.status !== 200) {
    return {
      ok: false,
      message: response.body.message ?? "Failed to update the flag",
    };
  }
  await refreshFlags();
  return { ok: true, message: response.body.message };
}

const exemptModal = new SimpleModal({
  id: "anticheatExempt",
  title: "Clear and exempt",
  buttonText: "clear and exempt",
  text: "Clear the flag and exempt this user? The anticheat will never flag them again. Only do this after checking them live.",
  execFn: async (popup) => {
    const uid = popup.parameters[0] as string;
    const result = await setFlag(uid, false, true);
    return { status: result.ok ? 1 : -1, message: result.message };
  },
});

const flagModal = new SimpleModal({
  id: "anticheatFlag",
  title: "Flag user",
  buttonText: "flag",
  text: "Flag this user? They are hidden from every leaderboard until cleared.",
  execFn: async (popup) => {
    const uid = popup.parameters[0] as string;
    const result = await setFlag(uid, true);
    return { status: result.ok ? 1 : -1, message: result.message };
  },
});

// ---- reviewing -------------------------------------------------------------

const statusAfter: Record<ReviewAction, ReviewStatus> = {
  accept: "accepted",
  reject: "rejected",
  ban: "banned",
  unban: "rejected",
};

/** Every loaded copy of an attempt (the lists and the popup load their own). */
function copiesOf(evidenceId: string): Evidence[] {
  return [
    ...state.pending,
    ...state.accepted,
    ...state.rejected,
    ...(state.userEvidence ?? []),
  ].filter((e) => e.id === evidenceId);
}

/**
 * Redraws only the review row of an attempt's cards, so the rest of the page
 * (scroll position, open replays) stays as it is.
 */
function renderReviewRows(evidenceId: string): void {
  const evidence = copiesOf(evidenceId)[0];
  if (evidence === undefined) return;
  const html = reviewHtml(evidence);
  panel()
    .add(userModal.getModal())
    .find(".evidenceCard")
    .filter((_, card) => card.dataset["id"] === evidenceId)
    .find(".reviewRow")
    .replaceWith(html);
}

async function review(
  evidenceId: string,
  action: ReviewAction,
  notify = true,
): Promise<boolean> {
  state.reviewing.add(evidenceId);
  renderReviewRows(evidenceId);
  const response = await Ape.admin.reviewAnticheatAttempt({
    body: { evidenceId, action },
  });
  state.reviewing.delete(evidenceId);
  if (notify || response.status !== 200) {
    Notifications.add(
      response.body.message ?? "Review failed",
      response.status === 200 ? 1 : -1,
    );
  }
  if (response.status === 200) {
    const reviewedAt = Date.now();
    for (const e of copiesOf(evidenceId)) {
      if (e.review === undefined) continue;
      // accepting an accepted attempt changes nothing on the server
      if (action === "accept" && e.review.status === "accepted") continue;
      e.review = { ...e.review, status: statusAfter[action], reviewedAt };
    }
    moveEvidence(evidenceId);
  }
  renderReviewRows(evidenceId);
  renderPendingCount();
  renderDetailHeader();
  return response.status === 200;
}

/**
 * Moves a reviewed attempt to the tab of its new status: it leaves the
 * "to review", "accepted" or "rejected" list it no longer belongs to (its card
 * there is removed, leaving the rest of the page as it is) and joins the top
 * of the one it now belongs to.
 */
function moveEvidence(evidenceId: string): void {
  const evidence = copiesOf(evidenceId)[0];
  const status = evidence?.review?.status;
  if (evidence === undefined || status === undefined) return;

  const lists = {
    pending: status === "pending",
    accepted: status === "accepted",
    rejected: isRejected(status),
  } as const;
  for (const [view, belongs] of Object.entries(lists) as [
    keyof typeof lists,
    boolean,
  ][]) {
    const list = state[view];
    const has = list.some((e) => e.id === evidenceId);
    if (has && !belongs) {
      state[view] = list.filter((e) => e.id !== evidenceId);
      if (state.view === view) {
        panel()
          .find(".anticheatList .evidenceCard")
          .filter((_, card) => card.dataset["id"] === evidenceId)
          .each((_, card) => {
            stopPlayersIn(card);
            card.remove();
          });
      }
    } else if (!has && belongs) {
      // never the tab on screen (an attempt only leaves the tab it's shown
      // in), so the list redraws with it on the next visit
      state[view] = [evidence, ...list];
    }
  }

  // show the "nothing here" message when the last card goes
  if (
    state.view !== "flagged" &&
    shownEvidence().length === 0 &&
    !state.loading
  ) {
    renderList();
  }
}

/** The popup user's attempts still held for review. */
function heldIds(): string[] {
  return (state.userEvidence ?? [])
    .filter((e) => e.review?.status === "pending" && !state.reviewing.has(e.id))
    .map((e) => e.id);
}

/** Accepts every held attempt in the popup, one request at a time. */
async function acceptAll(): Promise<void> {
  const ids = heldIds();
  if (ids.length === 0) return;
  state.busy = true;
  renderDetailHeader();
  let accepted = 0;
  for (const id of ids) {
    // stop on the first failure (rate limit, lost session) instead of
    // repeating the same error for every attempt
    if (!(await review(id, "accept", false))) break;
    accepted++;
  }
  state.busy = false;
  renderDetailHeader();
  if (accepted > 0) {
    Notifications.add(
      `Accepted ${accepted} of ${ids.length} held attempt${ids.length === 1 ? "" : "s"}`,
      accepted === ids.length ? 1 : 0,
    );
  }
}

const acceptAllModal = new SimpleModal({
  id: "anticheatAcceptAll",
  title: "Accept all",
  buttonText: "accept all",
  text: "",
  beforeInitFn: (popup) => {
    const count = popup.parameters[0] as string;
    popup.text = `Accept all ${count} held attempt${count === "1" ? "" : "s"} shown for this user onto their leaderboards? Attempts you rejected are not touched.`;
  },
  execFn: async () => {
    void acceptAll();
    return { status: 1, message: "Accepting", showNotification: false };
  },
});

async function toggleReplay(evidenceId: string, button: JQuery): Promise<void> {
  const box = button.siblings(".replayBox");
  const boxEl = box[0];
  if (boxEl === undefined) return;
  const open = players.get(boxEl);
  if (open !== undefined) {
    open();
    players.delete(boxEl);
    box.addClass("hidden").empty();
    return;
  }
  button.prop("disabled", true);
  const response = await Ape.admin.getAnticheatReplay({
    params: { evidenceId },
  });
  button.prop("disabled", false);
  if (response.status !== 200 || response.body.data === null) {
    Notifications.add(
      response.status === 200
        ? "No replay stored for this attempt"
        : (response.body.message ?? "Failed to load the replay"),
      -1,
    );
    return;
  }
  // the card may have been redrawn while the replay loaded
  if (!boxEl.isConnected || players.has(boxEl)) return;
  box.removeClass("hidden");
  players.set(boxEl, mountReplay(boxEl, response.body.data));
}

async function clearFlag(uid: string): Promise<void> {
  state.busy = true;
  renderDetailHeader();
  const result = await setFlag(uid, false);
  state.busy = false;
  Notifications.add(result.message, result.ok ? 1 : -1);
  renderDetailHeader();
}

// ---- events ----------------------------------------------------------------

function onReviewActionClick(this: HTMLElement): void {
  const id = $(this).attr("data-id");
  const action = $(this).attr("data-action") as ReviewAction | undefined;
  if (id === undefined || action === undefined) return;
  void review(id, action);
}

function onShowReplayClick(this: HTMLElement): void {
  const id = $(this).attr("data-id");
  if (id !== undefined) void toggleReplay(id, $(this));
}

$(".page.pageDashboard")
  .on("click", ".anticheatPanel .anticheatViewButtons button", function () {
    const view = $(this).attr("data-view") as View | undefined;
    if (view === undefined || view === state.view) return;
    state.view = view;
    render();
  })
  .on("click", ".anticheatPanel .anticheatRefresh", () => {
    void load();
  })
  .on(
    "input",
    ".anticheatPanel .filterSearch, .anticheatPanel .filterMinWpm, .anticheatPanel .filterMaxWpm",
    onFilterInput,
  )
  .on("click", ".anticheatPanel .filterClear", () => {
    panel().find(".anticheatFilters input").val("");
    onFilterInput();
  })
  .on("click", ".anticheatPanel .reviewAction", onReviewActionClick)
  .on("click", ".anticheatPanel .showReplay", onShowReplayClick)
  .on(
    "click",
    ".anticheatPanel .userRow, .anticheatPanel .openUser",
    function () {
      const uid = $(this).attr("data-uid");
      if (uid !== undefined) void openUser(uid);
    },
  );
