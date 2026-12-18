export type NavIcon =
  | "dashboard"
  | "employees"
  | "tasks"
  | "projects"
  | "workload"
  | "distribution"
  | "bottlenecks"
  | "intelligence"
  | "reports"
  | "notifications"
  | "settings"
  | "billing"
  | "me";

export interface NavItem {
  label: string;
  href: string;
  icon: NavIcon;
  locked?: boolean;
  badge?: number;
}

export interface NavSection {
  title?: string;
  items: NavItem[];
}
