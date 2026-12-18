"use client";
import { AlertTriangle, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

export default function AppError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <Card className="mx-auto mt-10 max-w-lg p-8 text-center">
      <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-st-over-soft">
        <AlertTriangle className="h-5 w-5 text-st-over" />
      </div>
      <h2 className="text-lg font-semibold">This page couldn&apos;t load</h2>
      <p className="mt-1 text-sm text-muted">
        Something went wrong while loading your data. Your data is safe — please try again. If it keeps happening, check your connection or contact support.
      </p>
      <Button className="mt-5" onClick={reset}>
        <RotateCcw className="h-4 w-4" /> Try again
      </Button>
    </Card>
  );
}
