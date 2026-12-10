import Ape from "../ape";
import * as Notifications from "./notifications";
import {
  DEFAULT_SEO,
  SEO_PAGES,
  SeoPageIdSchema,
  SeoSettingsSchema,
  type SeoPageId,
  type SeoSettings,
} from "@monkeytype/schemas/seo";
import { escapeHtml } from "../utils/contest-marathon";
import * as SeoController from "../controllers/seo-controller";

const panel = (): JQuery => $(".page.pageDashboard .seoPanel");

// past these, search results cut the text off
const TITLE_LIMIT = 60;
const DESCRIPTION_LIMIT = 160;

const state = {
  loading: false,
  saving: false,
  error: undefined as string | undefined,
  /** what is stored on the server */
  saved: DEFAULT_SEO,
  /** what is being edited, only sent to the server on save */
  settings: structuredClone(DEFAULT_SEO),
};

let requestId = 0;

function isDirty(): boolean {
  return JSON.stringify(state.settings) !== JSON.stringify(state.saved);
}

function updateToolbar(): void {
  const dirty = isDirty();
  const el = panel();
  el.find(".seoUnsaved").toggleClass("hidden", !dirty);
  el.find(".seoSaveButton").prop("disabled", !dirty || state.saving);
  el.find(".seoDiscardButton").prop("disabled", !dirty || state.saving);
}

function getCountText(length: number, limit: number): string {
  return `${length} / ${limit}`;
}

/** Counters, the preview and the reset button of one page card. */
function updateCard(pageId: SeoPageId): void {
  const card = panel().find(`.seoCard[data-page='${pageId}']`);
  const meta = state.settings.pages[pageId];
  const title = meta.title.trim();
  const description = meta.description.trim();

  card
    .find(".seoTitleCount")
    .text(getCountText(title.length, TITLE_LIMIT))
    .toggleClass("over", title.length > TITLE_LIMIT);
  card
    .find(".seoDescriptionCount")
    .text(getCountText(description.length, DESCRIPTION_LIMIT))
    .toggleClass("over", description.length > DESCRIPTION_LIMIT);
  card.find(".seoPreviewTitle").text(title === "" ? "(no title)" : title);
  card
    .find(".seoPreviewDescription")
    .text(description === "" ? "(no description)" : description);

  const isDefault =
    JSON.stringify(meta) === JSON.stringify(DEFAULT_SEO.pages[pageId]);
  card.find(".seoResetPage").prop("disabled", isDefault);
}

function renderPages(): void {
  const list = panel().find(".seoList");
  list.empty();

  for (const pageId of SeoPageIdSchema.options) {
    const page = SEO_PAGES[pageId];
    const meta = state.settings.pages[pageId];
    list.append(`
      <div class="seoCard" data-page="${pageId}">
        <div class="seoCardHeader">
          <div>
            <div class="seoPageName">${escapeHtml(page.label)}</div>
            <div class="seoPagePath">${escapeHtml(page.path)}</div>
          </div>
          <button type="button" class="textButton seoResetPage">
            <i class="fas fa-undo"></i>
            reset to default
          </button>
        </div>
        <label>
          <span class="seoFieldLabel">
            title
            <span class="seoTitleCount seoCount"></span>
          </span>
          <input type="text" class="seoTitle" maxlength="200" value="${escapeHtml(meta.title)}" />
        </label>
        <label>
          <span class="seoFieldLabel">
            description
            <span class="seoDescriptionCount seoCount"></span>
          </span>
          <textarea class="seoDescription" maxlength="500" rows="3">${escapeHtml(meta.description)}</textarea>
        </label>
        <div class="seoPreview" aria-label="Search result preview">
          <div class="seoPreviewUrl">${escapeHtml(location.host + page.path)}</div>
          <div class="seoPreviewTitle"></div>
          <div class="seoPreviewDescription"></div>
        </div>
      </div>
    `);
    updateCard(pageId);
  }
}

function render(): void {
  const el = panel();
  el.find(".loading").toggleClass("hidden", !state.loading);
  el.find(".error").toggleClass("hidden", state.error === undefined);
  el.find(".error p").text(state.error ?? "");
  el.find(".seoBody").toggleClass(
    "hidden",
    state.loading || state.error !== undefined,
  );
  if (!state.loading && state.error === undefined) {
    el.find(".seoKeywords").val(state.settings.keywords);
    renderPages();
  }
  updateToolbar();
}

export async function load(): Promise<void> {
  if (state.saving) return;
  // keep unsaved edits when coming back to the tab
  if (isDirty()) {
    render();
    return;
  }
  const id = ++requestId;
  state.loading = true;
  state.error = undefined;
  render();

  const response = await Ape.seo.get();
  if (id !== requestId) return;

  state.loading = false;
  if (response.status === 200) {
    state.saved = response.body.data;
    state.settings = structuredClone(response.body.data);
  } else {
    state.error = response.body.message ?? "Failed to load the SEO settings";
    Notifications.add(state.error, -1);
  }
  render();
}

async function save(): Promise<void> {
  const settings: SeoSettings = {
    keywords: state.settings.keywords.trim(),
    pages: Object.fromEntries(
      SeoPageIdSchema.options.map((pageId) => {
        const meta = state.settings.pages[pageId];
        return [
          pageId,
          { title: meta.title.trim(), description: meta.description.trim() },
        ];
      }),
    ) as SeoSettings["pages"],
  };

  const emptyPage = SeoPageIdSchema.options.find((pageId) => {
    const meta = settings.pages[pageId];
    return meta.title === "" || meta.description === "";
  });
  if (emptyPage !== undefined) {
    Notifications.add(
      `${SEO_PAGES[emptyPage].label} needs both a title and a description`,
      0,
    );
    return;
  }
  const parsed = SeoSettingsSchema.safeParse(settings);
  if (!parsed.success) {
    Notifications.add("Some titles, descriptions or keywords are too long", 0);
    return;
  }

  state.saving = true;
  updateToolbar();
  const response = await Ape.seo.update({ body: parsed.data });
  state.saving = false;

  if (response.status !== 200) {
    Notifications.add(
      response.body.message ?? "Failed to save the SEO settings",
      -1,
    );
    updateToolbar();
    return;
  }

  state.saved = parsed.data;
  state.settings = structuredClone(parsed.data);
  SeoController.setSettings(parsed.data);
  Notifications.add("SEO saved", 1);
  render();
}

function getPageId(element: HTMLElement): SeoPageId | undefined {
  const parsed = SeoPageIdSchema.safeParse(
    $(element).closest(".seoCard").attr("data-page"),
  );
  return parsed.success ? parsed.data : undefined;
}

$(".page.pageDashboard")
  .on("input", ".seoPanel .seoTitle, .seoPanel .seoDescription", function () {
    const pageId = getPageId(this);
    if (pageId === undefined) return;
    const value = String($(this).val() ?? "");
    const meta = state.settings.pages[pageId];
    if ($(this).hasClass("seoTitle")) {
      meta.title = value;
    } else {
      meta.description = value;
    }
    updateCard(pageId);
    updateToolbar();
  })
  .on("input", ".seoPanel .seoKeywords", function () {
    state.settings.keywords = String($(this).val() ?? "");
    updateToolbar();
  })
  .on("click", ".seoPanel .seoResetPage", function () {
    const pageId = getPageId(this);
    if (pageId === undefined) return;
    state.settings.pages[pageId] = { ...DEFAULT_SEO.pages[pageId] };
    const card = $(this).closest(".seoCard");
    card.find(".seoTitle").val(DEFAULT_SEO.pages[pageId].title);
    card.find(".seoDescription").val(DEFAULT_SEO.pages[pageId].description);
    updateCard(pageId);
    updateToolbar();
  })
  .on("click", ".seoPanel .seoResetKeywords", function () {
    state.settings.keywords = DEFAULT_SEO.keywords;
    panel().find(".seoKeywords").val(DEFAULT_SEO.keywords);
    updateToolbar();
  })
  .on("click", ".seoPanel .seoDiscardButton", function () {
    state.settings = structuredClone(state.saved);
    render();
  })
  .on("click", ".seoPanel .seoSaveButton", function () {
    void save();
  });

window.addEventListener("beforeunload", (event) => {
  // only warn while the SEO tab is open with unsaved edits
  const el = panel();
  if (el.length > 0 && !el.hasClass("hidden") && isDirty()) {
    event.preventDefault();
  }
});
