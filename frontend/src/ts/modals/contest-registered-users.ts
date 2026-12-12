import { format } from "date-fns/format";
import type { ContestRegisteredUser } from "@monkeytype/schemas/contests";
import AnimatedModal from "../utils/animated-modal";
import Ape from "../ape";
import { escapeHTML } from "../utils/misc";
import { getSectionNameByGeocode } from "../constants/sections-by-geocode";
import { csvFileName, downloadCsv } from "../utils/csv";
import * as Notifications from "../elements/notifications";

let requestId = 0;
/** the registrants shown right now, null while loading or after an error */
let currentUsers: ContestRegisteredUser[] | null = null;
let currentTitle = "";

const modal = new AnimatedModal({
  dialogId: "contestRegisteredUsersModal",
  setup: async (modalElement): Promise<void> => {
    modalElement
      .querySelector(".contestRegisteredUsersCloseButton")
      ?.addEventListener("click", () => {
        void hide();
      });
    modalElement
      .querySelector(".contestRegisteredUsersExportButton")
      ?.addEventListener("click", () => {
        exportUsers();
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

function cell(value: string | null | undefined): string {
  return value !== undefined && value !== null && value.trim() !== ""
    ? escapeHTML(value)
    : `<span class="missing">-</span>`;
}

function setExportEnabled(enabled: boolean): void {
  $(modal.getModal())
    .find(".contestRegisteredUsersExportButton")
    .prop("disabled", !enabled);
}

function exportUsers(): void {
  const users = currentUsers;
  if (users === null || users.length === 0) return;
  downloadCsv(
    csvFileName(
      currentTitle.replace(/^Registered users:\s*/i, "") + " registered users",
    ),
    [
      "#",
      "name",
      "email",
      "IEEE id",
      "section",
      "geocode",
      "grade",
      "status",
      "registered at",
      "account removed",
    ],
    users.map((user, index) => [
      index + 1,
      user.displayName,
      user.email,
      user.uid,
      user.geocode !== undefined
        ? (getSectionNameByGeocode(user.geocode) ?? "")
        : "",
      user.geocode,
      user.grade,
      user.status,
      format(new Date(user.registeredAt), "yyyy-MM-dd HH:mm"),
      user.userFound ? "no" : "yes",
    ]),
  );
  Notifications.add(
    `Exported ${users.length} registered user${users.length === 1 ? "" : "s"}`,
    1,
  );
}

function renderUsers(users: ContestRegisteredUser[]): void {
  currentUsers = users;
  setExportEnabled(users.length > 0);
  const el = $(modal.getModal());
  el.find(".contestRegisteredUsersCount").text(
    `${users.length} registered user${users.length === 1 ? "" : "s"}`,
  );

  const body = el.find(".contestRegisteredUsersTable tbody");
  body.empty();
  if (users.length === 0) {
    body.append(
      `<tr><td colspan="8" class="empty">No one registered yet</td></tr>`,
    );
    return;
  }

  body.append(
    users
      .map((user, index) => {
        const name = user.userFound
          ? cell(user.displayName)
          : `<span class="missing">account removed</span>`;
        return `
          <tr>
            <td>${index + 1}</td>
            <td>${name}</td>
            <td>${cell(user.email)}</td>
            <td>${cell(user.uid)}</td>
            <td>${cell(getSectionNameByGeocode(user.geocode) ?? user.geocode)}</td>
            <td>${cell(user.grade)}</td>
            <td>${cell(user.status)}</td>
            <td>${format(new Date(user.registeredAt), "dd MMM yyyy HH:mm")}</td>
          </tr>
        `;
      })
      .join(""),
  );
}

async function load(contestId: string): Promise<void> {
  const id = ++requestId;
  currentUsers = null;
  setExportEnabled(false);
  const el = $(modal.getModal());
  el.find(".loading").removeClass("hidden");
  el.find(".error").addClass("hidden");
  el.find(".contestRegisteredUsersTableWrapper").addClass("hidden");
  el.find(".contestRegisteredUsersCount").text("-");

  const response = await Ape.contests.getRegisteredUsers({
    params: { contestId },
  });
  if (id !== requestId) return;

  el.find(".loading").addClass("hidden");
  if (response.status !== 200) {
    el.find(".error")
      .removeClass("hidden")
      .find("p")
      .text(response.body.message ?? "Failed to load the registered users");
    return;
  }

  el.find(".contestRegisteredUsersTableWrapper").removeClass("hidden");
  renderUsers(response.body.data);
}

export async function show(contestId: string, title: string): Promise<void> {
  await modal.show({
    beforeAnimation: async (modalElement) => {
      currentTitle = title;
      $(modalElement).find(".contestRegisteredUsersTitle").text(title);
      void load(contestId);
    },
  });
}

async function hide(): Promise<void> {
  requestId++;
  currentUsers = null;
  await modal.hide();
}
