import SlimSelect from "slim-select";
import {
  REGIONS,
  SECTIONS,
  type RegionCode,
} from "../constants/sections-by-geocode";

export const USER_STATUS_LABELS: Record<string, string> = {
  AC: "Active",
  NA: "Not Active",
  AR: "Arrears",
  APL: "Applicant",
};

/** Filter value for users with no status set. */
export const NO_STATUS_FILTER = "none";

export type DashboardUsersFilterValues = {
  regionFilter: RegionCode | "";
  sectionFilter: string;
  statusFilter: string;
};

let regionSelect: SlimSelect | undefined;
let sectionSelect: SlimSelect | undefined;
let statusSelect: SlimSelect | undefined;
let changeCallback: ((values: DashboardUsersFilterValues) => void) | undefined;
let suppressChange = false;

function getPageElement(): HTMLElement | null {
  return document.querySelector(".page.pageDashboard");
}

function getSelectedRegionFilter(): RegionCode | "" {
  return (regionSelect?.getSelected()[0] ?? "") as RegionCode | "";
}

function getSelectedSectionFilter(): string {
  return sectionSelect?.getSelected()[0] ?? "";
}

function getSelectedStatusFilter(): string {
  return statusSelect?.getSelected()[0] ?? "";
}

function withSuppressedChanges(fn: () => void): void {
  suppressChange = true;
  try {
    fn();
  } finally {
    queueMicrotask(() => {
      suppressChange = false;
    });
  }
}

export function initDashboardUsersFilters(
  onChange: (values: DashboardUsersFilterValues) => void,
): void {
  changeCallback = onChange;
  const page = getPageElement();
  if (page === null) return;

  regionSelect?.destroy();
  sectionSelect?.destroy();
  statusSelect?.destroy();

  const regionElement = page.querySelector(
    ".usersRegionFilter",
  ) as HTMLElement | null;
  const sectionElement = page.querySelector(
    ".usersSectionFilter",
  ) as HTMLElement | null;
  const statusElement = page.querySelector(
    ".usersStatusFilter",
  ) as HTMLElement | null;
  if (
    regionElement === null ||
    sectionElement === null ||
    statusElement === null
  ) {
    return;
  }

  regionSelect = new SlimSelect({
    select: regionElement,
    data: [
      { text: "All regions", value: "", placeholder: true },
      ...REGIONS.map((region) => ({
        text: region.name,
        value: region.code,
        filter: region.name,
      })),
    ],
    settings: {
      showSearch: true,
      placeholderText: "All regions",
      allowDeselect: true,
      contentLocation: page,
    },
    events: {
      afterChange: () => {
        if (suppressChange) return;

        const regionFilter = getSelectedRegionFilter();
        if (regionFilter !== "") {
          withSuppressedChanges(() => {
            sectionSelect?.setSelected("");
          });
          changeCallback?.({
            regionFilter,
            sectionFilter: "",
            statusFilter: getSelectedStatusFilter(),
          });
          return;
        }

        changeCallback?.({
          regionFilter: "",
          sectionFilter: getSelectedSectionFilter(),
          statusFilter: getSelectedStatusFilter(),
        });
      },
    },
  });

  sectionSelect = new SlimSelect({
    select: sectionElement,
    data: [
      { text: "All sections", value: "", placeholder: true },
      ...SECTIONS.map((section) => ({
        text: section.name,
        value: section.geocode,
        filter: `${section.name} ${section.geocode}`,
      })),
    ],
    settings: {
      showSearch: true,
      placeholderText: "All sections",
      allowDeselect: true,
      contentLocation: page,
    },
    events: {
      afterChange: () => {
        if (suppressChange) return;

        const sectionFilter = getSelectedSectionFilter();
        if (sectionFilter !== "") {
          withSuppressedChanges(() => {
            regionSelect?.setSelected("");
          });
          changeCallback?.({
            regionFilter: "",
            sectionFilter,
            statusFilter: getSelectedStatusFilter(),
          });
          return;
        }

        changeCallback?.({
          regionFilter: getSelectedRegionFilter(),
          sectionFilter: "",
          statusFilter: getSelectedStatusFilter(),
        });
      },
    },
  });

  statusSelect = new SlimSelect({
    select: statusElement,
    data: [
      { text: "All statuses", value: "", placeholder: true },
      ...Object.entries(USER_STATUS_LABELS).map(([code, label]) => ({
        text: label,
        value: code,
      })),
      { text: "No Status", value: NO_STATUS_FILTER },
    ],
    settings: {
      showSearch: false,
      placeholderText: "All statuses",
      allowDeselect: true,
      contentLocation: page,
    },
    events: {
      afterChange: () => {
        if (suppressChange) return;
        changeCallback?.({
          regionFilter: getSelectedRegionFilter(),
          sectionFilter: getSelectedSectionFilter(),
          statusFilter: getSelectedStatusFilter(),
        });
      },
    },
  });
}

export function destroyDashboardUsersFilters(): void {
  regionSelect?.destroy();
  sectionSelect?.destroy();
  statusSelect?.destroy();
  regionSelect = undefined;
  sectionSelect = undefined;
  statusSelect = undefined;
  changeCallback = undefined;
}
