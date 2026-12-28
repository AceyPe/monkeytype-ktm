import { format } from "date-fns/format";
import Ape from "../ape";
import * as AccountView from "../states/account-view";
import * as Notifications from "./notifications";
import { escapeHTML } from "../utils/misc";
import { AdminNote } from "@monkeytype/contracts/users";

/**
 * Admin-only panel on the admin view of a user's account stats: notes admins
 * leave on the user (so whoever opens their stats next knows their history),
 * and how many of the user's tests are hidden from them. Never shown to the
 * user.
 */

const panelSelector = ".pageAccount .adminNotes";

let shownUid: string | undefined = undefined;

function panel(): JQuery {
  return $(panelSelector);
}

export function clear(): void {
  shownUid = undefined;
  panel().addClass("hidden").empty();
}

function renderNote(note: AdminNote): string {
  const date = format(new Date(note.createdAt), "dd MMM yyyy HH:mm");
  return `
    <div class="note" data-id="${escapeHTML(note._id)}">
      <div class="text">${escapeHTML(note.text)}</div>
      <div class="meta">
        <span>${escapeHTML(note.authorName)} · ${date}</span>
        <button type="button" class="textButton deleteNote" aria-label="Delete note" data-balloon-pos="left">
          <i class="fas fa-fw fa-trash"></i>
        </button>
      </div>
    </div>`;
}

function hiddenSummary(hidden: { admin: number; anticheat: number }): string {
  const total = hidden.admin + hidden.anticheat;
  if (total === 0) return "No hidden tests.";
  const parts: string[] = [];
  if (hidden.anticheat > 0) {
    parts.push(`${hidden.anticheat} rejected by the anti-cheat review`);
  }
  if (hidden.admin > 0) parts.push(`${hidden.admin} hidden by an admin`);
  return `${total} hidden ${total === 1 ? "test" : "tests"}: ${parts.join(", ")}.`;
}

/** Shows the panel for the user an admin is viewing; clears it otherwise. */
export async function show(): Promise<void> {
  const uid = AccountView.getViewedUid();
  if (uid === undefined || uid === "") {
    clear();
    return;
  }
  if (uid === shownUid) return;
  clear();
  shownUid = uid;
  await load(uid);
}

/** Reloads the panel, e.g. after tests were hidden or shown again. */
export async function refresh(): Promise<void> {
  if (shownUid !== undefined) await load(shownUid);
}

async function load(uid: string): Promise<void> {
  const response = await Ape.users.getAdminNotes({ params: { uid } });
  if (shownUid !== uid) return;
  if (response.status !== 200) {
    Notifications.add(
      "Failed to load admin notes: " + response.body.message,
      -1,
    );
    return;
  }
  const { notes, hiddenResults } = response.body.data;
  const hiddenCount = hiddenResults.admin + hiddenResults.anticheat;

  panel()
    .html(
      `
      <div class="top">
        <div class="title"><i class="fas fa-fw fa-user-shield"></i> admin notes <span class="sub">(only admins see this)</span></div>
        <div class="hiddenTests ${hiddenCount > 0 ? "warning" : ""}">
          ${escapeHTML(hiddenSummary(hiddenResults))}
        </div>
      </div>
      <form class="addNote">
        <textarea class="noteInput" maxlength="2000" rows="2" placeholder="add a note about this user, e.g. what they did and what was decided"></textarea>
        <button type="submit"><i class="fas fa-fw fa-plus"></i> add note</button>
      </form>
      <div class="notes">
        ${
          notes.length === 0
            ? `<div class="empty">No notes yet.</div>`
            : notes.map(renderNote).join("")
        }
      </div>`,
    )
    .removeClass("hidden");
}

$(document).on("submit", `${panelSelector} .addNote`, async (event) => {
  event.preventDefault();
  const uid = shownUid;
  if (uid === undefined) return;
  const input = panel().find(".noteInput");
  const text = (input.val() as string | undefined)?.trim() ?? "";
  if (text === "") return;

  const button = panel().find(".addNote button");
  button.prop("disabled", true);
  const response = await Ape.users.addAdminNote({
    params: { uid },
    body: { text },
  });
  button.prop("disabled", false);
  if (response.status !== 200) {
    Notifications.add("Failed to add note: " + response.body.message, -1);
    return;
  }
  await load(uid);
});

$(document).on("click", `${panelSelector} .deleteNote`, async (event) => {
  const uid = shownUid;
  if (uid === undefined) return;
  const noteId = $(event.currentTarget).closest(".note").attr("data-id");
  if (noteId === undefined) return;
  if (!confirm("Delete this note? This cannot be undone.")) return;

  const response = await Ape.users.deleteAdminNote({
    params: { uid, noteId },
  });
  if (response.status !== 200) {
    Notifications.add("Failed to delete note: " + response.body.message, -1);
    return;
  }
  await load(uid);
});
