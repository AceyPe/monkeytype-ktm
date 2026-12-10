import * as Misc from "./utils/misc";
import * as MonkeyPower from "./elements/monkey-power";
import * as MerchBanner from "./elements/merch-banner";
import * as ContestBanner from "./elements/contest-banner";
import * as ContestUpcomingBar from "./elements/contest-upcoming-bar";
import * as SeoController from "./controllers/seo-controller";
import * as ConnectionState from "./states/connection";
// import * as AccountButton from "./elements/account-button";
//@ts-expect-error no types for this package
import Konami from "konami";
import * as ServerConfiguration from "./ape/server-configuration";
import { getActiveFunboxesWithFunction } from "./test/funbox/list";
import { loadPromise } from "./config";
import { authPromise } from "./firebase";
import { animate } from "animejs";
import * as PracticeCipher from "./test/practice-cipher";
import * as NewWordsOnCopy from "./test/new-words-on-copy";

$(async (): Promise<void> => {
  await loadPromise;
  void PracticeCipher.sync();
  NewWordsOnCopy.init();

  //this line goes back to pretty much the beginning of the project and im pretty sure its here
  //to make sure the initial theme application doesnt animate the background color
  $("body").css("transition", "background .25s, transform .05s");
  MerchBanner.showIfNotClosedBefore();
  void ContestBanner.showIfContestToday();
  void ContestUpcomingBar.show();
  void SeoController.load();

  for (const fb of getActiveFunboxesWithFunction("applyGlobalCSS")) {
    fb.functions.applyGlobalCSS();
  }

  const app = document.querySelector("#app") as HTMLElement;
  app?.classList.remove("hidden");
  animate(app, {
    opacity: [0, 1],
    duration: Misc.applyReducedMotion(250),
  });
  await authPromise;
  if (ConnectionState.get()) {
    void ServerConfiguration.sync().then(() => {
      if (!ServerConfiguration.get()?.users.signUp) {
        $(".register").addClass("hidden");
        $(".disabledNotification").removeClass("hidden");
      }
      if (!ServerConfiguration.get()?.connections.enabled) {
        $(".accountButtonAndMenu .goToFriends").addClass("hidden");
      }
    });
  }
  MonkeyPower.init();

  // untyped, need to ignore
  // eslint-disable-next-line @typescript-eslint/no-unsafe-call
  new Konami("https://keymash.io/");

  if (Misc.isDevEnvironment()) {
    void navigator.serviceWorker
      .getRegistrations()
      .then(function (registrations) {
        for (const registration of registrations) {
          void registration.unregister();
        }
      });
  } else {
    if ("serviceWorker" in navigator) {
      window.addEventListener("load", () => {
        navigator.serviceWorker
          .register("/sw.js", { scope: "/" })
          .then((registration) => {
            console.log(
              "ServiceWorker registration successful with scope: ",
              registration.scope,
            );
          })
          .catch((error: unknown) => {
            console.error("ServiceWorker registration failed: ", error);
          });
      });
    }
  }
});
