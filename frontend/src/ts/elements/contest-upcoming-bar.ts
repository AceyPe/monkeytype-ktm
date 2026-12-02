import type { Contest } from "@monkeytype/schemas/contests";
import { getUpcomingContest } from "../utils/contest-today";
import { formatContestStartCountdown } from "../utils/contest-marathon";
import * as ContestMoreInfoModal from "../modals/contest-more-info";
import { getContestDisplayName } from "./contest-marathon-header";
import * as Notifications from "./notifications";
import { refreshBannerLayout } from "./notifications";
import Ape from "../ape";
import { isAuthenticated } from "../firebase";
import * as AuthEvent from "../observables/auth-event";
import { navigate } from "../controllers/route-controller";

const COUNTDOWN_PARTS = ["days", "hours", "minutes", "seconds"] as const;

const barElement = document.getElementById("contestUpcomingBar");
const countdownElement = barElement?.querySelector(".contestUpcomingCountdown");
const registerElement = barElement?.querySelector<HTMLElement>(
  ".contestUpcomingRegister",
);

let activeContest: Contest | null = null;
let countdownIntervalId: number | undefined;
let showRequestId = 0;

type RegistrationState = "unknown" | "unregistered" | "registered";
let registration: RegistrationState = "unknown";
let registering = false;
let registrationRequestId = 0;

function clearCountdownInterval(): void {
  if (countdownIntervalId !== undefined) {
    window.clearInterval(countdownIntervalId);
    countdownIntervalId = undefined;
  }
}

function updateCountdownDisplay(): void {
  if (
    activeContest === null ||
    countdownElement === undefined ||
    countdownElement === null
  ) {
    return;
  }

  const remainingMs = Math.max(0, activeContest.date - Date.now());
  const parts = formatContestStartCountdown(remainingMs).split(":");
  for (const [index, part] of COUNTDOWN_PARTS.entries()) {
    const valueElement = countdownElement.querySelector(
      `[data-part="${part}"]`,
    );
    if (valueElement !== null) {
      valueElement.textContent = parts[index] ?? "";
    }
  }
  if (remainingMs <= 0) {
    hide();
  }
}

function bindDetailsLink(): void {
  barElement
    ?.querySelector(".contestUpcomingDetails")
    ?.addEventListener("click", (event) => {
      event.preventDefault();
      if (activeContest === null) return;
      void ContestMoreInfoModal.show(activeContest, getContestDisplayName());
    });
}

bindDetailsLink();

function renderRegisterButton(): void {
  if (registerElement === null || registerElement === undefined) return;
  // signed-out users see "Register" and are sent to sign in on click
  const visible =
    activeContest !== null &&
    (!isAuthenticated() || registration !== "unknown");
  registerElement.classList.toggle("hidden", !visible);

  const registered = registration === "registered";
  registerElement.classList.toggle("registered", registered);
  registerElement.classList.toggle("loading", registering);
  registerElement.setAttribute("aria-disabled", String(registered));
  registerElement.innerHTML = registered
    ? `<i class="fas fa-check"></i>You are already registered`
    : "Register";
}

async function loadRegistration(): Promise<void> {
  const requestId = ++registrationRequestId;
  registration = "unknown";
  renderRegisterButton();
  if (activeContest === null || !isAuthenticated()) return;

  const response = await Ape.contests.getRegistration({
    params: { contestId: activeContest._id },
  });
  if (requestId !== registrationRequestId) return;

  // on errors keep offering "Register", the click reports the problem
  registration =
    response.status === 200 && response.body.data.registered
      ? "registered"
      : "unregistered";
  renderRegisterButton();
}

async function register(): Promise<void> {
  if (activeContest === null || registering) return;
  if (registration === "registered") return;

  if (!isAuthenticated()) {
    await navigate("/login");
    return;
  }

  registering = true;
  renderRegisterButton();
  const response = await Ape.contests.register({
    params: { contestId: activeContest._id },
  });
  registering = false;

  if (response.status === 200) {
    registrationRequestId++;
    registration = "registered";
    renderRegisterButton();
    Notifications.add("You are registered for the contest", 1);
    return;
  }

  renderRegisterButton();
  // 403 is the server's IEEE membership check
  Notifications.add(
    response.body.message ?? "Failed to register for the contest",
    response.status === 403 ? 0 : -1,
    { important: response.status === 403 },
  );
}

registerElement?.addEventListener("click", (event) => {
  event.preventDefault();
  void register();
});

AuthEvent.subscribe((event) => {
  if (event.type === "authStateChanged") void loadRegistration();
});

export function hide(): void {
  showRequestId += 1;
  clearCountdownInterval();
  activeContest = null;
  registrationRequestId++;
  barElement?.classList.add("hidden");
  refreshBannerLayout();
}

export async function show(): Promise<void> {
  const requestId = ++showRequestId;
  const contest = await getUpcomingContest();
  if (requestId !== showRequestId) return;

  if (contest === null || barElement === null) {
    clearCountdownInterval();
    activeContest = null;
    barElement?.classList.add("hidden");
    refreshBannerLayout();
    return;
  }

  activeContest = contest;
  barElement.classList.remove("hidden");
  void loadRegistration();
  updateCountdownDisplay();
  if (activeContest === null) return;

  clearCountdownInterval();
  countdownIntervalId = window.setInterval(updateCountdownDisplay, 1000);
  refreshBannerLayout();
}
