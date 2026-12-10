/** What the signed-in user can use in the admin dashboard. */
export type DashboardAccess = "admin" | "miniContestCreator";

let access: DashboardAccess = "admin";

export function set(value: DashboardAccess): void {
  access = value;
}

export function get(): DashboardAccess {
  return access;
}

/** Mini-contest creators only see the mini-contests tab. */
export function isMiniContestCreatorOnly(): boolean {
  return access === "miniContestCreator";
}
