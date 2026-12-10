import { z } from "zod";

/**
 * Answers are plain text. Every non-empty line is shown as its own paragraph,
 * and links are written as `[text](https://example.com)` (http, https and
 * mailto only). HTML is not supported and is shown as typed.
 */
export const FaqItemSchema = z.object({
  question: z.string().trim().min(1).max(300),
  answer: z.string().trim().min(1).max(5000),
});
export type FaqItem = z.infer<typeof FaqItemSchema>;

export const FaqItemsSchema = z.array(FaqItemSchema).max(100);
export type FaqItems = z.infer<typeof FaqItemsSchema>;

/** Shown until an admin saves the FAQ for the first time. */
export const DEFAULT_FAQ: FaqItems = [
  {
    question: "What is the IEEE Keyboard Typing Marathon?",
    answer:
      "The IEEE Keyboard Typing Marathon (KTM) is a global, 24-hour online competition that challenges IEEE Student and Professional Members to showcase their typing speed and accuracy through a 60-second typing test.",
  },
  {
    question: "Who can participate in the contest?",
    answer:
      "All active IEEE Members of all grades can participate in the IEEE Keyboard Typing Marathon, including Students and Professionals. [Become an IEEE Member to be eligible.](https://www.ieee.org/membership/join/index.html)",
  },
  {
    question: "When does the marathon take place?",
    answer: "The exact date of the contest will be revealed soon, stay tuned!",
  },
  {
    question: "What is the duration of the contest?",
    answer:
      "The competition runs for 24 hours, starting at 00:00 UTC and ending at 23:59:59 UTC on the event day. You are given unlimited attempts during that time, and only your best attempt is taken into the leaderboard.",
  },
  {
    question: "How do I join the competition?",
    answer:
      "All you need is an [IEEE Membership.](https://www.ieee.org/membership/join) Then, login into the IEEE KTM website using your IEEE account and you'll be able to access the Contest Mode.",
  },
  {
    question: "Is there a registration fee?",
    answer:
      "No, participating is free. You only need an active [IEEE Membership.](https://www.ieee.org/membership/join)",
  },
  {
    question: "Where does the competition happen?",
    answer:
      "The marathon is entirely online. You can participate from anywhere in the world. All you need is a computer and a stable internet connection. Not to mention… a keyboard :)",
  },
  {
    question: "What kind of text will I have to type in the contest?",
    answer:
      "During the competition, you'll type randomized English words that do not include numbers or punctuation.",
  },
  {
    question: "Can I practice before the competition?",
    answer:
      "Yes! Practice is open to everyone (IEEE members and non-members) on the official platform. Enjoy a set of different typing modes to help you improve your speed and accuracy.",
  },
  {
    question: "How are the winners determined?",
    answer: [
      "The contest is open for 24 hours, where you are given unlimited attempts, and only your best attempt is taken into the leaderboard.",
      "Contestants are ranked by Words Per Minute (WPM) scores, and ties are broken by Characters Per Minute (CPM) scores.",
      "The top 10 on the contest leaderboard will be invited to verify their skills in a live, monitored typing session.",
    ].join("\n"),
  },
  {
    question: "What are the prizes?",
    answer: [
      "🥇 1st Place: $300",
      "🥈 2nd Place: $200",
      "🥉 3rd Place: $100",
      "🎁 Top 5: IEEE KTM Merch Kit",
      "All contestants will receive a digital certificate by email.",
    ].join("\n"),
  },
  {
    question: "Is this a team competition?",
    answer:
      "No. This is a solo competition. Typing on someone else's behalf is not allowed and may lead to disqualification.",
  },
  {
    question: "Can I see the results immediately?",
    answer:
      "No. Final results are announced within 1-2 weeks after the competition, to allow for the verification process of top contestants. All participants will be notified via email when verified rankings are published.",
  },
  {
    question: "What if I have a problem during the competition?",
    answer:
      "Make sure your internet connection is stable and that you're using a desktop browser. If issues persist, contact us at [ktm@ieee.org](mailto:ktm@ieee.org) with details about the issue.",
  },
  {
    question: "Can I promote the event at my university or local IEEE group?",
    answer:
      "Absolutely! IEEE Student Branches, Sections, and Subsections are encouraged to promote the event. It's a great way to foster community engagement and highlight IEEE activities. You can also join our team as an ambassador for the event, stay tuned for the Call for Ambassadors!",
  },
  {
    question: "Is this just for fun or does it help professionally?",
    answer:
      "Both! Besides being fun and competitive, it enhances typing speed and accuracy, valuable skills for engineers, developers, researchers, and anyone who works with a keyboard!",
  },
];
