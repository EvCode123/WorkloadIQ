import { z } from "zod";

/** Server-side validation for every write. Never trust client input. */

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Must be ${max} characters or fewer`)
    .transform((v) => (v === "" ? null : v))
    .nullable()
    .optional()
    .transform((v) => v ?? null);

const optionalUuid = z
  .union([z.literal(""), z.null(), z.uuid()])
  .optional()
  .transform((v) => (v ? v : null));

const optionalDate = z
  .union([z.literal(""), z.null(), z.iso.date()])
  .optional()
  .transform((v) => (v ? v : null));

const hexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/, "Choose a valid color");

export const emailSchema = z.string().trim().toLowerCase().pipe(z.email("Enter a valid email address").max(254));
export const passwordSchema = z
  .string()
  .min(8, "Use at least 8 characters")
  .max(72, "Use 72 characters or fewer")
  .regex(/[A-Za-z]/, "Include at least one letter")
  .regex(/[0-9]/, "Include at least one number");

export const signUpSchema = z.object({
  fullName: z.string().trim().min(1, "Enter your name").max(120),
  email: emailSchema,
  password: passwordSchema,
});

export const signInSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, "Enter your password").max(72),
});

export const COMPANY_SIZES = ["1-10", "11-50", "51-200", "201-500", "501-1000", "1000+"] as const;

export const companySchema = z.object({
  name: z.string().trim().min(1, "Enter your company name").max(120),
  companySize: z.enum(COMPANY_SIZES, { message: "Choose a company size" }),
  industry: optionalText(80),
  employeeCount: z.coerce.number().int("Whole numbers only").min(1, "At least 1").max(1_000_000),
  timezone: z.string().trim().min(1).max(64),
});

export const onboardingSchema = companySchema.extend({
  addSelf: z.coerce.boolean(),
  jobTitle: optionalText(120),
  weeklyHours: z.coerce.number().min(0).max(168).default(40),
});

export const employeeSchema = z.object({
  fullName: z.string().trim().min(1, "Enter a name").max(120),
  email: z
    .union([emailSchema, z.literal("")])
    .optional()
    .transform((v) => (v ? v : null)),
  jobTitles: z
    .array(z.string().trim().max(80, "Each title must be 80 characters or fewer"))
    .default([])
    .transform((list) => {
      const out: string[] = [];
      for (const t of list) if (t && !out.some((x) => x.toLowerCase() === t.toLowerCase())) out.push(t);
      return out;
    })
    .pipe(z.array(z.string()).max(5, "Add up to 5 job titles")),
  departmentId: optionalUuid,
  otherDepartmentIds: z.array(z.uuid()).max(20).default([]),
  weeklyHours: z.coerce.number({ message: "Enter weekly hours" }).min(0, "Can't be negative").max(168, "Max 168 hours"),
  status: z.enum(["active", "inactive"]).default("active"),
  skillIds: z.array(z.uuid()).max(50).default([]),
});

export const departmentSchema = z.object({
  name: z.string().trim().min(1, "Enter a department name").max(80),
  color: hexColor.default("#6366f1"),
});

export const skillSchema = z.object({ name: z.string().trim().min(1, "Enter a skill").max(60) });

export const timeOffSchema = z
  .object({
    employeeId: z.uuid(),
    startDate: z.iso.date("Choose a start date"),
    endDate: z.iso.date("Choose an end date"),
    note: optionalText(200),
  })
  .refine((v) => v.endDate >= v.startDate, { message: "End date must be on or after the start date", path: ["endDate"] });

export const PROJECT_STATUSES = ["planning", "active", "on_hold", "completed", "archived"] as const;

export const projectSchema = z
  .object({
    name: z.string().trim().min(1, "Enter a project name").max(120),
    description: optionalText(2000),
    status: z.enum(PROJECT_STATUSES).default("active"),
    departmentId: optionalUuid,
    color: hexColor.default("#4f46e5"),
    startDate: optionalDate,
    dueDate: optionalDate,
  })
  .refine((v) => !v.startDate || !v.dueDate || v.dueDate >= v.startDate, {
    message: "Due date must be after the start date",
    path: ["dueDate"],
  });

export const TASK_STATUSES = ["not_started", "in_progress", "waiting", "completed"] as const;
export const TASK_PRIORITIES = ["low", "medium", "high", "urgent"] as const;

export const taskSchema = z
  .object({
    title: z.string().trim().min(1, "Enter a task name").max(200),
    description: optionalText(5000),
    projectId: optionalUuid,
    status: z.enum(TASK_STATUSES).default("not_started"),
    priority: z.enum(TASK_PRIORITIES).default("medium"),
    estimatedHours: z.coerce.number({ message: "Enter an estimate" }).min(0, "Can't be negative").max(10000),
    actualHours: z
      .union([z.literal(""), z.null(), z.coerce.number().min(0, "Can't be negative").max(10000)])
      .optional()
      .transform((v) => (v === "" || v === undefined ? null : v)),
    progress: z.coerce.number().int().min(0).max(100).default(0),
    startDate: optionalDate,
    dueDate: optionalDate,
    assigneeIds: z.array(z.uuid()).max(20).default([]),
    skillIds: z.array(z.uuid()).max(20).default([]),
  })
  .refine((v) => !v.startDate || !v.dueDate || v.dueDate >= v.startDate, {
    message: "Deadline must be on or after the start date",
    path: ["dueDate"],
  });

/** What employees (non-managers) may change on their own tasks. */
export const taskProgressSchema = z.object({
  status: z.enum(TASK_STATUSES),
  progress: z.coerce.number().int().min(0).max(100),
  actualHours: z
    .union([z.literal(""), z.null(), z.coerce.number().min(0, "Can't be negative").max(10000)])
      .optional()
    .transform((v) => (v === "" || v === undefined ? null : v)),
  waitingOnEmployeeId: optionalUuid,
  waitingReason: optionalText(300),
});

export const commentSchema = z.object({
  taskId: z.uuid(),
  body: z.string().trim().min(1, "Write a comment").max(5000),
});

export const settingsSchema = z
  .object({
    thresholdHealthy: z.coerce.number().int().min(1).max(299),
    thresholdHigh: z.coerce.number().int().min(2).max(299),
    thresholdOverloaded: z.coerce.number().int().min(3).max(300),
    workingDays: z.array(z.coerce.number().int().min(1).max(7)).min(1, "Choose at least one working day").max(7),
    defaultWeeklyHours: z.coerce.number().min(0).max(168),
    deadlineWarningDays: z.coerce.number().int().min(0).max(30),
    maxConcurrentTasks: z.coerce.number().int().min(1).max(100),
    noDeadlineHorizonDays: z.coerce.number().int().min(1).max(90),
  })
  .refine((v) => v.thresholdHealthy < v.thresholdHigh && v.thresholdHigh < v.thresholdOverloaded, {
    message: "Thresholds must increase: Healthy < High < Overloaded",
    path: ["thresholdHigh"],
  });

export const inviteSchema = z.object({
  email: emailSchema,
  role: z.enum(["owner", "admin", "manager", "employee"]),
  employeeId: optionalUuid,
});

export const notificationPrefsSchema = z.object({
  task_assigned: z.boolean(),
  deadline: z.boolean(),
  overdue: z.boolean(),
  task_completed: z.boolean(),
  workload: z.boolean(),
  comment: z.boolean(),
  invitation: z.boolean(),
  email: z.boolean(),
});

/** Convert FormData into a plain object (repeated keys → arrays for keys ending in []). */
export function formToObject(fd: FormData): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of fd.entries()) {
    if (key.startsWith("$ACTION")) continue;
    if (key.endsWith("[]")) {
      const k = key.slice(0, -2);
      out[k] = [...((out[k] as unknown[]) ?? []), value];
    } else {
      out[key] = value;
    }
  }
  return out;
}

/** First validation error message, for compact form feedback. */
export function firstError(error: z.ZodError): string {
  return error.issues[0]?.message ?? "Please check the form and try again.";
}

export function fieldErrors(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = String(issue.path[0] ?? "_");
    if (!out[key]) out[key] = issue.message;
  }
  return out;
}

/** Only allow same-site relative redirects. */
export function safeNext(next: unknown, fallback = "/dashboard"): string {
  if (typeof next !== "string" || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return fallback;
  return next;
}
