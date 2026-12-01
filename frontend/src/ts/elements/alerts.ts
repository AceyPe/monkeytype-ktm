import { escapeHTML } from "../utils/misc";
import AnimatedModal from "../utils/animated-modal";

type AlertPSA = { message: string; level: number };

let psas: AlertPSA[] = [];

function hide(): void {
  void modal.hide({
    afterAnimation: async () => {
      $("#alertsPopup .psas .list").empty();
    },
  });
}

async function show(): Promise<void> {
  void modal.show({
    beforeAnimation: async () => {
      fillPSAs();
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
