/**
 * The welcome tour and the step-by-step guides on the Help page.
 * Steps point at elements marked with data-tour="…" (or an input id). A step
 * whose element isn't on screen (e.g. the sidebar on a phone) is shown as a
 * plain card in the middle of the screen instead.
 */
export type Role = "owner" | "admin" | "manager" | "employee";

export interface TourStep {
  /** CSS selector of the element to highlight. Omit for a centered card. */
  target?: string;
  title: string;
  body: string;
  /** Open this page first (workspace-relative, e.g. "/tasks"). */
  path?: string;
  /**
   * How the step moves on: "next" (button, default), "click" (when the person
   * clicks the highlighted element), or a page pattern to wait for.
   */
  advance?: "next" | "click" | { path: RegExp; hint: string };
}

export interface Guide {
  id: string;
  title: string;
  summary: string;
  roles: Role[];
  steps: TourStep[];
}

const t = (key: string) => `[data-tour="${key}"]`;
const MANAGERS: Role[] = ["owner", "admin", "manager"];
const ADMINS: Role[] = ["owner", "admin"];

/** The welcome tour: one stop per part of the screen. At most 20 steps. */
export function welcomeTour(role: Role): TourStep[] {
  const manager = role !== "employee";
  const steps: (TourStep | false)[] = [
    {
      title: "Welcome to WorkloadIQ 👋",
      body: "This quick tour shows you where everything is. It takes about a minute, and you can leave at any time. You can take it again from Help.",
    },
    { target: t("workspace"), title: "Your workspace", body: "This is your company's workspace. If you belong to more than one (or a demo), switch between them here." },
    manager && { target: t("nav-dashboard"), title: "Dashboard", body: "Your overview: who's busy, who has room, what's overdue and what needs attention today." },
    { target: t("nav-mywork"), title: "My work", body: "Your own tasks, sorted by urgency with colours. Update progress and mark things done here." },
    manager
      ? { target: t("nav-employees"), title: "Employees", body: "Everyone on your team with their current workload. Add people, set their weekly hours, departments and time off." }
      : { target: t("nav-me"), title: "My workload", body: "How busy you are over the coming weeks, based on your tasks and working hours." },
    { target: t("nav-tasks"), title: "Tasks", body: manager ? "Every task as a list or a board. Create tasks with an estimate and a deadline, and assign them to people." : "The tasks you're assigned to, as a list or a board." },
    { target: t("nav-projects"), title: "Projects", body: "Group related tasks into projects and see how each one is progressing." },
    manager && { target: t("nav-workload"), title: "Workload analysis", body: "Compare workload across people, departments and projects, and see trends over time." },
    manager && { target: t("nav-capacity"), title: "Capacity planner", body: "A week-by-week view of who is free and who is overbooked, including time off." },
    manager && { target: t("nav-distribution"), title: "Smart Distribution", body: "Suggestions for who should take new work, based on free time, skills and deadlines. You always make the final call." },
    manager && { target: t("nav-bottlenecks"), title: "Bottlenecks", body: "Spots where work is piling up: overdue clusters, overloaded teams and tasks waiting on someone." },
    manager && { target: t("nav-intelligence"), title: "Intelligence (beta)", body: "Key insights about your team, calculated from your data. Free while it's under development." },
    manager && { target: t("nav-reports"), title: "Reports", body: "Ready-made reports on workload, completion and deadlines that you can filter and export." },
    { target: t("nav-notifications"), title: "Notifications", body: "Assignments, approaching deadlines and completed work show up here." },
    { target: t("nav-settings"), title: "Settings", body: manager ? "Your profile, team members and invitations, departments and skills, and workload settings." : "Your profile and notification preferences." },
    role === "owner" && { target: t("nav-billing"), title: "Billing", body: "Your plan and usage. Promo codes are entered here too." },
    { target: t("search"), title: "Search", body: "Find any task, project or page quickly. Shortcut: Ctrl + K (⌘ K on a Mac)." },
    { target: t("theme"), title: "Light or dark", body: "Switch between light and dark mode." },
    { target: t("nav-help"), title: "Help", body: "Step-by-step guides for common things, like creating a task. You can restart this tour there too." },
    { title: "You're all set", body: manager ? "A good first step is adding your employees, then creating a few tasks with estimates and deadlines." : "Head to My work to see what's on your plate." },
  ];
  return steps.filter((s): s is TourStep => Boolean(s)).slice(0, 20);
}

/** Step-by-step guides on the Help page. */
export const GUIDES: Guide[] = [
  {
    id: "create-task",
    title: "Create a task",
    summary: "Add a task with an estimate and a deadline, and assign it to someone.",
    roles: MANAGERS,
    steps: [
      { path: "/tasks", target: t("new-task"), title: "Start a new task", body: "Click New task.", advance: "click" },
      { target: "#title", title: "Name the task", body: "Give it a short, clear title, like \u201cPrepare weekly stock report\u201d." },
      { target: "#estimatedHours", title: "How long will it take?", body: "Enter your best estimate in hours. Workload is calculated from this, so a rough guess is much better than nothing." },
      { target: "#dueDate", title: "When is it due?", body: "Add a deadline. The hours are spread over the working days until then." },
      { target: t("task-assignees"), title: "Assign people", body: "Pick one or more people. The % next to each name is how busy they are right now." },
      { target: t("task-suggestions"), title: "Let WorkloadIQ suggest someone", body: "Smart Distribution ranks who has room and the right skills. Click a suggestion to assign them. (Available on Growth and above.)" },
      { target: t("task-save"), title: "Save it", body: "Click Create task. It now counts toward everyone's workload, and the people you assigned are notified." },
    ],
  },
  {
    id: "add-employee",
    title: "Add an employee and invite them",
    summary: "Add someone to your team, then send them an invitation so they get their own login.",
    roles: ADMINS,
    steps: [
      { path: "/employees", target: t("add-employee"), title: "Add a person", body: "Click Add employee.", advance: "click" },
      { target: "#fullName", title: "Their name", body: "Enter the person's full name." },
      { target: "#email", title: "Their email", body: "Add their email if you want to invite them. It's used to link their login to this profile." },
      { target: "#weeklyHours", title: "Weekly working hours", body: "How many hours a week they're available. Part-time people get a lower number, and their workload % is measured against it." },
      { target: t("employee-save"), title: "Save", body: "Click Add employee." },
      {
        path: "/employees",
        target: t("team-table"),
        title: "Open their profile",
        body: "Click the person's name to open their profile.",
        advance: { path: /^\/employees\/[0-9a-f-]{36}$/, hint: "Click a name in the list to continue" },
      },
      { target: t("invite"), title: "Invite them", body: "Click Invite to workspace. Their email and the Employee role are filled in, and you get a link to send them. They'll see their own tasks under My work." },
    ],
  },
  {
    id: "time-off",
    title: "Record time off",
    summary: "Add vacation or leave so nobody gets planned work while they're away.",
    roles: MANAGERS,
    steps: [
      {
        path: "/employees",
        target: t("team-table"),
        title: "Pick the person",
        body: "Click the name of the person who'll be away.",
        advance: { path: /^\/employees\/[0-9a-f-]{36}$/, hint: "Click a name in the list to continue" },
      },
      { target: t("add-time-off"), title: "Add time off", body: "Scroll to Availability and click Add time off.", advance: "click" },
      { target: "#startDate", title: "Choose the dates", body: "Set the first and last day they're away, and add a note if you like (for example \u201cVacation\u201d)." },
      { target: t("time-off-save"), title: "Save", body: "Click Save. Their capacity drops to zero on those days, and their work is spread over the days they're in." },
    ],
  },
  {
    id: "update-progress",
    title: "Update progress on your tasks",
    summary: "Show how far along you are and mark tasks as done.",
    roles: ["owner", "admin", "manager", "employee"],
    steps: [
      { path: "/my-work", target: t("urgency-legend"), title: "Your tasks by urgency", body: "Tasks are grouped and coloured by urgency: red means act now, green means plenty of time." },
      { target: t("task-card"), title: "A task", body: "Each card shows the deadline, priority, and how many hours a day you need to finish on time." },
      { target: t("progress-buttons"), title: "Set your progress", body: "Tap 25%, 50% or 75% as you go. The marker on the bar shows where you should be by now." },
      { target: t("task-status"), title: "Change the status", body: "Set In progress or Waiting (for example, if you're waiting on someone else)." },
      { target: t("mark-done"), title: "Finish it", body: "Click Mark done when it's complete. It moves to the Done tab and stops counting toward your workload." },
    ],
  },
  {
    id: "smart-distribution",
    title: "Use Smart Distribution",
    summary: "Let WorkloadIQ suggest who should take new work, and spot work that could be moved to someone with more room.",
    roles: MANAGERS,
    steps: [
      {
        path: "/distribution",
        title: "What Smart Distribution does",
        body: "It looks at everyone's free time before a deadline, their skills, department and current workload, then suggests who could take the work. It never assigns or moves anything on its own: you always decide. (Available on the Growth and Business plans.)",
      },
      { target: t("dist-busy"), title: "Who's at capacity", body: "People at or near their limit this week. Avoid giving them more work, or consider moving some of theirs." },
      { target: t("dist-available"), title: "Who has room", body: "People with spare hours this week, and how many hours they have free." },
      { target: t("new-task"), title: "Get suggestions for a new task", body: "Click New task with suggestions.", advance: "click" },
      { target: "#title", title: "Describe the work", body: "Add a name, an estimate in hours and a deadline. The better the estimate and deadline, the better the suggestions. Adding required skills helps too." },
      { target: t("suggest-button"), title: "Ask for suggestions", body: "Click Suggest assignees.", advance: "click" },
      {
        target: t("suggestion-list"),
        title: "Read the suggestions",
        body: "People are ranked best fit first. Each card shows their workload now → after taking this task, their free hours, the reasons they fit (green) and anything to watch out for (orange).",
      },
      { target: t("suggestion-assign"), title: "Pick someone", body: "Click Assign on the person you choose. You can pick more than one, or ignore the suggestions and choose anyone under Assigned to." },
      { target: t("task-save"), title: "Save the task", body: "Click Create task. The person is notified and their workload updates straight away." },
      {
        path: "/distribution",
        target: t("dist-rebalance"),
        title: "Rebalance existing work",
        body: "When someone is overloaded, this lists tasks that could move to someone with more room, showing both people's workload before and after. Click Review & move on a suggestion, then Approve move. Talk to the people involved first.",
      },
    ],
  },
  {
    id: "view-as-employee",
    title: "See what an employee sees",
    summary: "Preview the app as one of your employees, or as any employee without anyone's data.",
    roles: MANAGERS,
    steps: [
      {
        target: t("view-as"),
        title: "View as employee",
        body: "This button shows WorkloadIQ the way an employee sees it. It's a preview only: you can look around, but nothing can be changed while you're in it. Click it.",
        advance: "click",
      },
      {
        target: t("view-as-choice"),
        title: "Choose who to view as",
        body: "Pick \u201cA specific person\u201d to see exactly what they see: their own tasks, deadlines and workload. Or pick \u201cAny employee\u201d to see the pages and menus an employee gets without anyone's data, which is handy when showing someone around.",
      },
      {
        target: t("view-as-start"),
        title: "Start employee view",
        body: "Click Start employee view.",
        advance: "click",
      },
      {
        target: t("view-as-banner"),
        title: "You're in employee view",
        body: "This yellow bar stays at the top while you're previewing and says whose view you're seeing. Buttons on the page are switched off, so you can't change anything by accident.",
      },
      {
        target: t("nav-mywork"),
        title: "Their menu",
        body: "Employees get a shorter menu: their own work, their workload, their tasks and projects. Manager pages such as the dashboard and reports aren't there.",
      },
      {
        target: t("view-as-switch"),
        title: "Switch person",
        body: "Use Switch to look at someone else, or to change between a specific person and any employee.",
      },
      {
        target: t("view-as-exit"),
        title: "Go back to your own view",
        body: "When you're done, click Exit employee view.",
        advance: "click",
      },
      {
        title: "Shortcut",
        body: "You can also open an employee's page and click \u201cView as\u201d with their name to jump straight into their view.",
      },
    ],
  },
  {
    id: "invite-co-owner",
    title: "Invite an employee or a co-owner",
    summary: "Give someone a login as an employee, or as a co-owner who can do everything you can, at no extra cost.",
    roles: ["owner"],
    steps: [
      {
        path: "/settings/members",
        target: "#inv-email",
        title: "Who to invite",
        body: "Type the email address they'll sign in with. They'll get a link that works once and expires in 7 days.",
      },
      {
        target: t("invite-role"),
        title: "Employee or co-owner",
        body: "Employees see their own tasks and workload. Co-owners can do everything you can, including billing, members and settings. Managers and administrators sit in between.",
      },
      {
        target: t("invite-role-owner"),
        title: "Co-owners are free",
        body: "Owners don't use a seat, so a co-owner doesn't add to your plan's cost, even if they also take on tasks. A workspace can have up to 5 owners. Click Co-owner to select it.",
        advance: "click",
      },
      {
        target: t("invite-send"),
        title: "Send the invite",
        body: "When you're ready, click Invite co-owner. If email isn't set up, you'll get a link to send them yourself.",
      },
      {
        target: t("members-list"),
        title: "Change roles later",
        body: "Everyone with access is listed here. Use a person's role menu to make them a co-owner or change them back. As the founder, your own owner role can't be changed or removed, and only you can delete the workspace.",
      },
    ],
  },
  {
    id: "who-has-room",
    title: "See who has room for more work",
    summary: "Find people with free time this week and in the weeks ahead.",
    roles: MANAGERS,
    steps: [
      { path: "/employees", target: t("team-table"), title: "Everyone's workload now", body: "The Workload column shows each person's next 7 days. Green has room, blue is healthy, orange is near capacity and red is overloaded. Click a column title to sort." },
      { path: "/capacity", target: t("capacity-grid"), title: "Week by week", body: "The Capacity planner shows each person's workload for the coming weeks. Light cells have room, and \u201cAway\u201d marks time off." },
      { target: t("nav-distribution"), title: "Get a suggestion", body: "When you create a task, Smart Distribution ranks who has the most room and the right skills for it." },
    ],
  },
];

export function guidesFor(role: Role): Guide[] {
  return GUIDES.filter((g) => g.roles.includes(role));
}
