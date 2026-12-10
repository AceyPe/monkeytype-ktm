import Ape from "../ape";
import * as Notifications from "./notifications";
import { SimpleModal } from "../utils/simple-modal";
import { escapeHtml } from "../utils/contest-marathon";
import { format } from "date-fns/format";
import {
  CreatePSARequestSchema,
  PSALevelSchema,
  type PSA,
  type PSALevel,
} from "@monkeytype/schemas/psas";

const panel = (): JQuery => $(".page.pageDashboard .announcementsPanel");

const state = {
  loading: false,
  publishing: false,
  error: undefined as string | undefined,
  items: [] as PSA[],
};

let requestId = 0;

const levelLabels: Record<PSALevel, string> = {
  [-1]: "important",
  0: "notice",
  1: "highlight",
};

function getLevelClass(level: number | undefined): string {
  if (level === -1) return "error";
  if (level === 1) return "main";
  return "sub";
}

function getLevelLabel(level: number | undefined): string {
  const parsed = PSALevelSchema.safeParse(level);
  return parsed.success ? levelLabels[parsed.data] : "important";
}

function renderItems(): void {
  const list = panel().find(".announcementsList");
  list.empty();

  if (state.items.length === 0) {
    list.append(`<div class="empty">No announcements yet</div>`);
    return;
  }

  // newest first
  const items = [...state.items].sort((a, b) => (b.date ?? 0) - (a.date ?? 0));
  for (const item of items) {
    const posted =
      item.date !== undefined
        ? `<span>${format(new Date(item.date), "dd MMM yyyy HH:mm")}</span>`
        : "";
    list.append(`
      <div class="announcementCard" data-id="${escapeHtml(item._id)}">
        <div class="indicator ${getLevelClass(item.level)}"></div>
        <div class="announcementBody">
          <div class="announcementMeta">
            <span class="tag">${getLevelLabel(item.level)}</span>
            ${item.sticky === true ? `<span class="tag">sticky</span>` : ""}
            ${posted}
          </div>
          <div class="announcementText">${escapeHtml(item.message)}</div>
        </div>
        <button type="button" class="textButton announcementDelete">
          <i class="fas fa-trash-alt"></i>
          delete
        </button>
      </div>
    `);
  }
}

function render(): void {
  const el = panel();
  el.find(".loading").toggleClass("hidden", !state.loading);
  el.find(".error").toggleClass("hidden", state.error === undefined);
  el.find(".error p").text(state.error ?? "");
  el.find(".announcementsList").toggleClass(
    "hidden",
    state.loading || state.error !== undefined,
  );
  el.find(".announcementPublishButton").prop("disabled", state.publishing);
  if (!state.loading && state.error === undefined) renderItems();
}

export async function load(): Promise<void> {
  const id = ++requestId;
  state.loading = true;
  state.error = undefined;
  render();

  const response = await Ape.psas.get();
  if (id !== requestId) return;

  state.loading = false;
  if (response.status === 200) {
    state.items = response.body.data;
  } else {
    state.error = response.body.message ?? "Failed to load announcements";
    Notifications.add(state.error, -1);
  }
  render();
}

async function publish(): Promise<void> {
  if (state.publishing) return;
  const el = panel();
  const parsed = CreatePSARequestSchema.safeParse({
    message: String(el.find(".announcementMessage").val() ?? ""),
    level: Number(el.find(".announcementLevel").val()),
    sticky: el.find(".announcementSticky").is(":checked"),
  });
  if (!parsed.success) {
    Notifications.add("Write a message first (up to 1000 characters)", 0);
    return;
  }

  state.publishing = true;
  render();
  const response = await Ape.psas.create({ body: parsed.data });
  state.publishing = false;

  if (response.status !== 200) {
    Notifications.add(
      response.body.message ?? "Failed to publish the announcement",
      -1,
    );
    render();
    return;
  }

  el.find(".announcementMessage").val("");
  el.find(".announcementSticky").prop("checked", false);
  Notifications.add("Announcement published", 1);
  await load();
}

const deleteAnnouncementModal = new SimpleModal({
  id: "deleteAnnouncement",
  title: "Delete announcement",
  buttonText: "delete",
  text: "Are you sure you want to delete this announcement? It will disappear for everyone.",
  execFn: async (popup) => {
    const psaId = popup.parameters[0] as string;
    const response = await Ape.psas.delete({ params: { psaId } });

    if (response.status !== 200) {
      return {
        status: -1,
        message: response.body.message ?? "Failed to delete the announcement",
      };
    }

    void load();
    return { status: 1, message: "Announcement deleted" };
  },
});

$(".page.pageDashboard")
  .on("submit", ".announcementsPanel .announcementForm", (event) => {
    event.preventDefault();
    void publish();
  })
  .on("click", ".announcementsPanel .announcementDelete", function () {
    const id = $(this).closest(".announcementCard").attr("data-id");
    if (id === undefined) return;
    deleteAnnouncementModal.show([id], {});
  });
