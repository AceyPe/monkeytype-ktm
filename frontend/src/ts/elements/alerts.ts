import Ape from "../ape";
import { escapeHTML } from "../utils/misc";
import AnimatedModal from "../utils/animated-modal";
import { format } from "date-fns/format";
import type { BatchNote } from "@monkeytype/schemas/batch-notes";

type AlertPSA = { message: string; level: number };

let psas: AlertPSA[] = [];
let batchNotesRequestId = 0;

function hide(): void {
  void modal.hide({
    afterAnimation: async () => {
      $("#alertsPopup .psas .list").empty();
      $("#alertsPopup .batchNotes .list").empty();
    },
  });
}

async function show(): Promise<void> {
  void modal.show({
    beforeAnimation: async () => {
      fillPSAs();
      void fillBatchNotes();
    },
  });
}

/** Replaces the announcements shown in the alerts popup. */
export function setPSAs(list: AlertPSA[]): void {
  psas = list;
}

function fillPSAs(): void {
  if (psas.length === 0) {
    $("#alertsPopup .psas .list").html(
      `<div class="nothing">Nothing to show</div>`,
    );
  } else {
    $("#alertsPopup .psas .list").empty();

    for (const p of psas) {
      const { message, level } = p;
      let levelClass = "";
      if (level === -1) {
        levelClass = "error";
      } else if (level === 1) {
        levelClass = "main";
      } else if (level === 0) {
        levelClass = "sub";
      }
      $("#alertsPopup .psas .list").prepend(`
        <div class="item">
        <div class="indicator ${levelClass}"></div>
        <div class="body">
          ${escapeHTML(message)}
        </div>
      </div>
      `);
    }
  }
}

const batchNoteSections = [
  { key: "majorUpdates", label: "Major updates" },
  { key: "features", label: "New features" },
  { key: "fixes", label: "Bug fixes" },
] as const;

function renderBatchNote(note: BatchNote): string {
  const sections = batchNoteSections
    .map(({ key, label }) => {
      const entries = note[key];
      if (entries === undefined || entries.length === 0) return "";
      return `
        <div class="section">
          <div class="sectionTitle">${label}</div>
          <ul>${entries.map((e) => `<li>${escapeHTML(e)}</li>`).join("")}</ul>
        </div>
      `;
    })
    .join("");

  return `
    <div class="item">
      <div class="indicator main"></div>
      <div class="title">
        v${escapeHTML(note.version)} · ${format(new Date(note.date), "dd MMM yyyy")}
      </div>
      <div class="body">
        <div class="name">${escapeHTML(note.name)}</div>
        ${sections}
      </div>
    </div>
  `;
}

async function fillBatchNotes(): Promise<void> {
  const list = $("#alertsPopup .batchNotes .list");
  const id = ++batchNotesRequestId;
  list.html(
    `<div class="preloader"><i class="fas fa-fw fa-spin fa-circle-notch"></i></div>`,
  );

  const response = await Ape.batchNotes.get();
  if (id !== batchNotesRequestId) return;

  if (response.status !== 200) {
    list.html(`<div class="nothing">Could not load batch notes</div>`);
    return;
  }
  if (response.body.data.length === 0) {
    list.html(`<div class="nothing">Nothing to show</div>`);
    return;
  }
  // the server returns the newest batch first
  list.html(response.body.data.map(renderBatchNote).join(""));
}

$("header nav .showAlerts").on("click", () => {
  void show();
});

const modal = new AnimatedModal({
  dialogId: "alertsPopup",
  customAnimations: {
    show: {
      modal: {
        marginRight: ["-10rem", "0"],
      },
    },
    hide: {
      modal: {
        marginRight: ["0", "-10rem"],
      },
    },
  },
  customEscapeHandler: (): void => {
    hide();
  },
  customWrapperClickHandler: (): void => {
    hide();
  },
  setup: async (): Promise<void> => {
    $("#alertsPopup .mobileClose").on("click", () => {
      hide();
    });
  },
});
