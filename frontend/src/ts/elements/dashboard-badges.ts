import Ape from "../ape";
import * as Notifications from "./notifications";
import * as BadgeController from "../controllers/badge-controller";
import { SimpleModal } from "../utils/simple-modal";
import { escapeHtml } from "../utils/contest-marathon";
import {
  BadgeInputSchema,
  type BadgeDefinition,
  type BadgeInput,
} from "@monkeytype/schemas/badges";
import { type BadgeHolder } from "@monkeytype/contracts/badges";
import { type AdminUserListItem } from "@monkeytype/schemas/users";

const SEARCH_RESULT_LIMIT = 10;

const panel = (): JQuery => $(".page.pageDashboard .badgesPanel");

const state = {
  loading: false,
  error: undefined as string | undefined,
  saving: false,
  badges: [] as BadgeDefinition[],
  /** the badge being edited, "new" while creating one */
  selected: null as number | "new" | null,
  holders: null as BadgeHolder[] | null,
  /** every user, loaded once for the search */
  users: null as AdminUserListItem[] | null,
  /** uids with a grant or remove request in flight */
  pending: new Set<string>(),
};

let requestId = 0;
let holdersRequestId = 0;

function getSelectedBadge(): BadgeDefinition | undefined {
  if (state.selected === null || state.selected === "new") return undefined;
  const id = state.selected;
  return state.badges.find((it) => it.id === id);
}

function getUserLabel(user: { uid: string; displayName: string }): string {
  return user.displayName !== "" ? user.displayName : user.uid;
}

function getUserSubLabel(user: {
  uid: string;
  displayName: string;
  email?: string;
}): string {
  const parts = [user.email, user.displayName !== "" ? user.uid : undefined];
  return parts.filter((it) => it !== undefined && it !== "").join(" · ");
}

function renderList(): void {
  const list = panel().find(".badgesList");
  list.empty();

  if (state.badges.length === 0) {
    list.append(`<div class="empty">No badges yet</div>`);
    return;
  }

  for (const badge of state.badges) {
    const active = state.selected === badge.id ? "active" : "";
    list.append(`
      <button type="button" class="badgeRow ${active}" data-id="${badge.id}">
        ${BadgeController.getHTML(badge, false, true)}
        <span class="badgeRowDescription">${escapeHtml(badge.description)}</span>
      </button>
    `);
  }
}

function render(): void {
  const el = panel();
  el.find(".loading").toggleClass("hidden", !state.loading);
  el.find(".error").toggleClass("hidden", state.error === undefined);
  el.find(".error p").text(state.error ?? "");
  el.find(".badgesBody").toggleClass(
    "hidden",
    state.loading || state.error !== undefined,
  );
  el.find(".badgeCreateButton").prop("disabled", state.loading);
  if (!state.loading && state.error === undefined) renderList();
}

export async function load(): Promise<void> {
  const id = ++requestId;
  state.loading = true;
  state.error = undefined;
  render();

  const response = await Ape.badges.get();
  if (id !== requestId) return;

  state.loading = false;
  if (response.status === 200) {
    state.badges = response.body.data;
    BadgeController.setBadges(state.badges);
    // the badge being edited may have been deleted meanwhile
    if (state.selected !== "new" && getSelectedBadge() === undefined) {
      closeDetail();
    }
  } else {
    state.error = response.body.message ?? "Failed to load badges";
    Notifications.add(state.error, -1);
  }
  render();
}

function readForm(): Partial<Record<keyof BadgeInput, string>> {
  const el = panel();
  const value = (selector: string): string | undefined => {
    const text = String(el.find(selector).val() ?? "").trim();
    return text === "" ? undefined : text;
  };
  return {
    name: value(".badgeName"),
    description: value(".badgeDescription"),
    icon: value(".badgeIcon"),
    color: value(".badgeColor"),
    background: value(".badgeBackground"),
  };
}

function updatePreview(): void {
  const el = panel();
  const form = readForm();
  const existing = getSelectedBadge();
  const keepStyle = el.find(".badgeKeepStyle").is(":checked");

  // only show colours the server would accept, the rest falls back to default
  const preview = BadgeInputSchema.partial().safeParse(form);
  const values = preview.success ? preview.data : {};

  el.find(".badgePreview").html(
    BadgeController.getHTML(
      {
        name: values.name ?? "Badge name",
        description: values.description ?? "",
        icon: values.icon,
        color: values.color,
        background: values.background,
        customStyle: keepStyle ? existing?.customStyle : undefined,
      },
      false,
      true,
    ),
  );
}

function setFormValues(badge: BadgeDefinition | undefined): void {
  const el = panel();
  el.find(".badgeName").val(badge?.name ?? "");
  el.find(".badgeDescription").val(badge?.description ?? "");
  el.find(".badgeIcon").val(badge?.icon ?? "");
  el.find(".badgeColor").val(badge?.color ?? "");
  el.find(".badgeBackground").val(badge?.background ?? "");
  el.find(".badgeKeepStyle").prop("checked", true);
  el.find(".badgeKeepStyleRow").toggleClass(
    "hidden",
    badge?.customStyle === undefined,
  );
}

function openDetail(selected: number | "new"): void {
  state.selected = selected;
  state.holders = null;
  holdersRequestId++;

  const el = panel();
  const badge = getSelectedBadge();
  const isNew = selected === "new";

  el.find(".badgeDetail").removeClass("hidden");
  el.find(".badgeDetailTitle").text(isNew ? "New badge" : `Badge #${selected}`);
  el.find(".badgeDeleteButton").toggleClass("hidden", isNew);
  el.find(".badgeHolders").toggleClass("hidden", isNew);
  el.find(".badgeUserSearch").val("");
  el.find(".badgeSearchResults").empty();
  setFormValues(badge);
  updatePreview();
  renderList();

  if (!isNew) {
    renderHolders();
    void loadHolders();
    void loadUsers();
  }
  el.find(".badgeName").trigger("focus");
}

function closeDetail(): void {
  state.selected = null;
  state.holders = null;
  holdersRequestId++;
  panel().find(".badgeDetail").addClass("hidden");
  renderList();
}

async function save(): Promise<void> {
  if (state.saving || state.selected === null) return;
  const parsed = BadgeInputSchema.safeParse(readForm());
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const field = issue?.path[0];
    Notifications.add(
      field !== undefined
        ? `${String(field)}: ${issue?.message}`
        : "Check the badge fields",
      0,
    );
    return;
  }

  const el = panel();
  state.saving = true;
  el.find(".badgeSaveButton").prop("disabled", true);

  const selected = state.selected;
  const response =
    selected === "new"
      ? await Ape.badges.create({ body: parsed.data })
      : await Ape.badges.update({
          params: { badgeId: String(selected) },
          body: {
            ...parsed.data,
            removeCustomStyle: !el.find(".badgeKeepStyle").is(":checked"),
          },
        });

  state.saving = false;
  el.find(".badgeSaveButton").prop("disabled", false);

  if (response.status !== 200) {
    Notifications.add(response.body.message ?? "Failed to save the badge", -1);
    return;
  }

  Notifications.add(selected === "new" ? "Badge created" : "Badge saved", 1);
  await load();

  if (selected === "new" && "data" in response.body) {
    const created = response.body.data as BadgeDefinition;
    openDetail(created.id);
  } else if (selected !== "new") {
    // refresh the form, e.g. when the animated style was removed
    openDetail(selected);
  }
}

const deleteBadgeModal = new SimpleModal({
  id: "deleteBadge",
  title: "Delete badge",
  buttonText: "delete",
  text: "Are you sure you want to delete this badge?",
  beforeInitFn: (popup) => {
    const badge = state.badges.find(
      (it) => String(it.id) === popup.parameters[0],
    );
    const holders = state.holders?.length;
    popup.text = `Are you sure you want to delete "${badge?.name ?? "this badge"}"? It will be taken away from ${
      holders === undefined
        ? "everyone who has it"
        : `${holders} user${holders === 1 ? "" : "s"}`
    }. This cannot be undone.`;
  },
  execFn: async (popup) => {
    const badgeId = popup.parameters[0] as string;
    const response = await Ape.badges.delete({ params: { badgeId } });

    if (response.status !== 200) {
      return {
        status: -1,
        message: response.body.message ?? "Failed to delete the badge",
      };
    }

    closeDetail();
    void load();
    return { status: 1, message: "Badge deleted" };
  },
});

async function loadHolders(): Promise<void> {
  const badgeId = state.selected;
  if (badgeId === null || badgeId === "new") return;
  const id = ++holdersRequestId;

  const response = await Ape.badges.getHolders({
    params: { badgeId: String(badgeId) },
  });
  if (id !== holdersRequestId) return;

  if (response.status !== 200) {
    Notifications.add(
      response.body.message ?? "Failed to load the badge holders",
      -1,
    );
    return;
  }
  state.holders = response.body.data;
  renderHolders();
  renderSearch();
}

async function loadUsers(): Promise<void> {
  if (state.users !== null) return;
  const response = await Ape.users.listUsers();
  if (response.status !== 200) {
    Notifications.add(response.body.message ?? "Failed to load users", -1);
    return;
  }
  state.users = response.body.data;
  renderSearch();
}

function renderHolders(): void {
  const el = panel();
  const holders = state.holders;
  el.find(".badgeHoldersTitle").text(
    holders === null ? "Holders" : `Holders (${holders.length})`,
  );

  const list = el.find(".badgeHoldersList");
  list.empty();
  if (holders === null) {
    list.append(
      `<div class="empty"><i class="fas fa-circle-notch fa-spin"></i></div>`,
    );
    return;
  }
  if (holders.length === 0) {
    list.append(`<div class="empty">Nobody has this badge yet</div>`);
    return;
  }

  for (const holder of holders) {
    const busy = state.pending.has(holder.uid) ? "disabled" : "";
    list.append(`
      <div class="badgeUser">
        <div class="badgeUserName">
          <div>${escapeHtml(getUserLabel(holder))}</div>
          <div class="sub">${escapeHtml(getUserSubLabel(holder))}</div>
        </div>
        <button type="button" class="textButton badgeRevokeButton" data-uid="${escapeHtml(holder.uid)}" ${busy}>
          <i class="fas fa-user-minus"></i>
          remove
        </button>
      </div>
    `);
  }
}

function renderSearch(): void {
  const el = panel();
  const results = el.find(".badgeSearchResults");
  results.empty();

  const query = String(el.find(".badgeUserSearch").val() ?? "")
    .trim()
    .toLowerCase();
  if (query === "") return;

  if (state.users === null) {
    results.append(
      `<div class="empty"><i class="fas fa-circle-notch fa-spin"></i></div>`,
    );
    return;
  }

  const holderUids = new Set(state.holders?.map((it) => it.uid) ?? []);
  const matches = state.users.filter(
    (user) =>
      !holderUids.has(user.uid) &&
      [user.displayName, user.email ?? "", user.uid].some((it) =>
        it.toLowerCase().includes(query),
      ),
  );

  if (matches.length === 0) {
    results.append(`<div class="empty">No matching users</div>`);
    return;
  }

  for (const user of matches.slice(0, SEARCH_RESULT_LIMIT)) {
    const busy = state.pending.has(user.uid) ? "disabled" : "";
    results.append(`
      <div class="badgeUser">
        <div class="badgeUserName">
          <div>${escapeHtml(getUserLabel(user))}</div>
          <div class="sub">${escapeHtml(getUserSubLabel(user))}</div>
        </div>
        <button type="button" class="badgeGrantButton" data-uid="${escapeHtml(user.uid)}" ${busy}>
          <i class="fas fa-user-plus"></i>
          grant
        </button>
      </div>
    `);
  }
  if (matches.length > SEARCH_RESULT_LIMIT) {
    results.append(
      `<div class="more">${matches.length - SEARCH_RESULT_LIMIT} more, type more of the name to narrow it down</div>`,
    );
  }
}

async function changeHolder(uid: string, grant: boolean): Promise<void> {
  const badgeId = state.selected;
  if (badgeId === null || badgeId === "new" || state.pending.has(uid)) return;

  state.pending.add(uid);
  renderHolders();
  renderSearch();

  const params = { badgeId: String(badgeId) };
  const response = grant
    ? await Ape.badges.grant({ params, body: { uid } })
    : await Ape.badges.revoke({ params: { ...params, uid } });

  state.pending.delete(uid);
  if (response.status !== 200) {
    Notifications.add(
      response.body.message ??
        (grant ? "Failed to grant the badge" : "Failed to remove the badge"),
      -1,
    );
  } else {
    Notifications.add(response.body.message, 1);
  }
  // still on the same badge?
  if (state.selected === badgeId) {
    await loadHolders();
  }
}

$(".page.pageDashboard")
  .on("click", ".badgesPanel .badgeCreateButton", () => {
    openDetail("new");
  })
  .on("click", ".badgesPanel .badgeRow", function () {
    const id = Number($(this).attr("data-id"));
    if (Number.isNaN(id) || state.selected === id) return;
    openDetail(id);
  })
  .on(
    "input change",
    ".badgesPanel .badgeForm input:not(.badgeUserSearch)",
    () => {
      updatePreview();
    },
  )
  .on("submit", ".badgesPanel .badgeForm", (event) => {
    event.preventDefault();
    void save();
  })
  .on("click", ".badgesPanel .badgeCancelButton", () => {
    closeDetail();
  })
  .on("click", ".badgesPanel .badgeDeleteButton", () => {
    if (typeof state.selected !== "number") return;
    deleteBadgeModal.show([String(state.selected)], {});
  })
  .on("input", ".badgesPanel .badgeUserSearch", () => {
    renderSearch();
  })
  .on("click", ".badgesPanel .badgeGrantButton", function () {
    const uid = $(this).attr("data-uid");
    if (uid !== undefined) void changeHolder(uid, true);
  })
  .on("click", ".badgesPanel .badgeRevokeButton", function () {
    const uid = $(this).attr("data-uid");
    if (uid !== undefined) void changeHolder(uid, false);
  });
