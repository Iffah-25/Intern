"use client";

import React from "react";
import { ErrorState } from "@/components/ui/States";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="py-12">
      <ErrorState
        title="Something went wrong while rendering this view"
        description={
          error.message ||
          "Your workspace data remains safely persisted. Try reloading this view."
        }
        onRetry={reset}
      />
    </div>
  );
}
