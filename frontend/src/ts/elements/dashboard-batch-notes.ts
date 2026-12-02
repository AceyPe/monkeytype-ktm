import Ape from "../ape";
import * as Notifications from "./notifications";
import { SimpleModal } from "../utils/simple-modal";
import { escapeHTML } from "../utils/misc";
import { format } from "date-fns/format";
import {
  BatchNoteRequestSchema,
  type BatchNote,
} from "@monkeytype/schemas/batch-notes";

const panel = (): JQuery => $(".page.pageDashboard .batchNotesPanel");

const state = {
  loading: false,
  saving: false,
  error: undefined as string | undefined,
  items: [] as BatchNote[],
  /** id of the batch being edited, undefined while creating a new one */
  editingId: undefined as string | undefined,
};

let requestId = 0;

const sections = [
  {
    key: "majorUpdates",
    label: "major updates",
    input: ".batchNoteMajorUpdates",
  },
  { key: "features", label: "new features", input: ".batchNoteFeatures" },
  { key: "fixes", label: "bug fixes", input: ".batchNoteFixes" },
] as const;

function toLines(value: unknown): string[] {
  if (typeof value !== "string") return [];
  return value
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}

function renderList(title: string, entries: string[] | undefined): string {
  if (entries === undefined || entries.length === 0) return "";
  return `
    <div class="batchNoteSection">
      <div class="batchNoteSectionTitle">${title}</div>
      <ul>${entries.map((e) => `<li>${escapeHTML(e)}</li>`).join("")}</ul>
    </div>
  `;
}

function renderItems(): void {
  const list = panel().find(".batchNotesList");
  list.empty();

  if (state.items.length === 0) {
    list.append(`<div class="empty">No batch notes yet</div>`);
    return;
  }

  for (const item of state.items) {
    list.append(`
      <div class="batchNoteCard${
        item._id === state.editingId ? " editing" : ""
      }" data-id="${escapeHTML(item._id)}">
        <div class="batchNoteBody">
          <div class="batchNoteMeta">
            <span class="tag">v${escapeHTML(item.version)}</span>
            <span>${format(new Date(item.date), "dd MMM yyyy HH:mm")}</span>
          </div>
          <div class="batchNoteName">${escapeHTML(item.name)}</div>
          ${sections.map((s) => renderList(s.label, item[s.key])).join("")}
        </div>
        <div class="batchNoteActions">
          <button type="button" class="textButton batchNoteEdit">
            <i class="fas fa-pen"></i>
            edit
          </button>
          <button type="button" class="textButton batchNoteDelete">
            <i class="fas fa-trash-alt"></i>
            delete
          </button>
        </div>
      </div>
    `);
  }
}

function render(): void {
  const el = panel();
  el.find(".loading").toggleClass("hidden", !state.loading);
  el.find(".error").toggleClass("hidden", state.error === undefined);
  el.find(".error p").text(state.error ?? "");
  el.find(".batchNotesList").toggleClass(
    "hidden",
    state.loading || state.error !== undefined,
  );

  const editing = state.editingId !== undefined;
  el.find(".batchNoteFormTitle").text(editing ? "edit batch" : "new batch");
  el.find(".batchNoteSaveButton span").text(editing ? "save" : "publish");
  el.find(".batchNoteSaveButton").prop("disabled", state.saving);
  el.find(".batchNoteCancelButton").toggleClass("hidden", !editing);

  if (!state.loading && state.error === undefined) renderItems();
}

function fillForm(item: BatchNote | undefined): void {
  const el = panel();
  el.find(".batchNoteVersion").val(item?.version ?? "");
  el.find(".batchNoteName").val(item?.name ?? "");
  for (const s of sections) {
    el.find(s.input).val((item?.[s.key] ?? []).join("\n"));
  }
}

function stopEditing(): void {
  state.editingId = undefined;
  fillForm(undefined);
  render();
}

export async function load(): Promise<void> {
  const id = ++requestId;
  state.loading = true;
  state.error = undefined;
  render();

  const response = await Ape.batchNotes.get();
  if (id !== requestId) return;

  state.loading = false;
  if (response.status === 200) {
    state.items = response.body.data;
    if (!state.items.some((item) => item._id === state.editingId)) {
      state.editingId = undefined;
    }
  } else {
    state.error = response.body.message ?? "Failed to load batch notes";
    Notifications.add(state.error, -1);
  }
  render();
}

async function save(): Promise<void> {
  if (state.saving) return;
  const el = panel();
  const parsed = BatchNoteRequestSchema.safeParse({
    version: String(el.find(".batchNoteVersion").val() ?? ""),
    name: String(el.find(".batchNoteName").val() ?? ""),
    features: toLines(el.find(".batchNoteFeatures").val()),
    fixes: toLines(el.find(".batchNoteFixes").val()),
    majorUpdates: toLines(el.find(".batchNoteMajorUpdates").val()),
  });
  if (!parsed.success) {
    Notifications.add(
      "Fill in the batch version and name (lists: up to 50 lines of 500 characters)",
      0,
    );
    return;
  }

  const editingId = state.editingId;
  state.saving = true;
  render();
  const response =
    editingId === undefined
      ? await Ape.batchNotes.create({ body: parsed.data })
      : await Ape.batchNotes.update({
          params: { batchNoteId: editingId },
          body: parsed.data,
        });
  state.saving = false;

  if (response.status !== 200) {
    Notifications.add(
      response.body.message ?? "Failed to save the batch note",
      -1,
    );
    render();
    return;
  }

  Notifications.add(
    editingId === undefined ? "Batch note published" : "Batch note updated",
    1,
  );
  stopEditing();
  await load();
}

const deleteBatchNoteModal = new SimpleModal({
  id: "deleteBatchNote",
  title: "Delete batch note",
  buttonText: "delete",
  text: "Are you sure you want to delete this batch note? It will disappear for everyone.",
  execFn: async (popup) => {
    const batchNoteId = popup.parameters[0] as string;
    const response = await Ape.batchNotes.delete({ params: { batchNoteId } });

    if (response.status !== 200) {
      return {
        status: -1,
        message: response.body.message ?? "Failed to delete the batch note",
      };
    }

    if (state.editingId === batchNoteId) stopEditing();
    void load();
    return { status: 1, message: "Batch note deleted" };
  },
});

$(".page.pageDashboard")
  .on("submit", ".batchNotesPanel .batchNoteForm", (event) => {
    event.preventDefault();
    void save();
  })
  .on("click", ".batchNotesPanel .batchNoteCancelButton", () => {
    stopEditing();
  })
  .on("click", ".batchNotesPanel .batchNoteEdit", function () {
    const id = $(this).closest(".batchNoteCard").attr("data-id");
    const item = state.items.find((it) => it._id === id);
    if (item === undefined) return;
    state.editingId = item._id;
    fillForm(item);
    render();
    panel().find(".batchNoteForm")[0]?.scrollIntoView({ behavior: "smooth" });
  })
  .on("click", ".batchNotesPanel .batchNoteDelete", function () {
    const id = $(this).closest(".batchNoteCard").attr("data-id");
    if (id === undefined) return;
    deleteBatchNoteModal.show([id], {});
  });
