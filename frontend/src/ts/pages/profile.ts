import Ape from "../ape";
import Page from "./page";
import * as NavigationEvent from "../observables/navigation-event";
import * as Profile from "../elements/profile";
import * as PbTables from "../elements/account/pb-tables";
import * as Notifications from "../elements/notifications";
import { checkIfGetParameterExists } from "../utils/misc";
import * as UserReportModal from "../modals/user-report";
import * as Skeleton from "../utils/skeleton";
import { UserProfile } from "@monkeytype/schemas/users";
import { PersonalBests } from "@monkeytype/schemas/shared";
import * as TestActivity from "../elements/test-activity";
import { TestActivityCalendar } from "../elements/test-activity-calendar";
import { getFirstDayOfTheWeek } from "../utils/date-and-time";
import { addFriend } from "./friends";
import { getAuthenticatedUser, isAuthenticated } from "../firebase";

const firstDayOfTheWeek = getFirstDayOfTheWeek();

function reset(): void {
  $(".page.pageProfile .error").addClass("hidden");
  $(".page.pageProfile .preloader").removeClass("hidden");
  $(".page.pageProfile .profile").html(`
      <div class="details none">
        <div class="avatarAndName">
          <div class="avatar"></div>
          <div>
             <div class="user">
              <div class="name">-</div>
              <div class="userFlags"></div>
            </div>
            <div class="jwtIdentity hidden">
              <div class="geocode">-</div>
            </div>
            <div class="badges"></div>
            <div class="allBadges"></div>
            <div class="joined" data-balloon-pos="up">-</div>
	          <div class="streak" data-balloon-pos="up">-</div>
          </div>
          <div class="levelAndBar">
            <div class="level" data-balloon-pos="up">-</div>
            <div class="xpBar" data-balloon-pos="up">
              <div class="bar" style="width: 0%;"></div>
            </div>
            <div class="xp" data-balloon-pos="up">-/-</div>
          </div>
        </div>
        <div class="separator sep1"></div>
        <div class="typingStats vertical">
          <div class="started">
            <div class="title">tests started</div>
            <div class="value">-</div>
          </div>
          <div class="completed">
            <div class="title">tests completed</div>
            <div class="value">-</div>
          </div>
          <div class="timeTyping">
            <div class="title">time typing</div>
            <div class="value">-</div>
          </div>
        </div>
        <div class="separator sep2 hidden"></div>

        <div class="bioAndKeyboard vertical hidden">
          <div class="bio">
            <div class="title">bio</div>
            <div class="value">-</div>
          </div>
          <div class="keyboard hidden">
            <div class="title">keyboard</div>
            <div class="value">-</div>
          </div>
        </div>
        <div class="separator sep3 hidden"></div>

        <div class="socials big hidden">
          <div class="title">socials</div>
          <div class="value">-</div>
        </div>
        <div class="buttonGroup">
          <button
            class="adminViewStatsButton hidden"
            data-balloon-pos="left"
            aria-label="View account stats (admin)"
          >
            <i class="fas fa-chart-line"></i>
          </button>
          <button
            class="userReportButton hidden"
            data-balloon-pos="left"
            aria-label="Report user"
          >
            <i class="fas fa-flag"></i>
          </button>
          <button
            class="addFriendButton hidden"
            data-balloon-pos="left"
            aria-label="Send friend request"
          >
            <i class="fas fa-user-plus"></i>
          </button>
        </div>
      </div>
      <div class="leaderboardsPositions">
        <div class="title">All-Time English Leaderboards</div>
        <div class="group t15">
          <div class="testType">15 seconds</div>
          <div class="pos">-</div>
          <div class="topPercentage">-</div>
        </div>
        <div class="group t60">
          <div class="testType">60 seconds</div>
          <div class="pos">-</div>
          <div class="topPercentage">-</div>
        </div>
      </div>
      <div class="pbsWords">
        <div class="group">
          <div class="quick">
            <div class="test">10 words</div>
            <div class="wpm">-</div>
            <div class="acc">-</div>
          </div>
        </div>
        <div class="group">
          <div class="quick">
            <div class="test">25 words</div>
            <div class="wpm">-</div>
            <div class="acc">-</div>
          </div>
        </div>
        <div class="group">
          <div class="quick">
            <div class="test">50 words</div>
            <div class="wpm">-</div>
            <div class="acc">-</div>
          </div>
        </div>
        <div class="group">
          <div class="quick">
            <div class="test">100 words</div>
            <div class="wpm">-</div>
            <div class="acc">-</div>
          </div>
        </div>
      </div>
      <div class="pbsTime">
        <div class="group">
          <div class="quick">
            <div class="test">15 seconds</div>
            <div class="wpm">-</div>
            <div class="acc">-</div>
          </div>
        </div>
        <div class="group">
          <div class="quick">
            <div class="test">30 seconds</div>
            <div class="wpm">-</div>
            <div class="acc">-</div>
          </div>
        </div>
        <div class="group">
          <div class="quick">
            <div class="test">60 seconds</div>
            <div class="wpm">-</div>
            <div class="acc">-</div>
          </div>
        </div>
        <div class="group">
          <div class="quick">
            <div class="test">120 seconds</div>
            <div class="wpm">-</div>
            <div class="acc">-</div>
          </div>
        </div>
      </div><div class="lbOptOutReminder hidden"></div>
      `);

  const testActivityEl = document.querySelector(
    ".page.pageProfile .testActivity",
  );
  if (testActivityEl !== null) {
    TestActivity.clear(testActivityEl as HTMLElement);
  }
}

type UpdateOptions = {
  uidOrName?: string;
  data?: undefined | UserProfile;
};

async function update(options: UpdateOptions): Promise<void> {
  const uidOrName = options.uidOrName ?? "";
  const isUid =
    checkIfGetParameterExists("isUid") ||
    (isAuthenticated() &&
      uidOrName !== "" &&
      uidOrName === getAuthenticatedUser()?.uid);
  const isMongoId = checkIfGetParameterExists("id");
  if (options.data) {
    $(".page.pageProfile .preloader").addClass("hidden");
    await Profile.update("profile", options.data);
    void updateAdminStatsButton(options.data.uid);
    PbTables.update(
      // this cast is fine because pb tables can handle the partial data inside user profiles
      options.data.personalBests as unknown as PersonalBests,
      true,
    );
  } else if (options.uidOrName !== undefined && options.uidOrName !== "") {
    const response = await Ape.users.getProfile({
      params: { uidOrName: options.uidOrName },
      query: { isUid, id: isMongoId },
    });

    $(".page.pageProfile .preloader").addClass("hidden");

    if (response.status === 404) {
      const message =
        isUid || isMongoId
          ? "User not found"
          : `User ${options.uidOrName} not found`;
      $(".page.pageProfile .preloader").addClass("hidden");
      $(".page.pageProfile .error").removeClass("hidden");
      $(".page.pageProfile .error .message").text(message);
    } else if (response.status === 200) {
      const profile = response.body.data;
      if (
        isUid &&
        window.location.pathname !== "/profile" &&
        typeof profile.mongoId === "string" &&
        profile.mongoId.trim() !== ""
      ) {
        window.history.replaceState(null, "", `/profile/${profile.mongoId}?id`);
      }
      if (window.location.pathname !== "/profile" && !isUid && !isMongoId) {
        window.history.replaceState(null, "", `/profile/${profile.name}`);
      }
      await Profile.update("profile", profile);
      void updateAdminStatsButton(profile.uid);
      // this cast is fine because pb tables can handle the partial data inside user profiles
      PbTables.update(profile.personalBests as unknown as PersonalBests, true);

      const testActivity = document.querySelector(
        ".page.pageProfile .testActivity",
      ) as HTMLElement;

      if (profile.testActivity !== undefined) {
        const calendar = new TestActivityCalendar(
          profile.testActivity.testsByDays,
          new Date(profile.testActivity.lastDay),
          firstDayOfTheWeek,
        );
        TestActivity.init(testActivity, calendar);
        const title = testActivity.querySelector(".top .title") as HTMLElement;
        title.innerHTML = title?.innerHTML + " in last 12 months";
      } else {
        TestActivity.clear(testActivity);
      }
    } else {
      // $(".page.pageProfile .failedToLoad").removeClass("hidden");
      Notifications.add("Failed to load profile: " + response.body.message, -1);
      return;
    }
  } else {
    Notifications.add("Missing update parameter!", -1);
  }
}

let adminStatusCache: { uid: string; isAdmin: boolean } | undefined;

async function isCurrentUserAdmin(): Promise<boolean> {
  const authedUid = getAuthenticatedUser()?.uid;
  if (authedUid === undefined || !isAuthenticated()) return false;
  if (adminStatusCache?.uid === authedUid) return adminStatusCache.isAdmin;

  const response = await Ape.users.getAdminStatus();
  const isAdmin = response.status === 200 && response.body.data.isAdmin;
  adminStatusCache = { uid: authedUid, isAdmin };
  return isAdmin;
}

/** Admins get a button linking to the full account stats of the viewed user. */
async function updateAdminStatsButton(uid: string | undefined): Promise<void> {
  const button = $(".page.pageProfile .profile .adminViewStatsButton");
  button.addClass("hidden");
  if (uid === undefined || uid === "") return;
  if (uid === getAuthenticatedUser()?.uid) return;
  if (!(await isCurrentUserAdmin())) return;
  // the admin may have moved to another profile while waiting
  if ($(".page.pageProfile .profile").attr("uid") !== uid) return;

  button.removeClass("hidden");
}

$(".page.pageProfile").on("click", ".profile .adminViewStatsButton", () => {
  const uid = $(".page.pageProfile .profile").attr("uid") ?? "";
  if (uid === "") return;
  void NavigationEvent.dispatch({
    url: `/account?uid=${encodeURIComponent(uid)}`,
  });
});

$(".page.pageProfile").on("click", ".profile .userReportButton", () => {
  const uid = $(".page.pageProfile .profile").attr("uid") ?? "";
  const name = $(".page.pageProfile .profile").attr("name") ?? "";

  UserReportModal.show({ uid, name });
});

$(".page.pageProfile").on("click", ".profile .addFriendButton", async () => {
  const friendName = $(".page.pageProfile .profile").attr("name") ?? "";

  const result = await addFriend(friendName);

  if (result === true) {
    Notifications.add(`Request sent to ${friendName}`);
    $(".profile .details .addFriendButton").addClass("disabled");
  } else {
    Notifications.add(result, -1);
  }
});

export const page = new Page<undefined | UserProfile>({
  id: "profile",
  element: $(".page.pageProfile"),
  path: "/profile",
  afterHide: async (): Promise<void> => {
    Skeleton.remove("pageProfile");
    reset();
  },
  beforeShow: async (options): Promise<void> => {
    Skeleton.append("pageProfile", "main");
    const uidOrName = options?.params?.["uidOrName"] ?? "";
    if (uidOrName) {
      $(".page.pageProfile .preloader").removeClass("hidden");
      $(".page.pageProfile .search").addClass("hidden");
      $(".page.pageProfile .content").removeClass("hidden");
      reset();
      void update({
        uidOrName,
        data: options?.data,
      });
    } else {
      $(".page.pageProfile .preloader").addClass("hidden");
      $(".page.pageProfile .search").removeClass("hidden");
      $(".page.pageProfile .content").addClass("hidden");
    }
  },
});

Skeleton.save("pageProfile");
