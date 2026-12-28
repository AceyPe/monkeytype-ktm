import * as PageController from "./page-controller";
import * as DashboardAccess from "../states/dashboard-access";
import * as AccountView from "../states/account-view";
import * as DB from "../db";
import * as AdminStatus from "../states/admin-status";
import {
  LEADERBOARDS_HIDDEN,
  LEADERBOARDS_HIDDEN_MESSAGE,
} from "../constants/leaderboards-visibility";
import * as TestUI from "../test/test-ui";
import * as PageTransition from "../states/page-transition";
import {
  getAuthenticatedUser,
  isAuthAvailable,
  isAuthenticated,
} from "../firebase";
import { startSamlSignIn } from "../utils/saml-sso";
import { isFunboxActive } from "../test/funbox/list";
import * as TestState from "../test/test-state";
import * as Notifications from "../elements/notifications";
import { LoadingOptions } from "../pages/page";
import * as NavigationEvent from "../observables/navigation-event";
import { checkIfGetParameterExists } from "../utils/misc";
import Ape from "../ape";
import { getTodaysContest, getUpcomingContest } from "../utils/contest-today";
import * as ActivePage from "../states/active-page";
import * as PostLoginRedirect from "../utils/post-login-redirect";
import {
  getMiniContestStatus,
  MiniContestSlugSchema,
} from "@monkeytype/schemas/contests";

//source: https://www.youtube.com/watch?v=OstALBk-jTc
// https://www.youtube.com/watch?v=OstALBk-jTc

//this will be used in tribe
type NavigateOptions = {
  force?: boolean;
  empty?: boolean;
  data?: unknown;
  loadingOptions?: LoadingOptions;
};

function pathToRegex(path: string): RegExp {
  return new RegExp(
    "^" + path.replace(/\//g, "\\/").replace(/:\w+/g, "(.+)") + "$",
  );
}

function getParams(match: {
  route: Route;
  result: RegExpMatchArray;
}): Record<string, string> {
  const values = match.result.slice(1);
  const keys = Array.from(match.route.path.matchAll(/:(\w+)/g)).map(
    (result) => result[1],
  );

  const a = keys.map((key, index) => [key, values[index]]);
  return Object.fromEntries(a) as Record<string, string>;
}

type Route = {
  path: string;
  load: (
    params: Record<string, string>,
    navigateOptions: NavigateOptions,
  ) => Promise<void>;
};

const route404: Route = {
  path: "404",
  load: async (_params, options) => {
    await PageController.change("404", options);
  },
};

// /contest shows today's contest once it has started, otherwise a countdown
// to the next one
async function showContestOrCountdown(options: NavigateOptions): Promise<void> {
  if ((await getTodaysContest()) !== null) {
    await PageController.change("contest", options);
    return;
  }
  await PageController.change("contestUpcoming", {
    ...options,
    data: await getUpcomingContest(),
  });
}

const routes: Route[] = [
  {
    path: "/",
    load: async (_params, options) => {
      await PageController.change("test", options);
    },
  },
  {
    path: "/verify",
    load: async (_params, options) => {
      await PageController.change("test", options);
    },
  },
  {
    path: "/contest",
    load: async (_params, options) => {
      if (!isAuthAvailable()) {
        await navigate("/", options);
        return;
      }
      if (!isAuthenticated()) {
        await navigate("/login", options);
        return;
      }
      await showContestOrCountdown(options);
    },
  },
  {
    path: "/contests",
    load: async (_params, options) => {
      if (!isAuthAvailable()) {
        await navigate("/", options);
        return;
      }
      if (!isAuthenticated()) {
        await navigate("/login", options);
        return;
      }
      await showContestOrCountdown(options);
    },
  },
  {
    path: "/mini-contest/:slug",
    load: async (params, options) => {
      if (!isAuthAvailable()) {
        await navigate("/", options);
        return;
      }
      if (!isAuthenticated()) {
        PostLoginRedirect.remember(window.location.pathname);
        await navigate("/login", options);
        return;
      }

      const leaveWithError = async (message: string): Promise<void> => {
        Notifications.add(message, -1, { important: true });
        await navigate("/", { ...options, force: true });
      };

      const slug = MiniContestSlugSchema.safeParse(params["slug"]);
      if (!slug.success) {
        await leaveWithError("Mini-contest not found");
        return;
      }

      const response = await Ape.miniContests.getBySlug({
        params: { slug: slug.data },
      });
      if (response.status !== 200) {
        await leaveWithError(response.body.message);
        return;
      }

      const contest = response.body.data;
      const status = getMiniContestStatus(contest);
      if (status === "ended") {
        await leaveWithError("This mini-contest has ended");
        return;
      }

      const pageName =
        status === "active" ? "miniContest" : "miniContestUpcoming";
      await PageController.change(pageName, {
        ...options,
        // moving from one mini-contest to another keeps the same page active
        force: options.force === true || ActivePage.get() === pageName,
        data: contest,
      });
    },
  },
  {
    path: "/leaderboards",
    load: async (_params, options) => {
      // admins can still open the leaderboards while they are hidden
      if (LEADERBOARDS_HIDDEN && !(await AdminStatus.isAdmin())) {
        Notifications.add(LEADERBOARDS_HIDDEN_MESSAGE, 0);
        await navigate("/", { ...options, force: true });
        return;
      }
      await PageController.change("leaderboards", options);
    },
  },
  {
    path: "/about",
    load: async (_params, options) => {
      await PageController.change("about", options);
    },
  },
  {
    path: "/team",
    load: async (_params, options) => {
      await PageController.change("team", options);
    },
  },
  {
    path: "/settings",
    load: async (_params, options) => {
      await PageController.change("settings", options);
    },
  },
  {
    path: "/login",
    load: async (_params, options) => {
      if (!isAuthAvailable()) {
        await navigate("/", options);
        return;
      }
      if (isAuthenticated()) {
        await navigate("/account", options);
        return;
      }
      const ok = await startSamlSignIn();
      if (!ok) {
        await navigate("/", { ...options, force: true });
      }
    },
  },
  {
    path: "/account",
    load: async (_params, options) => {
      if (!isAuthAvailable()) {
        await navigate("/", options);
        return;
      }
      if (!isAuthenticated()) {
        await navigate("/login", options);
        return;
      }
      const postLoginPath = PostLoginRedirect.take();
      if (postLoginPath !== null) {
        await navigate(postLoginPath, options);
        return;
      }

      // admins can open another user's account stats with /account?id=<mongoId>;
      // older links carry ?uid=<uid>, but the uid is an IEEE member id and
      // must not stay in the address bar
      const search = new URLSearchParams(window.location.search);
      const viewMongoId = search.get("id") ?? "";
      const viewUid = viewMongoId === "" ? (search.get("uid") ?? "") : "";
      const previousViewedUid = AccountView.getViewedUid();
      const isOwnAccount =
        viewMongoId !== ""
          ? viewMongoId === DB.getSnapshot()?.mongoId
          : viewUid === getAuthenticatedUser()?.uid;

      if ((viewMongoId !== "" || viewUid !== "") && !isOwnAccount) {
        const adminStatus = await Ape.users.getAdminStatus();
        if (adminStatus.status !== 200 || !adminStatus.body.data.isAdmin) {
          Notifications.add("Admin access required", -1);
          await navigate("/account", { ...options, force: true });
          return;
        }
        const alreadyViewed =
          viewMongoId !== ""
            ? viewMongoId === AccountView.getViewedMongoId()
            : viewUid === previousViewedUid;
        if (!alreadyViewed) {
          AccountView.clear();
          const loaded =
            viewMongoId !== ""
              ? await AccountView.load(viewMongoId, "mongoId")
              : await AccountView.load(viewUid, "uid");
          if (!loaded) {
            await navigate("/account", { ...options, force: true });
            return;
          }
        }
        const mongoId = AccountView.getViewedMongoId() ?? "";
        if (viewMongoId === "" && mongoId !== "") {
          window.history.replaceState(
            null,
            "",
            `/account?id=${encodeURIComponent(mongoId)}`,
          );
        }
      } else {
        AccountView.clear();
      }

      await PageController.change("account", {
        ...options,
        // switching between your own and another user's stats keeps the same page active
        force:
          options.force === true ||
          (ActivePage.get() === "account" &&
            previousViewedUid !== AccountView.getViewedUid()),
      });
    },
  },
  {
    path: "/account-settings",
    load: async (_params, options) => {
      if (!isAuthAvailable()) {
        await navigate("/", options);
        return;
      }
      if (!isAuthenticated()) {
        await navigate("/login", options);
        return;
      }
      await PageController.change("accountSettings", options);
    },
  },
  {
    path: "/profile",
    load: async (_params, options) => {
      if (isAuthenticated()) {
        const uid = getAuthenticatedUser()?.uid ?? "";
        if (uid !== "") {
          await PageController.change("profile", {
            ...options,
            force: true,
            params: { uidOrName: uid },
          });
          return;
        }
      }
      await PageController.change("profileSearch", options);
    },
  },
  {
    path: "/profile/:uidOrName",
    load: async (params, options) => {
      if (isAuthenticated() && checkIfGetParameterExists("isUid")) {
        const authenticatedUid = getAuthenticatedUser()?.uid ?? "";
        if (
          authenticatedUid !== "" &&
          params["uidOrName"] === authenticatedUid
        ) {
          await navigate("/account", options);
          return;
        }
      }
      await PageController.change("profile", {
        ...options,
        force: true,
        params: {
          uidOrName: params["uidOrName"] as string,
        },
        data: options.data,
      });
    },
  },
  {
    path: "/friends",
    load: async (_params, options) => {
      if (!isAuthAvailable()) {
        await navigate("/", options);
        return;
      }
      if (!isAuthenticated()) {
        await navigate("/login", options);
        return;
      }

      await PageController.change("friends", options);
    },
  },
  {
    path: "/dashboard",
    load: async (_params, options) => {
      if (!isAuthAvailable()) {
        await navigate("/", options);
        return;
      }
      if (!isAuthenticated()) {
        await navigate("/login", options);
        return;
      }

      const adminStatus = await Ape.users.getAdminStatus();
      const access =
        adminStatus.status !== 200
          ? null
          : adminStatus.body.data.isAdmin
            ? "admin"
            : adminStatus.body.data.isMiniContestCreator
              ? "miniContestCreator"
              : null;
      if (access === null) {
        Notifications.add("Admin access required", -1);
        await navigate("/", options);
        return;
      }
      DashboardAccess.set(access);

      await PageController.change("dashboard", options);
    },
  },
];

export async function navigate(
  url = window.location.pathname +
    window.location.search +
    window.location.hash,
  options = {} as NavigateOptions,
): Promise<void> {
  if (
    !options.force &&
    (TestState.testRestarting ||
      TestUI.resultCalculating ||
      PageTransition.get())
  ) {
    console.debug(
      `navigate: ${url} ignored, page is busy (testRestarting: ${
        TestState.testRestarting
      }, resultCalculating: ${
        TestUI.resultCalculating
      }, pageTransition: ${PageTransition.get()})`,
    );
    return;
  }

  const noQuit = isFunboxActive("no_quit");
  if (TestState.isActive && noQuit) {
    Notifications.add("No quit funbox is active. Please finish the test.", 0, {
      important: true,
    });
    //todo: figure out if this was ever used
    // event?.preventDefault();
    return;
  }

  url = url.replace(/\/$/, "");
  if (url === "") url = "/";

  // only push to history if we're navigating to a different URL
  const currentUrl = new URL(window.location.href);
  const targetUrl = new URL(url, window.location.origin);

  if (
    currentUrl.pathname + currentUrl.search + currentUrl.hash !==
    targetUrl.pathname + targetUrl.search + targetUrl.hash
  ) {
    history.pushState(null, "", url);
  }

  await router(options);
}

async function router(options = {} as NavigateOptions): Promise<void> {
  const matches = routes.map((r) => {
    return {
      route: r,
      result: location.pathname.match(pathToRegex(r.path)),
    };
  });

  const match = matches.find((m) => m.result !== null) as {
    route: Route;
    result: RegExpMatchArray;
  };

  if (match === undefined) {
    await route404.load(
      {},
      {
        force: true,
      },
    );
    return;
  }

  await match.route.load(getParams(match), options);
}

window.addEventListener("popstate", () => {
  void router();
});

document.addEventListener("DOMContentLoaded", () => {
  document.body.addEventListener("click", (e) => {
    const target = e?.target as HTMLLinkElement;
    if (target.matches("[router-link]") && target?.href) {
      e.preventDefault();
      void navigate(target.href);
    }
  });
});

NavigationEvent.subscribe(async (it) => {
  await navigate(it.url, { data: it.data, force: it.force });
});
