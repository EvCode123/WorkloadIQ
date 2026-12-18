"use client";
import { useEffect, useState } from "react";
import Link from "@/components/workspace";
import { useAppRouter as useRouter } from "@/components/workspace";
import { UserPlus } from "lucide-react";
import { Button, buttonClasses } from "@/components/ui/button";
import { EmployeeFormModal } from "@/components/forms/employee-form";
import { Tooltip } from "@/components/ui/tooltip";

export function AddEmployeeButton(props: {
  departments: { id: string; name: string }[];
  skills: { id: string; name: string }[];
  defaultWeeklyHours: number;
  seatInfo: string;
  autoOpen?: boolean;
  atLimit?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const router = useRouter();
  useEffect(() => {
    if (props.autoOpen && !props.atLimit) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setOpen(true);
      router.replace("/employees", { scroll: false });
    }
  }, [props.autoOpen, props.atLimit, router]);

  if (props.atLimit) {
    return (
      <Tooltip content="You've reached your plan's active employee limit. Upgrade or mark someone inactive.">
        <Link href="/billing" className={buttonClasses("primary")}>
          <UserPlus className="h-4 w-4" /> Upgrade to add more
        </Link>
      </Tooltip>
    );
  }
  return (
    <>
      <Button onClick={() => setOpen(true)} data-tour="add-employee">
        <UserPlus className="h-4 w-4" /> Add employee
      </Button>
      {open && <EmployeeFormModal open onClose={() => setOpen(false)} departments={props.departments} skills={props.skills} defaultWeeklyHours={props.defaultWeeklyHours} seatInfo={props.seatInfo} />}
    </>
  );
}
