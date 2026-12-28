export function looksLikeIeeeMemberId(text: string): boolean {
  const trimmed = text.trim();
  if (trimmed === "") return false;
  return /^\d{5,}$/.test(trimmed);
}

/**
 * The name shown on the public profile and the leaderboards: first and last
 * name, else the account name unless it is an IEEE member id or the uid.
 * Empty when neither is usable. Mirrors getPublicProfileDisplayName in the
 * frontend.
 */
export function getPublicDisplayName(user: {
  uid: string;
  name?: string;
  firstName?: string;
  lastName?: string;
}): string {
  const fullName = [user.firstName, user.lastName]
    .map((part) => part?.trim() ?? "")
    .filter((part) => part !== "")
    .join(" ");
  if (fullName !== "") return fullName;

  const name = user.name?.trim() ?? "";
  if (name === "" || looksLikeIeeeMemberId(name) || name === user.uid.trim()) {
    return "";
  }
  return name;
}

export function isStoredUserEmail(value: string): boolean {
  const trimmed = value.trim();
  if (trimmed === "" || looksLikeIeeeMemberId(trimmed)) return false;
  return trimmed.includes("@");
}

export function getAdminDisplayEmail(user: {
  email?: string;
  uid: string;
}): string | undefined {
  const email = user.email?.trim();
  if (email === undefined || email === "") return undefined;
  if (email === user.uid.trim()) return undefined;
  if (!isStoredUserEmail(email)) return undefined;
  return email;
}
