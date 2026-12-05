import type { Contest } from "@monkeytype/schemas/contests";
import { escapeHtml, formatPrizeListHtml } from "./contest-marathon";

/**
 * Text of the "Check details" popups, written in a small format admins can
 * edit from the dashboard:
 *
 *   # Heading
 *   - bullet point
 *   a line of text, a blank line starts a new paragraph
 *   **bold**, ==green text== and [Join IEEE](https://www.ieee.org) for a
 *   button link
 *
 * Placeholders: {name} {start} {end} {countdown} {prizes}
 * {prizes} on its own line becomes the contest's prize list.
 */
export type ContestInfoVariant = "upcoming" | "active" | "mini";

const ELIGIBILITY = `# Eligibility
Become an IEEE Member at least 48 hours before the contest. [Join IEEE](https://www.ieee.org/membership/join/index.html)`;

const RANKING = `# Ranking
- Your rank on the leaderboard is upon your highest Words Per Minute (WPM) score.
- In case of a tie in WPM scores, the Characters Per Minute (CPM) scores of the same tests break the tie.
- In case of a tie in both WPM and CPM scores, the Accuracy of the same tests break the tie.`;

const VERIFICATION = `# Top Winners Verification
- If you land on the top 10, we will schedule with you an online 1-1 session to verify your typing skills within 2 weeks of the contest conclusion.
- During the verification sessions, we will ask you to join an online meeting with both your computer and phone, turn on your webcam to show your face, turn on your phone camera to show your hands and keyboard, and turn on screenshare for us to see your screen.
- In the verification session, you will be granted 30 minutes to reach at least 75% of the WPM score reached in your highest scored run in the contest. If failed to do so, we will take your other highest score in the contest that is up to 25% higher than your highest score in the verification session.`;

const PRIZES = `# Prizes
This year's contest prizes are
{prizes}`;

const MINI_PRIZES = `# Prizes
Contest prizes are
{prizes}`;

export const DEFAULT_CONTEST_INFO: Record<ContestInfoVariant, string> = {
  upcoming: `Welcome to the IEEE Keyboard Typing Marathon, {name}!

${ELIGIBILITY}

# Contest Timeframe
- The contest starts {start}, which is in {countdown}.
- Once it starts, you have until {end} to reach your highest score.
- You can take an unlimited number of runs, and only your highest score will be taken.

${RANKING}

${VERIFICATION}

${PRIZES}`,
  active: `Welcome to the IEEE Keyboard Typing Marathon, {name}!

${ELIGIBILITY}

# Contest Timeframe
- The contest has started, and you are given until the end of the day to reach your highest score.
- Contest ends {end}, which is in {countdown}.
- You can take an unlimited number of runs, and only your highest score will be taken.

${RANKING}

${VERIFICATION}

${PRIZES}`,
  mini: `Welcome to the mini-contest, {name}!

# Contest Timeframe
- The mini-contest has started {start}.
- It ends {end}, which is in {countdown}. Reach your highest score before then.
- You can take an unlimited number of runs, and only your highest score will be taken.

${RANKING}

${MINI_PRIZES}`,
};

/** The saved text for a variant, or the default when none was written. */
export function getContestInfoText(
  contest: Pick<Contest, "upcomingInfo" | "activeInfo">,
  variant: ContestInfoVariant,
): string {
  const saved =
    variant === "upcoming" ? contest.upcomingInfo : contest.activeInfo;
  if (saved !== undefined && saved.trim() !== "") return saved;
  return DEFAULT_CONTEST_INFO[variant];
}

export type ContestInfoContext = {
  name: string;
  start: string;
  end: string;
  prizes: Contest["prizes"];
};

// the countdown ticks, so it is a span the popup keeps updating
const COUNTDOWN_HTML = '<span class="contestMoreInfoCountdown"></span>';

function renderInline(text: string, context: ContestInfoContext): string {
  let html = escapeHtml(text);
  html = html.replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
  html = html.replace(/==(.+?)==/g, '<span class="contestInfoMain">$1</span>');
  // only web links, anything else stays as written
  html = html.replace(
    /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g,
    '<a class="button" href="$2" target="_blank" rel="noreferrer noopener">$1</a>',
  );
  return html
    .replaceAll("{name}", escapeHtml(context.name))
    .replaceAll("{start}", escapeHtml(context.start))
    .replaceAll("{end}", escapeHtml(context.end))
    .replaceAll("{countdown}", COUNTDOWN_HTML);
}

/** Turns popup text into HTML, everything typed is escaped first. */
export function renderContestInfo(
  text: string,
  context: ContestInfoContext,
): string {
  const sections: string[] = [];
  let section: string[] = [];
  let paragraph: string[] = [];
  let bullets: string[] = [];

  const flushParagraph = (): void => {
    if (paragraph.length === 0) return;
    section.push(`<p>${renderInline(paragraph.join(" "), context)}</p>`);
    paragraph = [];
  };
  const flushBullets = (): void => {
    if (bullets.length === 0) return;
    section.push(
      `<ul>${bullets.map((it) => `<li>${renderInline(it, context)}</li>`).join("")}</ul>`,
    );
    bullets = [];
  };
  const flushSection = (): void => {
    flushParagraph();
    flushBullets();
    if (section.length > 0) {
      sections.push(`<section>${section.join("")}</section>`);
    }
    section = [];
  };

  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line.startsWith("#")) {
      flushSection();
      section.push(
        `<h3>${renderInline(line.replace(/^#+\s*/, ""), context)}</h3>`,
      );
    } else if (line.startsWith("- ")) {
      flushParagraph();
      bullets.push(line.slice(2));
    } else if (line === "{prizes}") {
      flushParagraph();
      flushBullets();
      section.push(
        `<div class="contestMoreInfoPrizes">${formatPrizeListHtml(context.prizes)}</div>`,
      );
    } else if (line === "") {
      flushParagraph();
      flushBullets();
    } else {
      flushBullets();
      paragraph.push(line);
    }
  }
  flushSection();

  return sections.join("");
}
