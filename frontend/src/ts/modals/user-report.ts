import Ape from "../ape";
import * as Loader from "../elements/loader";
import * as Notifications from "../elements/notifications";
import AnimatedModal from "../utils/animated-modal";
import { CharacterCounter } from "../elements/character-counter";

const MIN_LENGTH = 10;
const MAX_LENGTH = 2000;

type ShowOptions = {
  uid: string;
  name: string;
};

const state: { uid?: string; name?: string; submitting: boolean } = {
  uid: undefined,
  name: undefined,
  submitting: false,
};

export function show(options: ShowOptions): void {
  if (!options.uid || !options.name) {
    Notifications.add("Could not determine which user to report", -1);
    return;
  }

  void modal.show({
    mode: "dialog",
    focusFirstInput: true,
    beforeAnimation: async (modalEl) => {
      state.uid = options.uid;
      state.name = options.name;

      (modalEl.querySelector(".user") as HTMLElement).textContent =
        options.name;
      (modalEl.querySelector(".comment") as HTMLTextAreaElement).value = "";
    },
  });

  new CharacterCounter($("#userReportModal .comment"), MAX_LENGTH);
}

async function submitReport(modalEl: HTMLElement): Promise<void> {
  if (state.submitting) return;

  const message = (
    modalEl.querySelector(".comment") as HTMLTextAreaElement
  ).value.trim();

  if (message.length < MIN_LENGTH) {
    Notifications.add(
      `Please tell us why you are reporting this user (at least ${MIN_LENGTH} characters)`,
      0,
    );
    return;
  }

  if (message.length > MAX_LENGTH) {
    Notifications.add(
      `Your message is ${message.length - MAX_LENGTH} character(s) too long`,
      0,
    );
    return;
  }

  state.submitting = true;
  Loader.show();
  try {
    const response = await Ape.contact.reportUser({
      body: {
        uid: state.uid as string,
        name: state.name as string,
        message,
      },
    });

    if (response.status === 200 && response.body.data?.success) {
      Notifications.add("Report submitted. Thank you!", 1);
      void modal.hide();
    } else {
      Notifications.add(
        "Failed to submit report: " +
          ((response.body as { message?: string }).message ??
            `status ${response.status}`),
        -1,
      );
    }
  } catch (error) {
    Notifications.add(
      "Failed to submit report: " +
        (error instanceof Error ? error.message : String(error)),
      -1,
    );
  } finally {
    Loader.hide();
    state.submitting = false;
  }
}

const modal = new AnimatedModal({
  dialogId: "userReportModal",
  setup: async (modalEl): Promise<void> => {
    // the `.modal` root of this dialog is the <form> itself
    modalEl.addEventListener("submit", (e) => {
      e.preventDefault();
      void submitReport(modalEl);
    });
    modalEl.querySelector(".cancelBtn")?.addEventListener("click", () => {
      void modal.hide();
    });
  },
});
