import Ape from "../ape";
import * as Notifications from "./notifications";
import { SimpleModal } from "../utils/simple-modal";
import { escapeHtml } from "../utils/contest-marathon";
import { format } from "date-fns";
import { mountReplay } from "./dashboard-replay";
import type {
  GetAnticheatEvidenceResponse,
  GetAnticheatFlagsResponse,
  ReviewAnticheatAttemptRequest,
} from "@monkeytype/contracts/admin";

type FlaggedUser = GetAnticheatFlagsResponse["data"][number];
type Evidence = GetAnticheatEvidenceResponse["data"][number];
type View = "pending" | "flagged" | "recent";
type ReviewAction = ReviewAnticheatAttemptRequest["action"];

const RECENT_LIMIT = 50;
const USER_LIMIT = 30;

const panel = (): JQuery => $(".page.pageDashboard .anticheatPanel");

const state = {
  view: "pending" as View,
  loading: false,
  error: undefined as string | undefined,
  flagged: [] as FlaggedUser[],
  recent: [] as Evidence[],
  /** attempts held off the leaderboards, waiting for a decision */
  pending: [] as Evidence[],
  /** evidence ids with a review request in flight */
  reviewing: new Set<string>(),
  /** the user whose evidence is open on the right */
  selectedUid: null as string | null,
  userEvidence: null as Evidence[] | null,
  userLoading: false,
  busy: false,
};

let requestId = 0;
let userRequestId = 0;
/** replay players open in the panel, stopped before every re-render */
const players = new Map<string, () => void>();

function stopPlayers(): void {
  for (const stop of players.values()) stop();
  players.clear();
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

function userLabel(uid: string, name: string | undefined): string {
  return escapeHtml(name !== undefined && name !== "" ? name : uid);
}

function leaderboardLabel(review: NonNullable<Evidence["review"]>): string {
  const lb = review.leaderboard;
  return lb.kind === "contest"
    ? `contest ${lb.contestName ?? lb.contestId}`
    : `practice · ${lb.language} ${lb.mode} ${lb.mode2}`;
}

const statusLabels: Record<NonNullable<Evidence["review"]>["status"], string> =
  {
    pending: "held · waiting for review",
    accepted: "accepted onto the leaderboard",
    kept: "kept off the leaderboard",
    banned: "banned",
  };

function reviewHtml(e: Evidence): string {
  const review = e.review;
  if (review === undefined) return "";
  const busy = state.reviewing.has(e.id) ? "disabled" : "";
  const contest = review.leaderboard.kind === "contest";
  const button = (action: ReviewAction, icon: string, label: string): string =>
    `<button type="button" class="reviewAction" data-id="${escapeHtml(e.id)}" data-action="${action}" ${busy}><i class="fas fa-${icon}"></i> ${label}</button>`;

  let actions = "";
  if (review.status === "pending" || review.status === "kept") {
    actions =
      button("accept", "check", "accept") +
      (review.status === "pending"
        ? button("keep", "eye-slash", "keep flagged")
        : "") +
      button("ban", "ban", contest ? "ban from contest" : "ban this entry");
  } else if (review.status === "banned") {
    actions = button("unban", "undo", contest ? "lift contest ban" : "unban");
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
    ? `<button type="button" class="textButton openUser" data-uid="${escapeHtml(e.uid)}">${userLabel(e.uid, e.name)}</button>`
    : "";

  return `
    <div class="evidenceCard verdict-${escapeHtml(e.verdict)}">
      <div class="evidenceHeader">
        ${user}
        <span class="tag verdict">${escapeHtml(e.verdict)}</span>
        <span class="tag">${escapeHtml(e.source)}${e.contestId !== undefined ? " · contest" : ""}</span>
        <span class="tag">${escapeHtml(e.mode)} ${escapeHtml(e.mode2)}</span>
        ${keyCodes}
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

function renderList(): void {
  const list = panel().find(".anticheatList");
  list.empty();

  if (state.view === "flagged") {
    if (state.flagged.length === 0) {
      list.append(`<div class="empty">No flagged users</div>`);
      return;
    }
    for (const u of state.flagged) {
      const active = state.selectedUid === u.uid ? "active" : "";
      const ac = u.anticheat;
      const fullName = [u.firstName, u.lastName].filter(Boolean).join(" ");
      list.append(`
        <button type="button" class="userRow ${active}" data-uid="${escapeHtml(u.uid)}">
          <div class="userName">${userLabel(u.uid, u.name)}${fullName !== "" ? ` <span class="sub">${escapeHtml(fullName)}</span>` : ""}</div>
          <div class="reason">${escapeHtml(ac.flagReason ?? "")}</div>
          <div class="sub">
            ${ac.flaggedAt !== undefined ? format(new Date(ac.flaggedAt), "dd MMM HH:mm") + " · " : ""}
            ${ac.suspicious ?? 0} suspicious of ${ac.analyzed ?? 0} analysed
          </div>
        </button>`);
    }
    return;
  }

  const items = state.view === "pending" ? state.pending : state.recent;
  if (items.length === 0) {
    list.append(
      `<div class="empty">${state.view === "pending" ? "Nothing waiting for review" : "No evidence yet"}</div>`,
    );
    return;
  }
  for (const e of items) list.append(evidenceHtml(e, true));
}

function renderDetail(): void {
  const detail = panel().find(".anticheatDetail");
  const uid = state.selectedUid;
  detail.toggleClass("hidden", uid === null);
  if (uid === null) return;

  const flaggedUser = state.flagged.find((u) => u.uid === uid);
  const name = flaggedUser?.name ?? state.userEvidence?.[0]?.name ?? undefined;
  const isFlagged = flaggedUser !== undefined;
  const exempt = flaggedUser?.anticheat.exempt === true;

  const actions = isFlagged
    ? `<button type="button" class="clearFlag" ${state.busy ? "disabled" : ""}>
         <i class="fas fa-check"></i> clear flag
       </button>
       <button type="button" class="clearAndExempt" ${state.busy ? "disabled" : ""}>
         <i class="fas fa-user-shield"></i> clear and exempt
       </button>`
    : `<button type="button" class="flagUser" ${state.busy ? "disabled" : ""}>
         <i class="fas fa-flag"></i> flag
       </button>`;

  let body: string;
  if (state.userLoading) {
    body = `<div class="loadingInline"><i class="fas fa-circle-notch fa-spin"></i></div>`;
  } else if (state.userEvidence === null || state.userEvidence.length === 0) {
    body = `<div class="empty">No stored evidence for this user</div>`;
  } else {
    body = state.userEvidence.map((e) => evidenceHtml(e, false)).join("");
  }

  detail.html(`
    <div class="detailHeader">
      <div>
        <div class="detailTitle">${userLabel(uid, name)}</div>
        <div class="sub">${escapeHtml(uid)}${exempt ? " · exempt" : ""}</div>
        ${flaggedUser?.anticheat.flagReason !== undefined ? `<div class="reason">${escapeHtml(flaggedUser.anticheat.flagReason)}</div>` : ""}
      </div>
      <div class="detailActions">
        <button type="button" class="textButton closeDetail" aria-label="close">
          <i class="fas fa-times"></i>
        </button>
        ${actions}
      </div>
    </div>
    <div class="evidenceList">${body}</div>
  `);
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
  el.find(".anticheatViewButtons button").each(function () {
    $(this).toggleClass("active", $(this).attr("data-view") === state.view);
  });
  el.find(".anticheatBody").toggleClass(
    "withDetail",
    state.selectedUid !== null,
  );
  el.find(".anticheatViewButtons .pendingCount").text(
    state.pending.length > 0 ? String(state.pending.length) : "",
  );
  stopPlayers();
  if (!state.loading && state.error === undefined) {
    renderList();
    renderDetail();
  }
}

// ---- loading ---------------------------------------------------------------

export async function load(): Promise<void> {
  const id = ++requestId;
  state.loading = true;
  state.error = undefined;
  render();

  const [flags, recent, pending] = await Promise.all([
    Ape.admin.getAnticheatFlags(),
    Ape.admin.getAnticheatEvidence({ query: { limit: RECENT_LIMIT } }),
    Ape.admin.getAnticheatEvidence({
      query: { limit: 100, review: "pending" },
    }),
  ]);
  if (id !== requestId) return;

  state.loading = false;
  if (flags.status === 200 && recent.status === 200 && pending.status === 200) {
    state.flagged = flags.body.data;
    state.recent = recent.body.data;
    state.pending = pending.body.data;
  } else {
    const failed = [flags, recent, pending].find((r) => r.status !== 200);
    state.error = failed?.body.message ?? "Failed to load anticheat data";
    Notifications.add(state.error, -1);
  }
  render();
  if (state.selectedUid !== null) void loadUser(state.selectedUid);
}

async function loadUser(uid: string): Promise<void> {
  const id = ++userRequestId;
  state.selectedUid = uid;
  state.userLoading = true;
  state.userEvidence = null;
  render();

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
  render();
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
  void load();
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

async function review(evidenceId: string, action: ReviewAction): Promise<void> {
  state.reviewing.add(evidenceId);
  render();
  const response = await Ape.admin.reviewAnticheatAttempt({
    body: { evidenceId, action },
  });
  state.reviewing.delete(evidenceId);
  Notifications.add(
    response.body.message ?? "Review failed",
    response.status === 200 ? 1 : -1,
  );
  if (response.status === 200) {
    await load();
  } else {
    render();
  }
}

const banModal = new SimpleModal({
  id: "anticheatBanAttempt",
  title: "Ban",
  buttonText: "ban",
  text: "",
  beforeInitFn: (popup) => {
    const contest = popup.parameters[1] === "contest";
    popup.text = contest
      ? "Ban this user from the contest's leaderboard? All their entries in this contest are hidden until the ban is lifted."
      : "Ban this entry? It stays off the leaderboard for good; the user's other scores are unaffected.";
  },
  execFn: async (popup) => {
    void review(popup.parameters[0] as string, "ban");
    return { status: 1, message: "Banning", showNotification: false };
  },
});

async function toggleReplay(evidenceId: string, button: JQuery): Promise<void> {
  const box = button.siblings(`.replayBox[data-id="${evidenceId}"]`);
  const open = players.get(evidenceId);
  if (open !== undefined) {
    open();
    players.delete(evidenceId);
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
  box.removeClass("hidden");
  players.set(
    evidenceId,
    mountReplay(box[0] as HTMLElement, response.body.data),
  );
}

async function clearFlag(uid: string): Promise<void> {
  state.busy = true;
  render();
  const result = await setFlag(uid, false);
  state.busy = false;
  Notifications.add(result.message, result.ok ? 1 : -1);
  render();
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
  .on("click", ".anticheatPanel .reviewAction", function () {
    const id = $(this).attr("data-id");
    const action = $(this).attr("data-action") as ReviewAction | undefined;
    if (id === undefined || action === undefined) return;
    if (action === "ban") {
      const evidence = [
        ...state.pending,
        ...state.recent,
        ...(state.userEvidence ?? []),
      ].find((e) => e.id === id);
      banModal.show([id, evidence?.review?.leaderboard.kind ?? ""], {});
      return;
    }
    void review(id, action);
  })
  .on("click", ".anticheatPanel .showReplay", function () {
    const id = $(this).attr("data-id");
    if (id !== undefined) void toggleReplay(id, $(this));
  })
  .on(
    "click",
    ".anticheatPanel .userRow, .anticheatPanel .openUser",
    function () {
      const uid = $(this).attr("data-uid");
      if (uid !== undefined) void loadUser(uid);
    },
  )
  .on("click", ".anticheatPanel .closeDetail", () => {
    userRequestId++;
    state.selectedUid = null;
    state.userEvidence = null;
    render();
  })
  .on("click", ".anticheatPanel .clearFlag", () => {
    if (state.selectedUid !== null) void clearFlag(state.selectedUid);
  })
  .on("click", ".anticheatPanel .clearAndExempt", () => {
    if (state.selectedUid !== null) exemptModal.show([state.selectedUid], {});
  })
  .on("click", ".anticheatPanel .flagUser", () => {
    if (state.selectedUid !== null) flagModal.show([state.selectedUid], {});
  });
