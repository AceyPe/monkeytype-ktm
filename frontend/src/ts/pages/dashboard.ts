import { PageWithUrlParams } from "./page";
import * as Skeleton from "../utils/skeleton";
import Ape from "../ape";
import AnimatedModal from "../utils/animated-modal";
import * as Notifications from "../elements/notifications";
import {
  Contest,
  ContestPrize,
  CreateContestRequest,
  getMiniContestStatus,
  MINI_CONTEST_DEFAULT_DURATION_MINUTES,
  MiniContest,
  MiniContestSlugSchema,
  type MiniContestStartMode,
  type MiniContestStatus,
} from "@monkeytype/schemas/contests";
import { AdminUserListItem } from "@monkeytype/schemas/users";
import {
  getRegionNameByCode,
  getSectionNameByGeocode,
  type RegionCode,
} from "../constants/sections-by-geocode";
import {
  destroyDashboardUsersFilters,
  initDashboardUsersFilters,
  USER_STATUS_LABELS,
  type DashboardUsersFilterValues,
} from "../elements/dashboard-users-filters";
import { SimpleModal } from "../utils/simple-modal";
import { format } from "date-fns";
import { UTCDateMini } from "@date-fns/utc";
import { z } from "zod";
import { generateQrCodeImage } from "../utils/qr-code";
import { tryCatch } from "@monkeytype/util/trycatch";
import { capitalizeFirstLetter } from "../utils/strings";
import * as ContestLeaderboardModal from "../modals/contest-leaderboard";
import {
  AnalyticsRangeSchema,
  type AnalyticsDashboardData,
  type SiteStats,
  type AnalyticsRange,
} from "@monkeytype/contracts/analytics";
import * as DB from "../db";
import {
  DEFAULT_CONTEST_INFO,
  getContestInfoText,
  type ContestInfoVariant,
} from "../utils/contest-info";
import { getAccountClaimsFromStoredToken } from "../firebase";
import * as DashboardAnalytics from "../elements/dashboard-analytics";
import * as DashboardFaq from "../elements/dashboard-faq";
import * as DashboardAnnouncements from "../elements/dashboard-announcements";
import * as DashboardBatchNotes from "../elements/dashboard-batch-notes";
import * as ContestRegisteredUsersModal from "../modals/contest-registered-users";
import * as DashboardBadges from "../elements/dashboard-badges";
import * as DashboardSeo from "../elements/dashboard-seo";
import * as DashboardAnticheat from "../elements/dashboard-anticheat";
import * as DashboardAccess from "../states/dashboard-access";
import * as NavigationEvent from "../observables/navigation-event";
import { csvFileName, downloadCsv } from "../utils/csv";

const DashboardSectionSchema = z.enum([
  "contests",
  "mini-contests",
  "users",
  "analytics",
  "faq",
  "announcements",
  "batch-notes",
  "badges",
  "seo",
  "anticheat",
]);
type DashboardSection = z.infer<typeof DashboardSectionSchema>;
type ContestKind = ContestLeaderboardModal.ContestKind;
type ContestFormMode = "create" | "edit";
type AnalyticsLimits = DashboardAnalytics.AnalyticsLimits;

const DashboardUrlParamsSchema = z.object({
  tab: DashboardSectionSchema.optional(),
  range: AnalyticsRangeSchema.optional(),
  limitCountries: z.string().regex(/^\d+$/).optional(),
  limitPages: z.string().regex(/^\d+$/).optional(),
  limitLandings: z.string().regex(/^\d+$/).optional(),
  limitReferrers: z.string().regex(/^\d+$/).optional(),
});

function resolveSection(
  tab: z.infer<typeof DashboardUrlParamsSchema>["tab"],
): DashboardSection {
  if (DashboardAccess.isMiniContestCreatorOnly()) return "mini-contests";
  return tab ?? "contests";
}

/** Mini-contest creators only get the mini-contests tab. */
function updateSectionAccess(): void {
  const creatorOnly = DashboardAccess.isMiniContestCreatorOnly();
  pageElement.find(".sectionButtons button").each(function () {
    $(this).toggleClass(
      "hidden",
      creatorOnly && $(this).attr("data-section") !== "mini-contests",
    );
  });
}

function parseAnalyticsLimit(value: string | undefined): number {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 50) return 10;
  return parsed;
}

function updateDashboardUrlParams(): void {
  const params: z.infer<typeof DashboardUrlParamsSchema> = {
    tab: state.section,
  };
  if (state.section === "analytics") {
    if (state.analytics.range !== "allTime") {
      params.range = state.analytics.range;
    }
    if (state.analytics.limits.countries !== 10) {
      params.limitCountries = String(state.analytics.limits.countries);
    }
    if (state.analytics.limits.pages !== 10) {
      params.limitPages = String(state.analytics.limits.pages);
    }
    if (state.analytics.limits.landings !== 10) {
      params.limitLandings = String(state.analytics.limits.landings);
    }
    if (state.analytics.limits.referrers !== 10) {
      params.limitReferrers = String(state.analytics.limits.referrers);
    }
  }
  page.setUrlParams(params);
}

const state = {
  section: "contests" as DashboardSection,
  contests: {
    contest: {
      loading: false,
      error: undefined as string | undefined,
      data: [] as Contest[],
    },
    miniContest: {
      loading: false,
      error: undefined as string | undefined,
      data: [] as MiniContest[],
    },
  },
  usersLoading: false,
  usersError: undefined as string | undefined,
  /** The page of users currently shown; filtering and paging are server-side. */
  users: [] as AdminUserListItem[],
  usersLoaded: false,
  usersCount: 0,
  usersPage: 0,
  usersFilters: {
    adminsOnly: false,
    regionFilter: "" as RegionCode | "",
    sectionFilter: "",
    statusFilter: "",
    search: "",
  },
  analytics: {
    range: "allTime" as AnalyticsRange,
    limits: {
      countries: 10,
      pages: 10,
      landings: 10,
      referrers: 10,
    } as AnalyticsLimits,
    device: "desktop" as DashboardAnalytics.AnalyticsDevice,
    loading: false,
    error: undefined as string | undefined,
    data: undefined as AnalyticsDashboardData | undefined,
    siteStats: undefined as SiteStats | undefined,
  },
};

let analyticsRequestId = 0;
let analyticsPollTimer: number | undefined;

let usersFiltersInitialized = false;
let usersActionsMenuListenerAttached = false;

function getUserDisplayName(uid: string): string {
  const user = state.users.find((entry) => entry.uid === uid);
  if (user === undefined) return "this user";
  return user.displayName.trim() === "" ? "Member" : user.displayName;
}

function closeUserActionsMenus(): void {
  pageElement.find(".userActionsMenu").addClass("hidden");
}

function attachUserActionsMenuListener(): void {
  if (usersActionsMenuListenerAttached) return;
  document.addEventListener("click", closeUserActionsMenus);
  usersActionsMenuListenerAttached = true;
}

const setUserAdminModal = new SimpleModal({
  id: "setUserAdmin",
  title: "Set as admin",
  buttonText: "set as admin",
  text: "Are you sure you want to set this user as admin?",
  beforeInitFn: (popup) => {
    popup.text = `Are you sure you want to set ${getUserDisplayName(popup.parameters[0] ?? "")} as admin?`;
  },
  execFn: async (popup) => {
    const uid = popup.parameters[0] as string;
    const response = await Ape.users.setAdmin({ body: { uid } });

    if (response.status !== 200) {
      return {
        status: -1,
        message: response.body.message ?? "Failed to set admin role",
      };
    }

    await fetchUsers();
    return { status: 1, message: "Admin role granted" };
  },
});

const removeUserAdminModal = new SimpleModal({
  id: "removeUserAdmin",
  title: "Remove admin",
  buttonText: "remove admin",
  text: "Are you sure you want to remove admin access from this user?",
  beforeInitFn: (popup) => {
    popup.text = `Are you sure you want to remove admin access from ${getUserDisplayName(popup.parameters[0] ?? "")}?`;
  },
  execFn: async (popup) => {
    const uid = popup.parameters[0] as string;
    const response = await Ape.users.removeAdmin({ body: { uid } });

    if (response.status !== 200) {
      return {
        status: -1,
        message: response.body.message ?? "Failed to remove admin role",
      };
    }

    await fetchUsers();
    return { status: 1, message: "Admin role removed" };
  },
});

const setMiniCreatorModal = new SimpleModal({
  id: "setMiniContestCreator",
  title: "Set as mini-contest creator",
  buttonText: "set as mini-contest creator",
  text: "Give this user full access to the mini-contests tab?",
  beforeInitFn: (popup) => {
    popup.text = `Give ${getUserDisplayName(popup.parameters[0] ?? "")} full access to the mini-contests tab? They won't see any other tab of the admin dashboard.`;
  },
  execFn: async (popup) => {
    const uid = popup.parameters[0] as string;
    const response = await Ape.users.setMiniContestCreator({ body: { uid } });

    if (response.status !== 200) {
      return {
        status: -1,
        message:
          response.body.message ?? "Failed to set mini-contest creator role",
      };
    }

    await fetchUsers();
    return { status: 1, message: "Mini-contest creator role granted" };
  },
});

const removeMiniCreatorModal = new SimpleModal({
  id: "removeMiniContestCreator",
  title: "Remove mini-contest creator",
  buttonText: "remove",
  text: "Remove mini-contest creator access from this user?",
  beforeInitFn: (popup) => {
    popup.text = `Remove mini-contest creator access from ${getUserDisplayName(popup.parameters[0] ?? "")}?`;
  },
  execFn: async (popup) => {
    const uid = popup.parameters[0] as string;
    const response = await Ape.users.removeMiniContestCreator({
      body: { uid },
    });

    if (response.status !== 200) {
      return {
        status: -1,
        message:
          response.body.message ?? "Failed to remove mini-contest creator role",
      };
    }

    await fetchUsers();
    return { status: 1, message: "Mini-contest creator role removed" };
  },
});

const startMiniContestModal = new SimpleModal({
  id: "startMiniContest",
  title: "Start mini-contest",
  buttonText: "start",
  text: "Start this mini-contest now?",
  beforeInitFn: (popup) => {
    const contest = findContest("miniContest", popup.parameters[0] ?? "");
    const duration =
      contest !== undefined && "slug" in contest
        ? formatDuration(contest.durationMinutes)
        : "";
    popup.text = `Start ${contest?.title ?? "this mini-contest"} now? It runs for ${duration} and can't be stopped or restarted.`;
  },
  execFn: async (popup) => {
    const contestId = popup.parameters[0] as string;
    const response = await Ape.miniContests.start({ params: { contestId } });

    if (response.status !== 200) {
      return {
        status: -1,
        message: response.body.message ?? "Failed to start mini-contest",
      };
    }

    await fetchContests("miniContest");
    return { status: 1, message: "Mini-contest started" };
  },
});

const contestFormState = {
  kind: "contest" as ContestKind,
  mode: "create" as ContestFormMode,
  contestId: undefined as string | undefined,
  // the edited contest's date, kept as is when a manual start hides the field
  date: undefined as number | undefined,
};

const deleteContestState = {
  kind: "contest" as ContestKind,
  contestId: undefined as string | undefined,
  expectedPhrase: "",
};

const pageElement = $(".page.pageDashboard");

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

/** Date and time inputs read as UTC. */
function parseUtcDateTime(dateValue: string, timeValue: string): number | null {
  const date = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateValue);
  if (date === null) return null;
  const time = /^(\d{2}):(\d{2})$/.exec(timeValue === "" ? "00:00" : timeValue);
  if (time === null) return null;
  return Date.UTC(
    Number(date[1]),
    Number(date[2]) - 1,
    Number(date[3]),
    Number(time[1]),
    Number(time[2]),
  );
}

function formatUtcDateInput(timestamp: number): string {
  const date = new UTCDateMini(timestamp);
  return `${date.getUTCFullYear()}-${pad2(date.getUTCMonth() + 1)}-${pad2(date.getUTCDate())}`;
}

function formatUtcTimeInput(timestamp: number): string {
  const date = new UTCDateMini(timestamp);
  return `${pad2(date.getUTCHours())}:${pad2(date.getUTCMinutes())}`;
}

function formatContestDate(timestamp: number): string {
  return `${format(new UTCDateMini(timestamp), "dd MMM yyyy, HH:mm")} UTC`;
}

/** Minutes as HH:MM, mini-contests made before durations existed have none. */
function formatDuration(minutes: number | undefined): string {
  if (minutes === undefined) return "the rest of the day";
  return `${pad2(Math.floor(minutes / 60))}:${pad2(minutes % 60)}`;
}

function formatMiniContestSchedule(contest: MiniContest): string {
  const duration = `runs ${formatDuration(contest.durationMinutes)}`;
  if (contest.startMode !== "manual") {
    return `${formatContestDate(contest.date)} · ${duration}`;
  }
  const started =
    contest.startedAt === undefined
      ? "starts manually"
      : `started ${formatContestDate(contest.startedAt)}`;
  return `${started} · ${duration}`;
}

const MINI_CONTEST_STATUS_LABELS: Record<MiniContestStatus, string> = {
  waiting: "waiting to be started",
  scheduled: "scheduled",
  active: "live now",
  ended: "ended",
};

function getMiniContestStatusRow(contest: Contest | MiniContest): string {
  if (!("slug" in contest)) return "";
  const status = getMiniContestStatus(contest);
  return `<div class="contestStatus ${status}">${MINI_CONTEST_STATUS_LABELS[status]}</div>`;
}

function getStartMiniContestButton(contest: Contest | MiniContest): string {
  if (
    !("slug" in contest) ||
    contest.startMode !== "manual" ||
    contest.startedAt !== undefined
  ) {
    return "";
  }
  return `
            <button
              type="button"
              class="textButton startMiniContestButton"
              data-contest-id="${contest._id}"
            >
              <i class="fas fa-play"></i>
              start
            </button>`;
}

function getKindLabel(kind: ContestKind): string {
  return kind === "miniContest" ? "mini-contest" : "contest";
}

function getKindTitle(kind: ContestKind): string {
  return capitalizeFirstLetter(getKindLabel(kind));
}

function getContestsPanel(kind: ContestKind): JQuery {
  return pageElement.find(
    kind === "miniContest" ? ".miniContestsPanel" : ".contestsPanel",
  );
}

/** Both panels share the same markup, the surrounding panel tells them apart. */
/** Only marathon contests are announced in the countdown bar. */
function getRegisteredUsersButton(contest: Contest | MiniContest): string {
  if ("slug" in contest) return "";
  return `
            <button
              type="button"
              class="textButton registeredUsersContestButton"
              data-contest-id="${contest._id}"
            >
              <i class="fas fa-user-check"></i>
              registered users
            </button>`;
}

function getKindOfElement(element: HTMLElement): ContestKind {
  return $(element).closest(".miniContestsPanel").length > 0
    ? "miniContest"
    : "contest";
}

function findContest(
  kind: ContestKind,
  contestId: string,
): Contest | MiniContest | undefined {
  return (state.contests[kind].data as Contest[]).find(
    (entry) => entry._id === contestId,
  );
}

function getMiniContestUrl(slug: string): string {
  return `${location.origin}/mini-contest/${slug}`;
}

function getContestLinkRow(contest: Contest | MiniContest): string {
  if (!("slug" in contest)) return "";
  const url = getMiniContestUrl(contest.slug);
  return `
        <div class="contestLinkRow">
          <a class="contestLink" href="${url}" target="_blank" rel="noopener">${url}</a>
          <button
            type="button"
            class="textButton copyContestLinkButton"
            data-contest-id="${contest._id}"
          >
            <i class="fas fa-copy"></i>
            copy link
          </button>
          <button
            type="button"
            class="textButton contestQrCodeButton"
            data-contest-id="${contest._id}"
          >
            <i class="fas fa-qrcode"></i>
            generate QR code
          </button>
        </div>`;
}

function getDeleteContestConfirmPhrase(
  title: string,
  kind: ContestKind,
): string {
  return `I am sure I want to delete the ${title} ${getKindLabel(kind)}`;
}

/** Returns escaped HTML, a position can be free text. */
function formatPrizeRange(
  fromPosition: ContestPrize["fromPosition"],
  toPosition?: ContestPrize["toPosition"],
): string {
  if (toPosition === undefined || toPosition === fromPosition) {
    return escapeHtml(String(fromPosition));
  }
  return `${escapeHtml(String(fromPosition))}–${escapeHtml(String(toPosition))}`;
}

function updateSectionButtons(): void {
  pageElement.find(".sectionButtons button").removeClass("active");
  pageElement
    .find(`.sectionButtons button[data-section='${state.section}']`)
    .addClass("active");
}

function renderContestsList(kind: ContestKind): void {
  const list = getContestsPanel(kind).find(".contestsList");
  const contests: (Contest | MiniContest)[] = state.contests[kind].data;
  list.empty();

  if (contests.length === 0) {
    list.append(`<div class="empty">No ${getKindLabel(kind)}s yet</div>`);
    return;
  }

  for (const contest of contests) {
    const prizeRows = contest.prizes
      .map(
        (prize) => `
          <tr>
            <td>${formatPrizeRange(prize.fromPosition, prize.toPosition)}</td>
            <td>${escapeHtml(prize.reward)}</td>
          </tr>
        `,
      )
      .join("");

    list.append(`
      <div class="contestCard" data-contest-id="${contest._id}">
        <div class="contestCardHeader">
          <div class="contestMeta">
            <div class="contestTitle">${escapeHtml(contest.title)}</div>
            <div class="contestDate">${
              "slug" in contest
                ? formatMiniContestSchedule(contest)
                : formatContestDate(contest.date)
            }</div>
            ${getMiniContestStatusRow(contest)}
          </div>
          <div class="contestCardActions">${getStartMiniContestButton(contest)}${getRegisteredUsersButton(contest)}
            <button
              type="button"
              class="textButton editContestButton"
              data-contest-id="${contest._id}"
            >
              <i class="fas fa-pencil-alt"></i>
              edit
            </button>
            <button
              type="button"
              class="textButton leaderboardContestButton"
              data-contest-id="${contest._id}"
            >
              <i class="fas fa-list-ol"></i>
              leaderboard
            </button>
            <button
              type="button"
              class="textButton deleteContestButton"
              data-contest-id="${contest._id}"
            >
              <i class="fas fa-trash-alt"></i>
              delete
            </button>
          </div>
        </div>
        ${getContestLinkRow(contest)}
        <div class="leaderboardPublicRow">
          <span class="leaderboardPublicLabel">Make Leaderboard Public?</span>
          <div class="ynToggle" role="group" aria-label="Make Leaderboard Public?">
            <button
              type="button"
              class="leaderboardPublicOption${contest.leaderboardPublic ? " active" : ""}"
              data-contest-id="${contest._id}"
              data-value="yes"
              aria-pressed="${contest.leaderboardPublic ? "true" : "false"}"
            >
              Y
            </button>
            <button
              type="button"
              class="leaderboardPublicOption${!contest.leaderboardPublic ? " active" : ""}"
              data-contest-id="${contest._id}"
              data-value="no"
              aria-pressed="${contest.leaderboardPublic ? "false" : "true"}"
            >
              N
            </button>
          </div>
        </div>
        <table class="prizeTable">
          <thead>
            <tr>
              <th>position</th>
              <th>reward</th>
            </tr>
          </thead>
          <tbody>${prizeRows}</tbody>
        </table>
      </div>
    `);
  }
}

function getRegionNumberFromGeocode(geocode?: string): number | null {
  if (geocode === undefined || geocode.trim() === "") return null;
  const firstDigit = geocode.match(/\d/)?.[0];
  if (firstDigit === undefined) return null;
  const n = Number(firstDigit);
  if (!Number.isInteger(n) || n < 0 || n > 9) return null;
  return n === 0 ? 10 : n;
}

function updateAdminsOnlyButtons(): void {
  const toolbar = pageElement.find(".usersTableToolbar .adminsOnlyButtons");
  toolbar
    .find(".allUsers")
    .toggleClass("active", !state.usersFilters.adminsOnly);
  toolbar
    .find(".adminsOnly")
    .toggleClass("active", state.usersFilters.adminsOnly);
}

function ensureUsersFilters(): void {
  // the page markup is rebuilt on every visit; put the active search back
  const searchInput = pageElement.find(".usersTableToolbar .usersSearch");
  if (!searchInput.is(":focus")) {
    searchInput.val(state.usersFilters.search);
  }
  if (usersFiltersInitialized) return;
  initDashboardUsersFilters(handleUsersFilterChange);
  usersFiltersInitialized = true;
}

function handleUsersFilterChange(values: DashboardUsersFilterValues): void {
  state.usersFilters.regionFilter = values.regionFilter;
  state.usersFilters.sectionFilter = values.sectionFilter;
  state.usersFilters.statusFilter = values.statusFilter;
  state.usersPage = 0;
  void fetchUsers();
}

function updateUsersTableCount(displayedCount: number): void {
  const countLabel =
    displayedCount === 1 ? "1 user" : `${displayedCount} users`;
  pageElement.find(".usersTableCount").text(countLabel);
}

const USERS_PAGE_SIZE = 50;

function normalizeStatus(status?: string): string {
  return status?.trim().toUpperCase() ?? "";
}

function getUserStatusLabel(status?: string): string {
  const code = normalizeStatus(status);
  if (code === "") return "No Status";
  return USER_STATUS_LABELS[code] ?? status ?? "No Status";
}

function getUsersPageCount(): number {
  return Math.max(1, Math.ceil(state.usersCount / USERS_PAGE_SIZE));
}

function renderUsersPagination(): void {
  const pager = pageElement.find(".usersPagination");
  const pageCount = getUsersPageCount();
  pager.toggleClass("hidden", pageCount <= 1);
  pager.find(".pageInfo").text(`Page ${state.usersPage + 1} of ${pageCount}`);
  pager
    .find(".prevPage")
    .prop("disabled", state.usersLoading || state.usersPage === 0);
  pager
    .find(".nextPage")
    .prop("disabled", state.usersLoading || state.usersPage >= pageCount - 1);
}

function renderUsersList(): void {
  const list = pageElement.find(".usersList");
  list.empty();

  const users = state.users;
  updateUsersTableCount(state.usersCount);
  renderUsersPagination();

  if (users.length === 0) {
    const hasFilters =
      state.usersFilters.adminsOnly ||
      state.usersFilters.regionFilter !== "" ||
      state.usersFilters.sectionFilter !== "" ||
      state.usersFilters.statusFilter !== "" ||
      state.usersFilters.search !== "";
    list.append(
      `<div class="empty">${
        hasFilters ? "No users match your search and filters" : "No users found"
      }</div>`,
    );
    return;
  }

  const rows = users
    .map((user) => {
      const displayName =
        user.displayName.trim() === "" ? "Member" : user.displayName;
      const regionNumber = getRegionNumberFromGeocode(user.geocode);
      const region =
        regionNumber !== null
          ? escapeHtml(
              getRegionNameByCode(String(regionNumber)) ??
                `Region ${regionNumber}`,
            )
          : '<span class="emptyCell">—</span>';
      const section =
        user.geocode !== undefined
          ? escapeHtml(getSectionNameByGeocode(user.geocode) ?? user.geocode)
          : '<span class="emptyCell">—</span>';
      const grade =
        user.grade !== undefined
          ? escapeHtml(user.grade)
          : '<span class="emptyCell">—</span>';
      const status = escapeHtml(getUserStatusLabel(user.status));
      const uidAttr = escapeHtml(user.uid);
      const setAdminAction = user.isAdmin
        ? ""
        : `<button type="button" class="setAdminAction" data-uid="${uidAttr}">set as admin</button>`;
      const removeAdminAction = user.isAdmin
        ? `<button type="button" class="removeAdminAction" data-uid="${uidAttr}">remove admin</button>`
        : "";
      // admins can already manage mini-contests
      const miniCreatorAction = user.isAdmin
        ? ""
        : user.isMiniContestCreator
          ? `<button type="button" class="removeMiniCreatorAction" data-uid="${uidAttr}">remove mini-contest creator</button>`
          : `<button type="button" class="setMiniCreatorAction" data-uid="${uidAttr}">set as mini-contest creator</button>`;

      const copyEmailAction =
        user.email !== undefined && user.email !== ""
          ? `<button type="button" class="copyEmailAction" data-email="${escapeHtml(user.email)}"><i class="fas fa-fw fa-copy"></i> copy email</button>`
          : `<button type="button" class="copyEmailAction" disabled title="This user has no email address"><i class="fas fa-fw fa-copy"></i> copy email</button>`;

      return `
        <tr>
          <td>
            <div class="userNameCell">
            <span class="userName">${escapeHtml(displayName)}</span>
            ${
              user.isAdmin
                ? `<span class="adminBadge" title="Admin"><i class="fas fa-shield-alt"></i> admin</span>`
                : user.isMiniContestCreator
                  ? `<span class="adminBadge" title="Full access to the mini-contests tab only"><i class="fas fa-link"></i> mini-contest creator</span>`
                  : ""
            }
            </div>
          </td>
          <td>${region}</td>
          <td>${section}</td>
          <td>${grade}</td>
          <td>${status}</td>
          <td class="userActionsCell">
            <div class="userActions">
              <button
                type="button"
                class="textButton userActionsButton"
                aria-label="User actions"
                data-uid="${escapeHtml(user.uid)}"
              >
                <i class="fas fa-ellipsis-h"></i>
              </button>
              <div class="userActionsMenu hidden">
                <button type="button" class="viewAccountAction" data-uid="${escapeHtml(user.uid)}"><i class="fas fa-fw fa-user"></i> view account</button>
                ${copyEmailAction}
                ${setAdminAction}
                ${removeAdminAction}
                ${miniCreatorAction}
              </div>
            </div>
          </td>
        </tr>
      `;
    })
    .join("");

  list.append(`
    <table class="usersTable">
      <thead>
        <tr>
          <th>name</th>
          <th>region</th>
          <th>section</th>
          <th>grade</th>
          <th>status</th>
          <th class="userActionsHeader"></th>
        </tr>
      </thead>
      <tbody>${rows}</tbody>
    </table>
  `);
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function applyAnalyticsUrlParams(
  params: z.infer<typeof DashboardUrlParamsSchema> | undefined,
): void {
  if (params === undefined) return;
  if (params.range !== undefined) state.analytics.range = params.range;
  state.analytics.limits = {
    countries: parseAnalyticsLimit(params.limitCountries),
    pages: parseAnalyticsLimit(params.limitPages),
    landings: parseAnalyticsLimit(params.limitLandings),
    referrers: parseAnalyticsLimit(params.limitReferrers),
  };
}

function stopAnalyticsPolling(): void {
  if (analyticsPollTimer === undefined) return;
  window.clearInterval(analyticsPollTimer);
  analyticsPollTimer = undefined;
}

function startAnalyticsPolling(): void {
  stopAnalyticsPolling();
  analyticsPollTimer = window.setInterval(() => {
    void refreshRealtimeUsers();
  }, 60_000);
}

async function refreshRealtimeUsers(): Promise<void> {
  if (state.section !== "analytics" || state.analytics.data === undefined) {
    return;
  }
  const response = await Ape.analytics.realtime();
  if (response.status !== 200 || state.analytics.data === undefined) return;
  state.analytics.data.realtimeUsers = response.body.data.users;
  DashboardAnalytics.setRealtimeUsers(response.body.data.users);
}

async function fetchAnalytics(): Promise<void> {
  const requestId = ++analyticsRequestId;
  state.analytics.loading = true;
  state.analytics.error = undefined;
  state.analytics.device = "desktop";
  updateContent();

  const [response, siteStatsResponse] = await Promise.all([
    Ape.analytics.get({
      query: {
        range: state.analytics.range,
        limitCountries: state.analytics.limits.countries,
        limitPages: state.analytics.limits.pages,
        limitLandings: state.analytics.limits.landings,
        limitReferrers: state.analytics.limits.referrers,
      },
    }),
    Ape.analytics.siteStats(),
  ]);

  if (requestId !== analyticsRequestId) return;

  // these come from the site's own database, a Google Analytics failure
  // shouldn't hide them and the other way round
  state.analytics.siteStats =
    siteStatsResponse.status === 200 ? siteStatsResponse.body.data : undefined;

  state.analytics.loading = false;
  if (response.status === 200) {
    state.analytics.data = response.body.data;
    state.analytics.error = undefined;
    startAnalyticsPolling();
  } else {
    state.analytics.data = undefined;
    state.analytics.error = response.body.message ?? "Failed to load analytics";
    stopAnalyticsPolling();
    Notifications.add(state.analytics.error, -1);
  }

  updateContent();
}

function getSectionKind(section: DashboardSection): ContestKind | null {
  if (section === "contests") return "contest";
  if (section === "mini-contests") return "miniContest";
  return null;
}

function updateContent(): void {
  pageElement
    .find(".contestsPanel")
    .toggleClass("hidden", state.section !== "contests");
  pageElement
    .find(".miniContestsPanel")
    .toggleClass("hidden", state.section !== "mini-contests");
  pageElement
    .find(".usersPanel")
    .toggleClass("hidden", state.section !== "users");
  pageElement
    .find(".analyticsPanel")
    .toggleClass("hidden", state.section !== "analytics");
  pageElement.find(".faqPanel").toggleClass("hidden", state.section !== "faq");
  pageElement
    .find(".announcementsPanel")
    .toggleClass("hidden", state.section !== "announcements");
  pageElement
    .find(".batchNotesPanel")
    .toggleClass("hidden", state.section !== "batch-notes");
  pageElement
    .find(".badgesPanel")
    .toggleClass("hidden", state.section !== "badges");
  pageElement.find(".seoPanel").toggleClass("hidden", state.section !== "seo");
  pageElement
    .find(".anticheatPanel")
    .toggleClass("hidden", state.section !== "anticheat");

  // these panels render themselves, see elements/dashboard-faq,
  // elements/dashboard-announcements, elements/dashboard-batch-notes,
  // elements/dashboard-badges and elements/dashboard-seo
  if (
    state.section === "faq" ||
    state.section === "announcements" ||
    state.section === "batch-notes" ||
    state.section === "badges" ||
    state.section === "seo" ||
    state.section === "anticheat"
  ) {
    return;
  }

  if (state.section === "analytics") {
    const analytics = state.analytics;
    pageElement
      .find(".analyticsLoading")
      .toggleClass("hidden", !analytics.loading);
    pageElement
      .find(".analyticsError")
      .toggleClass("hidden", analytics.error === undefined);
    pageElement.find(".analyticsError p").text(analytics.error ?? "");
    const ready =
      !analytics.loading &&
      analytics.error === undefined &&
      analytics.data !== undefined;
    pageElement.find(".analyticsBody").toggleClass("hidden", !ready);
    if (ready && analytics.data !== undefined) {
      void DashboardAnalytics.renderAnalytics({
        // the account name is the membership id, greet by first name instead
        welcome: DashboardAnalytics.formatWelcome(
          getAccountClaimsFromStoredToken()?.firstName ??
            DB.getSnapshot()?.firstName,
        ),
        range: analytics.range,
        device: analytics.device,
        limits: analytics.limits,
        data: analytics.data,
      });
      void DashboardAnalytics.renderSiteStats(analytics.siteStats);
    }
    return;
  }

  const kind = getSectionKind(state.section);
  if (kind !== null) {
    const panel = getContestsPanel(kind);
    const { loading, error } = state.contests[kind];
    panel.find(".loading").toggleClass("hidden", !loading);
    panel.find(".error").toggleClass("hidden", error === undefined);
    panel.find(".error p").text(error ?? "");

    if (loading || error !== undefined) {
      panel.find(".contestsList").empty();
      return;
    }

    renderContestsList(kind);
    return;
  }

  pageElement
    .find(".usersPanel .usersLoading")
    .toggleClass("hidden", !state.usersLoading);
  pageElement
    .find(".usersPanel .usersError")
    .toggleClass("hidden", state.usersError === undefined);
  pageElement.find(".usersPanel .usersError p").text(state.usersError ?? "");
  // Keep the toolbar up while a page or filter change loads, so the filters
  // don't jump around; only hide it before the first load or on error.
  const toolbarHidden = !state.usersLoaded || state.usersError !== undefined;
  const usersTableHidden = state.usersLoading || state.usersError !== undefined;
  pageElement.find(".usersTableToolbar").toggleClass("hidden", toolbarHidden);
  pageElement.find(".usersTableCount").toggleClass("hidden", usersTableHidden);

  if (usersTableHidden) {
    pageElement.find(".usersList").empty();
    pageElement.find(".usersPagination").addClass("hidden");
    if (!toolbarHidden) {
      ensureUsersFilters();
      updateAdminsOnlyButtons();
    }
    return;
  }

  ensureUsersFilters();
  updateAdminsOnlyButtons();
  attachUserActionsMenuListener();
  renderUsersList();
}

async function fetchContests(kind: ContestKind): Promise<void> {
  const contestsState = state.contests[kind];
  contestsState.loading = true;
  contestsState.error = undefined;
  updateContent();

  let response;
  if (kind === "miniContest") {
    response = await Ape.miniContests.get();
    state.contests.miniContest.data =
      response.status === 200 ? response.body.data : [];
  } else {
    response = await Ape.contests.get();
    state.contests.contest.data =
      response.status === 200 ? response.body.data : [];
  }

  contestsState.loading = false;

  if (response.status !== 200) {
    contestsState.error =
      response.body.message ?? `Failed to load ${getKindLabel(kind)}s`;
    Notifications.add(contestsState.error, -1);
  }

  updateContent();
}

let usersRequestId = 0;

async function fetchUsers(): Promise<void> {
  const requestId = ++usersRequestId;
  state.usersLoading = true;
  state.usersError = undefined;
  updateContent();

  const filters = state.usersFilters;
  const response = await Ape.users.listUsersPage({
    query: {
      page: state.usersPage,
      pageSize: USERS_PAGE_SIZE,
      ...(filters.adminsOnly ? { adminsOnly: true } : {}),
      ...(filters.regionFilter !== ""
        ? { regionFilter: filters.regionFilter }
        : {}),
      ...(filters.sectionFilter !== ""
        ? { sectionFilter: filters.sectionFilter }
        : {}),
      ...(filters.statusFilter !== ""
        ? { statusFilter: filters.statusFilter }
        : {}),
      ...(filters.search !== "" ? { search: filters.search } : {}),
    },
  });

  // A newer request (filter or page change) has started; drop this result.
  if (requestId !== usersRequestId) return;

  state.usersLoading = false;

  if (response.status === 200) {
    const { users, count } = response.body.data;
    state.usersCount = count;
    // The page can fall off the end (e.g. a user lost their role); step back.
    const lastPage = Math.max(0, Math.ceil(count / USERS_PAGE_SIZE) - 1);
    if (users.length === 0 && state.usersPage > lastPage) {
      state.usersPage = lastPage;
      void fetchUsers();
      return;
    }
    state.users = users;
    state.usersLoaded = true;
    state.usersError = undefined;
  } else {
    state.users = [];
    state.usersCount = 0;
    state.usersError = response.body.message ?? "Failed to load users";
    Notifications.add(state.usersError, -1);
  }

  updateContent();
}

function createPrizeRow(prize?: ContestPrize): HTMLElement {
  const row = document.createElement("div");
  row.className = "prizeRow";
  row.innerHTML = `
    <label>
      from position
      <input type="text" maxlength="100" class="fromPosition" required />
    </label>
    <label>
      to position (optional)
      <input type="text" maxlength="100" class="toPosition" />
    </label>
    <label>
      reward
      <input type="text" class="reward" required />
    </label>
    <button type="button" class="textButton removePrizeButton" aria-label="Remove prize">
      <i class="fas fa-times"></i>
    </button>
  `;

  if (prize !== undefined) {
    const rowEl = $(row);
    rowEl.find(".fromPosition").val(String(prize.fromPosition));
    if (prize.toPosition !== undefined) {
      rowEl.find(".toPosition").val(String(prize.toPosition));
    }
    rowEl.find(".reward").val(prize.reward);
  }

  return row;
}

function getContestFormModal(): JQuery {
  return $(contestFormModal.getModal());
}

/** Which popup text each details box holds for this kind of contest. */
function getContestInfoVariants(kind: ContestKind): {
  upcoming: ContestInfoVariant | null;
  active: ContestInfoVariant;
} {
  // mini-contests have no countdown bar, so only the page popup
  return kind === "miniContest"
    ? { upcoming: null, active: "mini" }
    : { upcoming: "upcoming", active: "active" };
}

function fillContestInfoFields(contest?: Contest): void {
  const modal = getContestFormModal();
  const variants = getContestInfoVariants(contestFormState.kind);
  const isMini = contestFormState.kind === "miniContest";

  modal
    .find(".contestInfoField[data-info='upcoming']")
    .toggleClass("hidden", variants.upcoming === null);
  modal
    .find(".contestActiveInfoLabel")
    .text(
      isMini
        ? '"Check details" on the mini-contest page'
        : '"Check details" while the contest runs',
    );
  modal
    .find(".contestActiveInfoHint")
    .text(
      isMini
        ? 'Opened from "More info" on the mini-contest page.'
        : 'Opened from "More info" on the contest page.',
    );

  const fill = (name: string, variant: ContestInfoVariant | null): void => {
    if (variant === null) return;
    modal
      .find(`textarea[name='${name}']`)
      .val(
        contest === undefined
          ? DEFAULT_CONTEST_INFO[variant]
          : getContestInfoText(contest, variant),
      );
  };
  fill("upcomingInfo", variants.upcoming);
  fill("activeInfo", variants.active);
}

/** Unchanged defaults are saved empty, so later default edits still apply. */
function readContestInfoField(
  name: string,
  variant: ContestInfoVariant | null,
): string | undefined {
  if (variant === null) return undefined;
  const value = getContestFormModal()
    .find(`textarea[name='${name}']`)
    .val() as string;
  return value.trim() === DEFAULT_CONTEST_INFO[variant].trim() ? "" : value;
}

function getStartMode(): MiniContestStartMode {
  return getContestFormModal()
    .find(".startModeOption.active")
    .attr("data-value") === "manual"
    ? "manual"
    : "auto";
}

/** Mini-contests can start manually, then the time does not apply. */
function setStartMode(mode: MiniContestStartMode): void {
  const modal = getContestFormModal();
  modal.find(".startModeOption").each(function () {
    const selected = $(this).attr("data-value") === mode;
    $(this)
      .toggleClass("active", selected)
      .attr("aria-checked", selected ? "true" : "false");
  });
  modal
    .find(".startModeHint")
    .text(
      mode === "manual"
        ? 'Starts when you press "start" on the dashboard.'
        : "Starts on its own at the date and time below.",
    );

  // a manual start has no date or time, it starts when "start" is pressed
  const hideTime = contestFormState.kind === "miniContest" && mode === "manual";
  modal.find(".contestDateField").toggleClass("hidden", hideTime);
  modal.find(".contestTimeField").toggleClass("hidden", hideTime);
  // a hidden required input would still block the submit
  modal.find("input[name='date']").prop("disabled", hideTime);
  modal.find("input[name='time']").prop("disabled", hideTime);
}

function setDuration(minutes: number): void {
  const modal = getContestFormModal();
  modal.find("input[name='durationHours']").val(pad2(Math.floor(minutes / 60)));
  modal.find("input[name='durationMinutes']").val(pad2(minutes % 60));
}

function readDuration(): number | null {
  const modal = getContestFormModal();
  const read = (name: string): number => {
    const value = (modal.find(`input[name='${name}']`).val() as string).trim();
    return value === "" ? 0 : Number(value);
  };
  const hours = read("durationHours");
  const minutes = read("durationMinutes");
  if (
    !Number.isInteger(hours) ||
    !Number.isInteger(minutes) ||
    hours < 0 ||
    hours > 99 ||
    minutes < 0 ||
    minutes > 59
  ) {
    return null;
  }
  const total = hours * 60 + minutes;
  return total > 0 ? total : null;
}

/** Fields that only mini-contests have, and the time hint for each kind. */
function updateKindFields(): void {
  const modal = getContestFormModal();
  const isMini = contestFormState.kind === "miniContest";
  modal.find(".miniContestOnly").toggleClass("hidden", !isMini);
  modal.find(".slugPrefix").text(`${location.origin}/mini-contest/`);
  modal
    .find(".contestTimeHint")
    .text(
      isMini
        ? "It starts at this time and runs for the duration below."
        : "The contest starts at this time and ends at 23:59:59 UTC that day.",
    );
}

function resetContestForm(): void {
  const form = contestFormModal.getModal();
  if (form instanceof HTMLFormElement) {
    form.reset();
  }
  const modal = getContestFormModal();
  const prizeList = modal.find(".prizeList");
  prizeList.empty();
  prizeList.append(createPrizeRow());
  fillContestInfoFields();
  updateKindFields();
  setStartMode("auto");
  setDuration(MINI_CONTEST_DEFAULT_DURATION_MINUTES);
  modal.find(".formError").addClass("hidden").text("");
}

function populateContestForm(contest: Contest | MiniContest): void {
  const form = contestFormModal.getModal();
  if (form instanceof HTMLFormElement) {
    form.reset();
  }

  const modal = getContestFormModal();
  contestFormState.date = contest.date;
  modal.find("input[name='title']").val(contest.title);
  modal.find("input[name='date']").val(formatUtcDateInput(contest.date));
  modal.find("input[name='time']").val(formatUtcTimeInput(contest.date));

  const prizeList = modal.find(".prizeList");
  prizeList.empty();
  for (const prize of contest.prizes) {
    prizeList.append(createPrizeRow(prize));
  }
  fillContestInfoFields(contest);

  updateKindFields();
  if ("slug" in contest) {
    modal.find("input[name='slug']").val(contest.slug);
    setStartMode(contest.startMode ?? "auto");
    setDuration(
      contest.durationMinutes ?? MINI_CONTEST_DEFAULT_DURATION_MINUTES,
    );
  } else {
    setStartMode("auto");
  }

  modal.find(".formError").addClass("hidden").text("");
}

function updateContestFormModalUi(): void {
  const modal = getContestFormModal();
  const isEdit = contestFormState.mode === "edit";
  const label = getKindLabel(contestFormState.kind);
  modal
    .find(".contestFormTitle")
    .text(isEdit ? `Edit ${label}` : `Create ${label}`);
  modal.find(".contestFormSubmitButton").text(isEdit ? "save" : "create");
}

function readPrizesFromForm(): CreateContestRequest["prizes"] | string {
  const prizes: CreateContestRequest["prizes"] = [];
  const rows = getContestFormModal().find(".prizeRow");

  if (rows.length === 0) {
    return "Add at least one prize";
  }

  let invalid = false;

  rows.each(function () {
    const fromRaw = $(this).find(".fromPosition").val() as string;
    const toRaw = $(this).find(".toPosition").val() as string;
    const reward = ($(this).find(".reward").val() as string).trim();

    // a whole number is a rank, anything else is kept as written
    const toRank = (text: string): number | string =>
      /^[1-9]\d*$/.test(text) ? Number(text) : text;
    const fromPosition = toRank(fromRaw.trim());
    const toText = toRaw.trim();
    const toPosition = toText === "" ? undefined : toRank(toText);

    if (fromPosition === "") {
      invalid = true;
      return;
    }

    // ranks must not go backwards, free text is not compared
    if (
      typeof fromPosition === "number" &&
      typeof toPosition === "number" &&
      toPosition < fromPosition
    ) {
      invalid = true;
      return;
    }

    if (reward === "") {
      invalid = true;
      return;
    }

    prizes.push({
      fromPosition,
      toPosition,
      reward,
    });
  });

  if (invalid || prizes.length !== rows.length) {
    return "Fill in valid prize details for each row";
  }

  return prizes;
}

const contestFormModal = new AnimatedModal({
  dialogId: "createContestModal",
  setup: async (modalEl): Promise<void> => {
    $(modalEl).on("click", ".addPrizeButton", () => {
      $(modalEl).find(".prizeList").append(createPrizeRow());
    });

    $(modalEl).on("click", ".startModeOption", function () {
      setStartMode($(this).attr("data-value") === "manual" ? "manual" : "auto");
    });

    // slugs are lowercase, so typing in capitals still works
    $(modalEl).on("input", "input[name='slug']", function () {
      const input = this as HTMLInputElement;
      const lower = input.value.toLowerCase().replace(/\s+/g, "-");
      if (lower !== input.value) input.value = lower;
    });

    $(modalEl).on("click", ".resetContestInfoButton", function () {
      const field = $(this).closest(".contestInfoField");
      const variants = getContestInfoVariants(contestFormState.kind);
      const variant =
        field.attr("data-info") === "upcoming"
          ? variants.upcoming
          : variants.active;
      if (variant === null) return;
      field.find("textarea").val(DEFAULT_CONTEST_INFO[variant]);
    });

    $(modalEl).on("click", ".removePrizeButton", function () {
      const prizeList = $(modalEl).find(".prizeList");
      if (prizeList.find(".prizeRow").length <= 1) return;
      $(this).closest(".prizeRow").remove();
    });

    $(modalEl).on("submit", (event) => {
      void submitContestForm(event);
    });
  },
});

function getDeleteContestModal(): JQuery {
  return $(deleteContestModal.getModal());
}

function updateDeleteContestSubmitState(): void {
  const modal = getDeleteContestModal();
  const input = (
    modal.find("input[name='confirmText']").val() as string
  ).trim();
  modal
    .find(".deleteContestSubmitButton")
    .prop("disabled", input !== deleteContestState.expectedPhrase);
}

function resetDeleteContestForm(): void {
  const form = deleteContestModal.getModal();
  if (form instanceof HTMLFormElement) {
    form.reset();
  }

  const modal = getDeleteContestModal();
  modal.find(".formError").addClass("hidden").text("");
  updateDeleteContestSubmitState();
}

const deleteContestModal = new AnimatedModal({
  dialogId: "deleteContestModal",
  setup: async (modalEl): Promise<void> => {
    $(modalEl).on("input", "input[name='confirmText']", () => {
      updateDeleteContestSubmitState();
    });

    $(modalEl).on("click", ".cancelDeleteContestButton", () => {
      void deleteContestModal.hide();
    });

    $(modalEl).on("submit", (event) => {
      void submitDeleteContest(event);
    });
  },
});

async function submitContestForm(event: {
  preventDefault: () => void;
}): Promise<void> {
  event.preventDefault();

  const modal = getContestFormModal();
  const title = (modal.find("input[name='title']").val() as string).trim();
  const dateValue = modal.find("input[name='date']").val() as string;
  const isMini = contestFormState.kind === "miniContest";
  const startMode = isMini ? getStartMode() : "auto";
  // a manual start has no date field: keep the edited contest's date, or
  // today for a new one (the start time is set when "start" is pressed)
  const date =
    startMode === "manual"
      ? contestFormState.mode === "edit" && contestFormState.date !== undefined
        ? contestFormState.date
        : new Date().setUTCHours(0, 0, 0, 0)
      : parseUtcDateTime(
          dateValue,
          modal.find("input[name='time']").val() as string,
        );
  const prizes = readPrizesFromForm();
  const errorEl = modal.find(".formError");

  if (title === "") {
    errorEl.removeClass("hidden").text("Title is required");
    return;
  }

  if (date === null) {
    errorEl.removeClass("hidden").text("Date and time are required");
    return;
  }

  if (typeof prizes === "string") {
    errorEl.removeClass("hidden").text(prizes);
    return;
  }

  const slugValue = (modal.find("input[name='slug']").val() as string).trim();
  const slug = MiniContestSlugSchema.safeParse(slugValue);
  if (isMini && slugValue !== "" && !slug.success) {
    errorEl
      .removeClass("hidden")
      .text(
        "URL slug can only have lowercase letters, numbers and single dashes",
      );
    return;
  }

  const durationMinutes = readDuration();
  if (isMini && durationMinutes === null) {
    errorEl
      .removeClass("hidden")
      .text("Duration must be between 00:01 and 99:59");
    return;
  }

  errorEl.addClass("hidden").text("");
  modal.find(".contestFormSubmitButton").prop("disabled", true);

  const variants = getContestInfoVariants(contestFormState.kind);
  const body = {
    title,
    date,
    prizes,
    upcomingInfo: readContestInfoField("upcomingInfo", variants.upcoming),
    activeInfo: readContestInfoField("activeInfo", variants.active),
  };
  const { kind, mode, contestId } = contestFormState;
  const isEdit = mode === "edit" && contestId !== undefined;
  let response;
  if (isMini) {
    const miniBody = {
      ...body,
      // left empty, a new one gets a random slug and an edit keeps its own
      slug: slug.success ? slug.data : undefined,
      startMode,
      durationMinutes: durationMinutes ?? MINI_CONTEST_DEFAULT_DURATION_MINUTES,
    };
    response = isEdit
      ? await Ape.miniContests.update({
          params: { contestId },
          body: miniBody,
        })
      : await Ape.miniContests.create({ body: miniBody });
  } else {
    response = isEdit
      ? await Ape.contests.update({ params: { contestId }, body })
      : await Ape.contests.create({ body });
  }

  modal.find(".contestFormSubmitButton").prop("disabled", false);

  if (response.status === 200) {
    Notifications.add(
      `${getKindTitle(kind)} ${mode === "edit" ? "updated" : "created"}`,
      1,
    );
    void contestFormModal.hide();
    await fetchContests(kind);
    return;
  }

  errorEl
    .removeClass("hidden")
    .text(response.body.message ?? `Failed to save ${getKindLabel(kind)}`);
}

function openCreateContestModal(kind: ContestKind): void {
  contestFormState.kind = kind;
  contestFormState.mode = "create";
  contestFormState.contestId = undefined;
  contestFormState.date = undefined;
  resetContestForm();
  updateContestFormModalUi();
  void contestFormModal.show({
    focusFirstInput: true,
  });
}

function openEditContestModal(kind: ContestKind, contestId: string): void {
  const contest = findContest(kind, contestId);
  if (contest === undefined) {
    Notifications.add(`${getKindTitle(kind)} not found`, -1);
    return;
  }

  contestFormState.kind = kind;

  contestFormState.mode = "edit";
  contestFormState.contestId = contestId;
  populateContestForm(contest);
  updateContestFormModalUi();
  void contestFormModal.show({
    focusFirstInput: true,
  });
}

function openDeleteContestModal(kind: ContestKind, contestId: string): void {
  const contest = findContest(kind, contestId);
  if (contest === undefined) {
    Notifications.add(`${getKindTitle(kind)} not found`, -1);
    return;
  }

  // if (isContestDateToday(contest.date)) {
  //   Notifications.add("Cannot delete a contest scheduled for today", -1);
  //   return;
  // }

  deleteContestState.kind = kind;
  deleteContestState.contestId = contestId;
  deleteContestState.expectedPhrase = getDeleteContestConfirmPhrase(
    contest.title,
    kind,
  );

  const modal = getDeleteContestModal();
  modal.find(".deleteContestTitle").text(`Delete ${getKindLabel(kind)}`);
  modal.find(".confirmPhrase").text(deleteContestState.expectedPhrase);
  resetDeleteContestForm();

  void deleteContestModal.show({
    focusFirstInput: true,
  });
}

async function submitDeleteContest(event: {
  preventDefault: () => void;
}): Promise<void> {
  event.preventDefault();

  const modal = getDeleteContestModal();
  const errorEl = modal.find(".formError");
  const confirmText = (
    modal.find("input[name='confirmText']").val() as string
  ).trim();
  const { kind, contestId } = deleteContestState;

  if (contestId === undefined) {
    errorEl.removeClass("hidden").text(`${getKindTitle(kind)} not found`);
    return;
  }

  if (confirmText !== deleteContestState.expectedPhrase) {
    errorEl.removeClass("hidden").text("Confirmation phrase does not match");
    return;
  }

  errorEl.addClass("hidden").text("");
  modal.find(".deleteContestSubmitButton").prop("disabled", true);

  const response = await Ape[
    kind === "miniContest" ? "miniContests" : "contests"
  ].delete({
    params: { contestId },
  });

  modal.find(".deleteContestSubmitButton").prop("disabled", false);

  if (response.status === 200) {
    Notifications.add(`${getKindTitle(kind)} deleted`, 1);
    void deleteContestModal.hide();
    await fetchContests(kind);
    return;
  }

  errorEl
    .removeClass("hidden")
    .text(response.body.message ?? `Failed to delete ${getKindLabel(kind)}`);
}

pageElement.on("click", ".sectionButtons button", function () {
  const section = $(this).attr("data-section") as DashboardSection | undefined;
  if (section === undefined || state.section === section) return;
  if (
    DashboardAccess.isMiniContestCreatorOnly() &&
    section !== "mini-contests"
  ) {
    return;
  }
  state.section = section;
  updateSectionButtons();
  updateDashboardUrlParams();
  updateContent();
  const kind = getSectionKind(section);
  if (kind !== null && !state.contests[kind].loading) {
    void fetchContests(kind);
  }
  if (section === "users") {
    if (!state.usersLoaded && !state.usersLoading) {
      void fetchUsers();
    }
  }
  if (section === "analytics") {
    void fetchAnalytics();
  } else {
    stopAnalyticsPolling();
  }
  if (section === "faq") {
    void DashboardFaq.load();
  }
  if (section === "announcements") {
    void DashboardAnnouncements.load();
  }
  if (section === "batch-notes") {
    void DashboardBatchNotes.load();
  }
  if (section === "badges") {
    void DashboardBadges.load();
  }
  if (section === "seo") {
    void DashboardSeo.load();
  }
  if (section === "anticheat") {
    void DashboardAnticheat.load();
  }
});

pageElement.on("change", ".analyticsRange", function () {
  const value = $(this).val();
  const parsed = AnalyticsRangeSchema.safeParse(value);
  if (!parsed.success || parsed.data === state.analytics.range) return;
  state.analytics.range = parsed.data;
  updateDashboardUrlParams();
  void fetchAnalytics();
});

pageElement.on("click", ".deviceToggle", function () {
  const device = $(this).attr("data-device");
  if (device !== "desktop" && device !== "mobile") return;
  if (state.analytics.device === device || state.analytics.data === undefined) {
    return;
  }
  state.analytics.device = device;
  updateContent();
});

pageElement.on("click", ".analyticsShowMore", function () {
  const table = $(this).attr("data-table");
  const limits = state.analytics.limits;
  if (table === "countries") {
    limits.countries = limits.countries === 10 ? 50 : 10;
  } else if (table === "pages") {
    limits.pages = limits.pages === 10 ? 50 : 10;
  } else if (table === "landings") {
    limits.landings = limits.landings === 10 ? 50 : 10;
  } else if (table === "referrers") {
    limits.referrers = limits.referrers === 10 ? 50 : 10;
  } else {
    return;
  }
  updateDashboardUrlParams();
  void fetchAnalytics();
});

pageElement.on("click", ".usersTableToolbar .allUsers", () => {
  if (!state.usersFilters.adminsOnly) return;
  state.usersFilters.adminsOnly = false;
  state.usersPage = 0;
  updateAdminsOnlyButtons();
  void fetchUsers();
});

pageElement.on("click", ".usersTableToolbar .adminsOnly", () => {
  if (state.usersFilters.adminsOnly) return;
  state.usersFilters.adminsOnly = true;
  state.usersPage = 0;
  updateAdminsOnlyButtons();
  void fetchUsers();
});

let exportingUsers = false;

async function exportAllUsers(button: HTMLButtonElement): Promise<void> {
  if (exportingUsers) return;
  exportingUsers = true;
  button.disabled = true;
  const icon = button.querySelector("i");
  icon?.classList.replace("fa-file-csv", "fa-circle-notch");
  icon?.classList.add("fa-spin");

  try {
    const response = await Ape.users.listUsers();
    if (response.status !== 200) {
      Notifications.add(
        response.body.message ?? "Failed to export the users",
        -1,
      );
      return;
    }

    const users = response.body.data;
    downloadCsv(
      csvFileName("users"),
      [
        "name",
        "email",
        "IEEE id",
        "region",
        "section",
        "geocode",
        "grade",
        "status",
        "admin",
        "mini-contest creator",
      ],
      users.map((user) => {
        const regionNumber = getRegionNumberFromGeocode(user.geocode);
        return [
          user.displayName,
          user.email,
          user.uid,
          regionNumber !== null
            ? (getRegionNameByCode(String(regionNumber)) ??
              `Region ${regionNumber}`)
            : "",
          user.geocode !== undefined
            ? (getSectionNameByGeocode(user.geocode) ?? "")
            : "",
          user.geocode,
          user.grade,
          getUserStatusLabel(user.status),
          user.isAdmin ? "yes" : "no",
          user.isMiniContestCreator ? "yes" : "no",
        ];
      }),
    );
    Notifications.add(
      `Exported ${users.length} user${users.length === 1 ? "" : "s"}`,
      1,
    );
  } finally {
    exportingUsers = false;
    button.disabled = false;
    icon?.classList.remove("fa-spin");
    icon?.classList.replace("fa-circle-notch", "fa-file-csv");
  }
}

pageElement.on("click", ".usersTableToolbar .exportUsersButton", function () {
  void exportAllUsers(this as HTMLButtonElement);
});

pageElement.on("click", ".usersPagination .prevPage", () => {
  if (state.usersLoading || state.usersPage === 0) return;
  state.usersPage -= 1;
  void fetchUsers();
});

pageElement.on("click", ".usersPagination .nextPage", () => {
  if (state.usersLoading || state.usersPage >= getUsersPageCount() - 1) return;
  state.usersPage += 1;
  void fetchUsers();
});

pageElement.on("click", ".userActionsButton", function (event) {
  event.stopPropagation();
  const menu = $(this).siblings(".userActionsMenu");
  const isOpen = !menu.hasClass("hidden");
  closeUserActionsMenus();
  if (!isOpen) {
    menu.removeClass("hidden openUp");
    const rect = menu[0]?.getBoundingClientRect();
    const buttonTop = this.getBoundingClientRect().top;
    // flip up when it would leave the window and there is room above
    if (
      rect !== undefined &&
      rect.bottom > window.innerHeight &&
      buttonTop > rect.height
    ) {
      menu.addClass("openUp");
    }
  }
});

pageElement.on("click", ".userActionsMenu", (event) => {
  event.stopPropagation();
});

pageElement.on("click", ".viewAccountAction", function () {
  const uid = $(this).attr("data-uid");
  if (uid === undefined) return;
  closeUserActionsMenus();
  void NavigationEvent.dispatch({
    url: `/profile/${encodeURIComponent(uid)}?isUid`,
  });
});

pageElement.on("click", ".copyEmailAction", function () {
  const email = $(this).attr("data-email");
  if (email === undefined || email === "") return;
  closeUserActionsMenus();
  navigator.clipboard.writeText(email).then(
    () => {
      Notifications.add("Email copied to clipboard", 1);
    },
    () => {
      Notifications.add(`Could not copy to clipboard. Email: ${email}`, 0, {
        duration: 10,
      });
    },
  );
});

let usersSearchTimeout: ReturnType<typeof setTimeout> | undefined;

pageElement.on("input", ".usersTableToolbar .usersSearch", function () {
  const value = ($(this).val() as string).trim();
  clearTimeout(usersSearchTimeout);
  // wait for a pause in typing instead of querying on every key
  usersSearchTimeout = setTimeout(() => {
    if (value === state.usersFilters.search) return;
    state.usersFilters.search = value;
    state.usersPage = 0;
    void fetchUsers();
  }, 300);
});

pageElement.on("click", ".setAdminAction", function () {
  const uid = $(this).attr("data-uid");
  if (uid === undefined) return;
  closeUserActionsMenus();
  setUserAdminModal.show([uid], {});
});

pageElement.on("click", ".removeAdminAction", function () {
  const uid = $(this).attr("data-uid");
  if (uid === undefined) return;
  closeUserActionsMenus();
  removeUserAdminModal.show([uid], {});
});

pageElement.on("click", ".setMiniCreatorAction", function () {
  const uid = $(this).attr("data-uid");
  if (uid === undefined) return;
  closeUserActionsMenus();
  setMiniCreatorModal.show([uid], {});
});

pageElement.on("click", ".removeMiniCreatorAction", function () {
  const uid = $(this).attr("data-uid");
  if (uid === undefined) return;
  closeUserActionsMenus();
  removeMiniCreatorModal.show([uid], {});
});

pageElement.on("click", ".createContestButton", function () {
  openCreateContestModal(getKindOfElement(this));
});

pageElement.on("click", ".registeredUsersContestButton", function () {
  const contestId = $(this).attr("data-contest-id");
  if (contestId === undefined) return;
  const contest = findContest("contest", contestId);
  void ContestRegisteredUsersModal.show(
    contestId,
    contest !== undefined
      ? `Registered users: ${contest.title}`
      : "Registered users",
  );
});

pageElement.on("click", ".editContestButton", function () {
  const contestId = $(this).attr("data-contest-id");
  if (contestId === undefined) return;
  openEditContestModal(getKindOfElement(this), contestId);
});

pageElement.on("click", ".startMiniContestButton", function () {
  const contestId = $(this).attr("data-contest-id");
  if (contestId === undefined) return;
  startMiniContestModal.show([contestId], {});
});

pageElement.on("click", ".deleteContestButton", function () {
  if ($(this).prop("disabled") === true) return;
  const contestId = $(this).attr("data-contest-id");
  if (contestId === undefined) return;
  openDeleteContestModal(getKindOfElement(this), contestId);
});

pageElement.on("click", ".leaderboardPublicOption", function () {
  const contestId = $(this).attr("data-contest-id");
  const value = $(this).attr("data-value");
  if (contestId === undefined || (value !== "yes" && value !== "no")) return;
  const leaderboardPublic = value === "yes";
  const kind = getKindOfElement(this);
  const contest = findContest(kind, contestId);
  if (
    contest === undefined ||
    contest.leaderboardPublic === leaderboardPublic
  ) {
    return;
  }
  void setContestLeaderboardPublic(kind, contestId, leaderboardPublic);
});

async function setContestLeaderboardPublic(
  kind: ContestKind,
  contestId: string,
  leaderboardPublic: boolean,
): Promise<void> {
  const buttons = pageElement.find(
    `.leaderboardPublicOption[data-contest-id='${contestId}']`,
  );
  buttons.prop("disabled", true);

  const response = await Ape[
    kind === "miniContest" ? "miniContests" : "contests"
  ].setLeaderboardPublic({
    params: { contestId },
    body: { leaderboardPublic },
  });

  buttons.prop("disabled", false);

  if (response.status !== 200) {
    Notifications.add(
      response.body.message ?? "Failed to update leaderboard visibility",
      -1,
    );
    return;
  }

  const contest = findContest(kind, contestId);
  if (contest !== undefined) {
    contest.leaderboardPublic = leaderboardPublic;
  }
  renderContestsList(kind);
}

pageElement.on("click", ".leaderboardContestButton", function () {
  const contestId = $(this).attr("data-contest-id");
  if (contestId === undefined) return;
  const kind = getKindOfElement(this);
  const contest = findContest(kind, contestId);
  if (contest === undefined) return;
  void ContestLeaderboardModal.show(contest, kind);
});

pageElement.on("click", ".copyContestLinkButton", function () {
  const contestId = $(this).attr("data-contest-id");
  if (contestId === undefined) return;
  const contest = findContest("miniContest", contestId);
  if (contest === undefined || !("slug" in contest)) return;
  void copyMiniContestLink(contest.slug);
});

pageElement.on("click", ".contestQrCodeButton", function () {
  const contestId = $(this).attr("data-contest-id");
  if (contestId === undefined) return;
  const contest = findContest("miniContest", contestId);
  if (contest === undefined || !("slug" in contest)) return;
  void openMiniContestQrCode(contest.slug);
});

async function openMiniContestQrCode(slug: string): Promise<void> {
  // opened before any await, otherwise browsers treat it as an unwanted popup
  const tab = window.open("", "_blank");
  if (tab === null) {
    Notifications.add("Allow popups to open the QR code", -1);
    return;
  }

  const { data: blob, error } = await tryCatch(
    generateQrCodeImage(getMiniContestUrl(slug)),
  );
  if (error !== null) {
    tab.close();
    Notifications.add("Failed to generate QR code", -1);
    return;
  }

  // not revoked, the image has to stay downloadable from the new tab
  tab.location.replace(URL.createObjectURL(blob));
}

async function copyMiniContestLink(slug: string): Promise<void> {
  const { error } = await tryCatch(
    navigator.clipboard.writeText(getMiniContestUrl(slug)),
  );
  if (error !== null) {
    Notifications.add("Failed to copy link", -1);
    return;
  }
  Notifications.add("Link copied", 1);
}

export const page = new PageWithUrlParams({
  id: "dashboard",
  element: pageElement,
  path: "/dashboard",
  urlParamsSchema: DashboardUrlParamsSchema,
  afterHide: async (): Promise<void> => {
    analyticsRequestId += 1;
    stopAnalyticsPolling();
    DashboardAnalytics.destroyAnalyticsCharts();
    destroyDashboardUsersFilters();
    usersFiltersInitialized = false;
    Skeleton.remove("pageDashboard");
  },
  beforeShow: async (options): Promise<void> => {
    Skeleton.append("pageDashboard", "main");
    applyAnalyticsUrlParams(options.urlParams);
    state.section = resolveSection(options.urlParams?.tab);
    updateSectionAccess();
    updateSectionButtons();
    updateDashboardUrlParams();
    updateContent();

    const kind = getSectionKind(state.section);
    if (kind !== null) {
      await fetchContests(kind);
      return;
    }

    if (state.section === "analytics") {
      await fetchAnalytics();
      return;
    }

    if (state.section === "faq") {
      await DashboardFaq.load();
      return;
    }

    if (state.section === "announcements") {
      await DashboardAnnouncements.load();
      return;
    }

    if (state.section === "batch-notes") {
      await DashboardBatchNotes.load();
      return;
    }

    if (state.section === "badges") {
      await DashboardBadges.load();
      return;
    }

    if (state.section === "seo") {
      await DashboardSeo.load();
      return;
    }

    if (state.section === "anticheat") {
      await DashboardAnticheat.load();
      return;
    }

    if (!state.usersLoaded && !state.usersLoading) {
      await fetchUsers();
    }
  },
});

$(() => {
  Skeleton.save("pageDashboard");
});
