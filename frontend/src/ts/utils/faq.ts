import type { FaqItem } from "@monkeytype/schemas/faq";
import { escapeHtml } from "./contest-marathon";

// [text](url), only http(s) and mailto links are turned into anchors
const LINK_PATTERN = /\[([^\]\n]+)\]\(((?:https?:\/\/|mailto:)[^\s)]+)\)/g;

function renderLine(line: string): string {
  return escapeHtml(line).replace(
    LINK_PATTERN,
    (_match, text: string, url: string) => {
      const external = url.startsWith("mailto:")
        ? ""
        : ' target="_blank" rel="noreferrer noopener"';
      return `<a href="${url}"${external}>${text}</a>`;
    },
  );
}

/** Renders a plain-text answer: one paragraph per non-empty line. */
export function renderFaqAnswer(answer: string): string {
  return answer
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "")
    .map((line) => `<p>${renderLine(line)}</p>`)
    .join("");
}

export function renderFaqAccordion(items: FaqItem[]): string {
  return items
    .map(
      (item) => `
      <div class="faq-item">
        <button class="faq-question" type="button">
          <span>${escapeHtml(item.question)}</span>
          <i class="fas fa-chevron-down"></i>
        </button>
        <div class="faq-answer">${renderFaqAnswer(item.answer)}</div>
      </div>`,
    )
    .join("");
}
