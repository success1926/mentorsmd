// The mentor agreement, accepted at mentor signup and again whenever a
// mentor publishes or saves a package. Change the date in the version
// (and the wording) when the agreement changes; the version each mentor
// accepted is stored with the date they accepted it.
export const MENTOR_AGREEMENT_VERSION = "2026-12-29";

export const MENTOR_AGREEMENT_POINTS = [
  "I give feedback and guidance. I never write essays, statements or applications for students, and I never take tests for them.",
  "I keep all calls, messages, writing, planning, files and payments on MentorsMD. I never share or ask for personal contact info, and I don't use Google Docs, Google Sheets, Word, Zoom or anything else outside MentorsMD to work with a student.",
  "If I go outside MentorsMD, I forfeit my payment for that student's package. If it happens more than once, I'm removed from MentorsMD.",
  "I never ask for or accept passwords or login details (AMCAS, AACOMAS, TMDSAS, email or anything else).",
  "I deliver what my package describes in a reasonable time, show up to booked calls, and reply to messages within 24 hours.",
  "I follow the Community Guidelines and treat every student with respect.",
];

export function acceptedAgreement(value: unknown): boolean {
  return value === true || value === MENTOR_AGREEMENT_VERSION;
}
