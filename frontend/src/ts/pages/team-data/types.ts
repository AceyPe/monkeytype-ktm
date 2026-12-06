export type TeamMember = {
  name: string;
  title: string;
  imagePath: string;
  linkedin: string;
  region?: string;
  section?: string;
};

export type TeamSection = {
  title: string;
  items: TeamMember[];
  /** Render members as text-only cards (no image). */
  compact?: boolean;
};

export type TeamData = {
  [year: string]: TeamSection[];
};
