/* eslint-disable @typescript-eslint/no-unsafe-member-access */
/* eslint-disable @typescript-eslint/strict-boolean-expressions */
/* eslint-disable @typescript-eslint/no-unsafe-call */
/* eslint-disable @typescript-eslint/no-unsafe-assignment */
import { Resend } from "resend";
import MonkeyError from "../../utils/error";
import { MonkeyResponse } from "../../utils/monkey-response";
import {
  ContactReportUserRequest,
  ContactRequest,
} from "@monkeytype/contracts/contact";
import { MonkeyRequest } from "../types";
import Logger from "../../utils/logger";
import * as UserDAL from "../../dal/user";
import { getFrontendUrl } from "../../utils/misc";

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

let resendClient: Resend | undefined = undefined;

function getResendClient(): Resend {
  if (resendClient === undefined) {
    const apiKey = process.env["RESEND_API_KEY"];
    if (!apiKey) {
      throw new MonkeyError(
        500,
        "Resend API key is not configured. Please set RESEND_API_KEY in environment variables.",
      );
    }
    resendClient = new Resend(apiKey);
  }
  return resendClient;
}

export async function sendContactMessage(
  req: MonkeyRequest<undefined, ContactRequest>,
): Promise<MonkeyResponse<{ success: boolean }>> {
  const { name, email, contactType, message } = req.body;

  const receiverEmail = process.env["CONTACT_RECEIVER_EMAIL"];
  // const fromEmail = process.env["RESEND_FROM_EMAIL"];
  const fromEmail = "IEEE KTM <noreply@api.ieeektm.org>";

  if (!receiverEmail) {
    throw new MonkeyError(
      500,
      "Contact receiver email is not configured. Please set CONTACT_RECEIVER_EMAIL in environment variables.",
    );
  }

  if (!fromEmail) {
    throw new MonkeyError(
      500,
      "Resend from email is not configured. Please set RESEND_FROM_EMAIL in environment variables.",
    );
  }

  try {
    const client = getResendClient();

    const emailSubject = `Contact Form: ${contactType} from ${name}`;
    const emailBody = `
      <h2>Contact Form Submission</h2>
      <p><strong>Name:</strong> ${name}</p>
      <p><strong>Email:</strong> ${email}</p>
      <p><strong>Contact Type:</strong> ${contactType}</p>
      <p><strong>Message:</strong></p>
      <p>${message.replace(/\n/g, "<br>")}</p>
    `;

    const result = await client.emails.send({
      from: fromEmail,
      to: receiverEmail,
      replyTo: email,
      subject: emailSubject,
      html: emailBody,
    });

    if (result.error) {
      // Logger.error(
      //   `Resend API error: ${JSON.stringify(result.error)}`,
      // );
      throw new MonkeyError(
        500,
        "Failed to send contact message. Please try again later.",
        JSON.stringify(result.error),
      );
    }

    Logger.info(`Contact form submitted successfully from ${email}`);

    return new MonkeyResponse("Message sent successfully", { success: true });
  } catch (error) {
    if (error instanceof MonkeyError) {
      throw error;
    }

    const errorMessage = error instanceof Error ? error.message : String(error);
    // Logger.error(`Error sending contact message: ${errorMessage}`);
    throw new MonkeyError(
      500,
      "An error occurred while sending your message. Please try again later.",
      errorMessage,
    );
  }
}

export async function sendUserReport(
  req: MonkeyRequest<undefined, ContactReportUserRequest>,
): Promise<MonkeyResponse<{ success: boolean }>> {
  const { uid: reportedUid, name: reportedName, message } = req.body;
  const { uid: reporterUid, email: reporterEmail } = req.ctx.decodedToken;

  const receiverEmail = process.env["CONTACT_RECEIVER_EMAIL"];
  const fromEmail = "IEEE KTM <noreply@api.ieeektm.org>";

  if (!receiverEmail) {
    throw new MonkeyError(
      500,
      "Contact receiver email is not configured. Please set CONTACT_RECEIVER_EMAIL in environment variables.",
    );
  }

  let reporterName: string | undefined = undefined;
  if (reporterUid) {
    try {
      reporterName = (
        await UserDAL.getPartialUser(reporterUid, "user report", ["name"])
      ).name;
    } catch {
      reporterName = undefined;
    }
  }

  const profileUrl = `${getFrontendUrl().replace(/\/$/, "")}/profile/${encodeURIComponent(reportedName)}`;
  const reporterLine = reporterUid
    ? `${escapeHtml(reporterName ?? "-")} (uid: ${escapeHtml(reporterUid)}${
        reporterEmail ? `, email: ${escapeHtml(reporterEmail)}` : ""
      })`
    : "Anonymous (not signed in)";

  try {
    const client = getResendClient();

    const result = await client.emails.send({
      from: fromEmail,
      to: receiverEmail,
      ...(reporterEmail ? { replyTo: reporterEmail } : {}),
      subject: `User Report: ${reportedName}`,
      html: `
      <h2>User Report</h2>
      <p><strong>Reported user:</strong> <a href="${escapeHtml(profileUrl)}">${escapeHtml(reportedName)}</a> (uid: ${escapeHtml(reportedUid)})</p>
      <p><strong>Reported by:</strong> ${reporterLine}</p>
      <p><strong>Why are you reporting this user?</strong></p>
      <p>${escapeHtml(message).replace(/\n/g, "<br>")}</p>
    `,
    });

    if (result.error) {
      throw new MonkeyError(
        500,
        "Failed to send report. Please try again later.",
        JSON.stringify(result.error),
      );
    }

    Logger.info(
      `User report submitted for ${reportedUid} by ${reporterUid || "anonymous"}`,
    );

    return new MonkeyResponse("Report sent successfully", { success: true });
  } catch (error) {
    if (error instanceof MonkeyError) {
      throw error;
    }

    const errorMessage = error instanceof Error ? error.message : String(error);
    throw new MonkeyError(
      500,
      "An error occurred while sending your report. Please try again later.",
      errorMessage,
    );
  }
}
