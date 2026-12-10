import { format } from "date-fns/format";
import type { ContestRegisteredUser } from "@monkeytype/schemas/contests";
import AnimatedModal from "../utils/animated-modal";
import Ape from "../ape";
import { escapeHTML } from "../utils/misc";
import { getSectionNameByGeocode } from "../constants/sections-by-geocode";

let requestId = 0;

const modal = new AnimatedModal({
  dialogId: "contestRegisteredUsersModal",
  setup: async (modalElement): Promise<void> => {
    modalElement
      .querySelector(".contestRegisteredUsersCloseButton")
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

function cell(value: string | null | undefined): string {
  return value !== undefined && value !== null && value.trim() !== ""
    ? escapeHTML(value)
    : `<span class="missing">-</span>`;
}

function renderUsers(users: ContestRegisteredUser[]): void {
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
      $(modalElement).find(".contestRegisteredUsersTitle").text(title);
      void load(contestId);
    },
  });
}

async function hide(): Promise<void> {
  requestId++;
  await modal.hide();
}
