import { MonkeyResponse } from "../../utils/monkey-response";
import { buildMonkeyMail } from "../../utils/monkey-mail";
import * as UserDAL from "../../dal/user";
import * as ReportDAL from "../../dal/report";
import GeorgeQueue from "../../queues/george-queue";
import {
  AcceptReportsRequest,
  ClearStreakHourOffsetRequest,
  GetAnticheatEvidenceQuery,
  GetAnticheatEvidenceResponse,
  GetAnticheatFlagsResponse,
  GetAnticheatReplayResponse,
  ReviewAnticheatAttemptRequest,
  ReviewAnticheatAttemptsRequest,
  ReviewAnticheatAttemptsResponse,
  SetAnticheatFlagRequest,
  RejectReportsRequest,
  SendForgotPasswordEmailRequest,
  ToggleBanRequest,
  ToggleBanResponse,
} from "@monkeytype/contracts/admin";
import MonkeyError, { getErrorMessage } from "../../utils/error";
import { Configuration } from "@monkeytype/schemas/configuration";
import { addImportantLog } from "../../dal/logs";
import { MonkeyRequest } from "../types";
import * as Anticheat from "../../anticheat/index";
import { reviewAttempt } from "../../anticheat/review";

export async function test(_req: MonkeyRequest): Promise<MonkeyResponse> {
  return new MonkeyResponse("OK", null);
}

export async function toggleBan(
  req: MonkeyRequest<undefined, ToggleBanRequest>,
): Promise<ToggleBanResponse> {
  const { uid } = req.body;

  const user = await UserDAL.getPartialUser(uid, "toggle ban", [
    "banned",
    "discordId",
  ]);
  const discordId = user.discordId;
  const discordIdIsValid = discordId !== undefined && discordId !== "";

  await UserDAL.setBanned(uid, !user.banned);
  if (discordIdIsValid) await GeorgeQueue.userBanned(discordId, !user.banned);

  void addImportantLog("user_ban_toggled", { banned: !user.banned }, uid);

  return new MonkeyResponse(`Ban toggled`, {
    banned: !user.banned,
  });
}

export async function getAnticheatFlags(
  _req: MonkeyRequest,
): Promise<GetAnticheatFlagsResponse> {
  return new MonkeyResponse(
    "Flagged users retrieved",
    await Anticheat.getFlaggedUsers(),
  );
}

export async function getAnticheatEvidence(
  req: MonkeyRequest<GetAnticheatEvidenceQuery>,
): Promise<GetAnticheatEvidenceResponse> {
  const evidence = await Anticheat.getEvidence(
    req.query.uid,
    req.query.limit,
    req.query.review,
    {
      search: req.query.search,
      minWpm: req.query.minWpm,
      maxWpm: req.query.maxWpm,
    },
  );
  return new MonkeyResponse(
    "Anticheat evidence retrieved",
    evidence.map(({ _id, review, hasReplay, replay: _replay, ...rest }) => ({
      ...rest,
      id: _id.toHexString(),
      hasReplay: hasReplay === true,
      ...(review !== undefined
        ? {
            review: {
              status: review.status,
              leaderboard: review.leaderboard,
              reviewedBy: review.reviewedBy,
              reviewedAt: review.reviewedAt,
            },
          }
        : {}),
    })),
  );
}

export async function getAnticheatReplay(
  req: MonkeyRequest<undefined, undefined, { evidenceId: string }>,
): Promise<GetAnticheatReplayResponse> {
  return new MonkeyResponse(
    "Replay retrieved",
    await Anticheat.getReplay(req.params.evidenceId),
  );
}

export async function reviewAnticheatAttempt(
  req: MonkeyRequest<undefined, ReviewAnticheatAttemptRequest>,
): Promise<MonkeyResponse> {
  const { evidenceId, action } = req.body;
  const adminUid = req.ctx.decodedToken.uid;
  const message = await reviewAttempt(
    evidenceId,
    action,
    adminUid,
    req.ctx.configuration.dailyLeaderboards,
  );
  void addImportantLog(
    "admin_anticheat_attempt_reviewed",
    { evidenceId, action, by: adminUid },
    adminUid,
  );
  return new MonkeyResponse(message, null);
}

/**
 * Accepts or rejects several held attempts in one request. They are handled
 * one after another (each can change the same personal best or contest best),
 * and one failing doesn't stop the rest.
 */
export async function reviewAnticheatAttempts(
  req: MonkeyRequest<undefined, ReviewAnticheatAttemptsRequest>,
): Promise<ReviewAnticheatAttemptsResponse> {
  const { evidenceIds, action } = req.body;
  const adminUid = req.ctx.decodedToken.uid;
  const dailyLeaderboardsConfig = req.ctx.configuration.dailyLeaderboards;

  const results: ReviewAnticheatAttemptsResponse["data"]["results"] = [];
  for (const evidenceId of new Set(evidenceIds)) {
    try {
      const message = await reviewAttempt(
        evidenceId,
        action,
        adminUid,
        dailyLeaderboardsConfig,
      );
      results.push({ evidenceId, message });
      void addImportantLog(
        "admin_anticheat_attempt_reviewed",
        { evidenceId, action, by: adminUid },
        adminUid,
      );
    } catch (e) {
      if (!(e instanceof MonkeyError)) throw e;
      results.push({ evidenceId, error: e.message });
    }
  }

  const done = results.filter((it) => it.error === undefined).length;
  return new MonkeyResponse(
    `${done} of ${results.length} attempts ${action === "accept" ? "accepted" : "rejected"}`,
    { results },
  );
}

export async function setAnticheatFlag(
  req: MonkeyRequest<undefined, SetAnticheatFlagRequest>,
): Promise<MonkeyResponse> {
  const { uid, flagged, exempt } = req.body;
  // throws 404 for unknown users
  await UserDAL.getPartialUser(uid, "set anticheat flag", ["uid"]);
  await Anticheat.setUserFlag(uid, flagged, exempt);
  void addImportantLog(
    "admin_anticheat_flag_set",
    { flagged, exempt, by: req.ctx.decodedToken.uid },
    uid,
  );
  return new MonkeyResponse(flagged ? "User flagged" : "User cleared", null);
}

export async function clearStreakHourOffset(
  req: MonkeyRequest<undefined, ClearStreakHourOffsetRequest>,
): Promise<MonkeyResponse> {
  const { uid } = req.body;

  await UserDAL.clearStreakHourOffset(uid);
  void addImportantLog("admin_streak_hour_offset_cleared_by", {}, uid);

  return new MonkeyResponse("Streak hour offset cleared", null);
}

export async function acceptReports(
  req: MonkeyRequest<undefined, AcceptReportsRequest>,
): Promise<MonkeyResponse> {
  await handleReports(
    req.body.reports.map((it) => ({ ...it })),
    true,
    req.ctx.configuration.users.inbox,
  );
  return new MonkeyResponse("Reports removed and users notified.", null);
}

export async function rejectReports(
  req: MonkeyRequest<undefined, RejectReportsRequest>,
): Promise<MonkeyResponse> {
  await handleReports(
    req.body.reports.map((it) => ({ ...it })),
    false,
    req.ctx.configuration.users.inbox,
  );
  return new MonkeyResponse("Reports removed and users notified.", null);
}

export async function handleReports(
  reports: { reportId: string; reason?: string }[],
  accept: boolean,
  inboxConfig: Configuration["users"]["inbox"],
): Promise<void> {
  const reportIds = reports.map(({ reportId }) => reportId);

  const reportsFromDb = await ReportDAL.getReports(reportIds);
  const reportById = new Map(reportsFromDb.map((it) => [it.id, it]));

  const existingReportIds = new Set(reportsFromDb.map((report) => report.id));
  const missingReportIds = reportIds.filter(
    (reportId) => !existingReportIds.has(reportId),
  );

  if (missingReportIds.length > 0) {
    throw new MonkeyError(
      404,
      `Reports not found for some IDs ${missingReportIds.join(",")}`,
    );
  }

  await ReportDAL.deleteReports(reportIds);

  for (const { reportId, reason } of reports) {
    try {
      const report = reportById.get(reportId);
      if (!report) {
        throw new MonkeyError(404, `Report not found for ID: ${reportId}`);
      }

      let mailBody = "";
      if (accept) {
        mailBody = `Your report regarding ${report.type} ${
          report.contentId
        } (${report.reason.toLowerCase()}) has been approved. Thank you.`;
      } else {
        mailBody = `Sorry, but your report regarding ${report.type} ${
          report.contentId
        } (${report.reason.toLowerCase()}) has been denied. ${
          reason !== undefined ? `\nReason: ${reason}` : ""
        }`;
      }

      const mailSubject = accept ? "Report approved" : "Report denied";
      const mail = buildMonkeyMail({
        subject: mailSubject,
        body: mailBody,
      });
      await UserDAL.addToInbox(report.uid, [mail], inboxConfig);
    } catch (e) {
      if (e instanceof MonkeyError) {
        throw new MonkeyError(e.status, e.message);
      } else {
        throw new MonkeyError(
          500,
          "Error handling reports: " + getErrorMessage(e),
        );
      }
    }
  }
}

export async function sendForgotPasswordEmail(
  req: MonkeyRequest<undefined, SendForgotPasswordEmailRequest>,
): Promise<MonkeyResponse> {
  // With SAML authentication, password resets are handled by the IdP
  // This endpoint is kept for API compatibility
  const { email } = req.body;
  // Email is logged for admin reference, but password reset must be done via IdP
  void addImportantLog(
    "admin_password_reset_requested",
    `Admin requested password reset for ${email}`,
    "",
  );
  return new MonkeyResponse(
    "Password reset must be done through the SAML Identity Provider. Please contact the user or use the IdP's password reset functionality.",
    null,
  );
}
