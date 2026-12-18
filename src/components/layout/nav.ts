export type NavIcon =
  | "dashboard"
  | "mywork"
  | "employees"
  | "tasks"
  | "projects"
  | "workload"
  | "capacity"
  | "distribution"
  | "bottlenecks"
  | "intelligence"
  | "reports"
  | "notifications"
  | "settings"
  | "billing"
  | "me"
  | "help";

export interface NavItem {
  label: string;
  href: string;
  icon: NavIcon;
  locked?: boolean;
  /** Short tag shown next to the label, e.g. "Beta". */
  tag?: string;
  badge?: number;
}

export interface NavSection {
  title?: string;
  items: NavItem[];
}
