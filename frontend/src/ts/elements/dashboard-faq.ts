import Ape from "../ape";
import * as Notifications from "./notifications";
import { FaqItemsSchema, type FaqItem } from "@monkeytype/schemas/faq";
import { escapeHtml } from "../utils/contest-marathon";

const panel = (): JQuery => $(".page.pageDashboard .faqPanel");

const state = {
  loading: false,
  saving: false,
  error: undefined as string | undefined,
  /** what is stored on the server */
  saved: [] as FaqItem[],
  /** what is being edited, only sent to the server on save */
  items: [] as FaqItem[],
};

let requestId = 0;

function isDirty(): boolean {
  return JSON.stringify(state.items) !== JSON.stringify(state.saved);
}

function updateToolbar(): void {
  const dirty = isDirty();
  const el = panel();
  el.find(".faqUnsaved").toggleClass("hidden", !dirty);
  el.find(".faqSaveButton").prop("disabled", !dirty || state.saving);
  el.find(".faqDiscardButton").prop("disabled", !dirty || state.saving);
  el.find(".faqAddButton").prop("disabled", state.loading || state.saving);
}

function renderItems(): void {
  const list = panel().find(".faqList");
  list.empty();

  if (state.items.length === 0) {
    list.append(`<div class="empty">No questions yet</div>`);
    return;
  }

  const last = state.items.length - 1;
  state.items.forEach((item, index) => {
    list.append(`
      <div class="faqCard" data-index="${index}">
        <div class="faqCardHeader">
          <div class="faqNumber">#${index + 1}</div>
          <div class="faqCardActions">
            <button type="button" class="textButton faqMoveUp" ${index === 0 ? "disabled" : ""} aria-label="move up">
              <i class="fas fa-arrow-up"></i>
            </button>
            <button type="button" class="textButton faqMoveDown" ${index === last ? "disabled" : ""} aria-label="move down">
              <i class="fas fa-arrow-down"></i>
            </button>
            <button type="button" class="textButton faqDelete">
              <i class="fas fa-trash-alt"></i>
              delete
            </button>
          </div>
        </div>
        <label>
          <span>question</span>
          <input type="text" class="faqQuestion" maxlength="300" value="${escapeHtml(item.question)}" />
        </label>
        <label>
          <span>answer</span>
          <textarea class="faqAnswer" maxlength="5000" rows="4">${escapeHtml(item.answer)}</textarea>
        </label>
      </div>
    `);
  });
}

function render(): void {
  const el = panel();
  el.find(".loading").toggleClass("hidden", !state.loading);
  el.find(".error").toggleClass("hidden", state.error === undefined);
  el.find(".error p").text(state.error ?? "");
  el.find(".faqBody").toggleClass(
    "hidden",
    state.loading || state.error !== undefined,
  );
  if (!state.loading && state.error === undefined) renderItems();
  updateToolbar();
}

export async function load(): Promise<void> {
  if (state.saving) return;
  const id = ++requestId;
  state.loading = true;
  state.error = undefined;
  render();

  const response = await Ape.faq.get();
  if (id !== requestId) return;

  state.loading = false;
  if (response.status === 200) {
    state.saved = response.body.data;
    state.items = structuredClone(response.body.data);
  } else {
    state.error = response.body.message ?? "Failed to load the FAQ";
    Notifications.add(state.error, -1);
  }
  render();
}

async function save(): Promise<void> {
  const items = state.items.map((item) => ({
    question: item.question.trim(),
    answer: item.answer.trim(),
  }));

  const emptyIndex = items.findIndex(
    (item) => item.question === "" || item.answer === "",
  );
  if (emptyIndex !== -1) {
    Notifications.add(
      `Question #${emptyIndex + 1} needs both a question and an answer`,
      0,
    );
    return;
  }
  const parsed = FaqItemsSchema.safeParse(items);
  if (!parsed.success) {
    Notifications.add("Some questions or answers are too long", 0);
    return;
  }

  state.saving = true;
  updateToolbar();
  const response = await Ape.faq.update({ body: { items: parsed.data } });
  state.saving = false;

  if (response.status !== 200) {
    Notifications.add(response.body.message ?? "Failed to save the FAQ", -1);
    updateToolbar();
    return;
  }

  state.saved = parsed.data;
  state.items = structuredClone(parsed.data);
  Notifications.add("FAQ saved", 1);
  render();
}

function getIndex(element: HTMLElement): number {
  return Number($(element).closest(".faqCard").attr("data-index"));
}

function move(index: number, offset: -1 | 1): void {
  const target = index + offset;
  const item = state.items[index];
  const other = state.items[target];
  if (item === undefined || other === undefined) return;
  state.items[index] = other;
  state.items[target] = item;
  renderItems();
  updateToolbar();
}

$(".page.pageDashboard")
  .on("input", ".faqPanel .faqQuestion, .faqPanel .faqAnswer", function () {
    const item = state.items[getIndex(this)];
    if (item === undefined) return;
    const value = String($(this).val() ?? "");
    if ($(this).hasClass("faqQuestion")) {
      item.question = value;
    } else {
      item.answer = value;
    }
    updateToolbar();
  })
  .on("click", ".faqPanel .faqMoveUp", function () {
    move(getIndex(this), -1);
  })
  .on("click", ".faqPanel .faqMoveDown", function () {
    move(getIndex(this), 1);
  })
  .on("click", ".faqPanel .faqDelete", function () {
    state.items.splice(getIndex(this), 1);
    renderItems();
    updateToolbar();
  })
  .on("click", ".faqPanel .faqAddButton", function () {
    state.items.push({ question: "", answer: "" });
    renderItems();
    updateToolbar();
    panel().find(".faqCard").last().find(".faqQuestion").trigger("focus");
  })
  .on("click", ".faqPanel .faqDiscardButton", function () {
    state.items = structuredClone(state.saved);
    render();
  })
  .on("click", ".faqPanel .faqSaveButton", function () {
    void save();
  });

window.addEventListener("beforeunload", (event) => {
  // only warn while the FAQ tab is open with unsaved edits
  const el = panel();
  if (el.length > 0 && !el.hasClass("hidden") && isDirty()) {
    event.preventDefault();
  }
});
