import Link from "next/link";
import { FileQuestion } from "lucide-react";
import { EmptyState } from "@/components/ui/States";
import { Button } from "@/components/ui/Button";

export default function NotFound() {
  return (
    <div className="py-16">
      <EmptyState
        icon={<FileQuestion className="h-5 w-5" />}
        title="Workspace route not found"
        description="The requested page does not exist in ResearchPilot. Return to the Overview dashboard to continue."
        action={
          <Link href="/">
            <Button variant="primary" size="sm">
              Return to Overview
            </Button>
          </Link>
        }
      />
    </div>
  );
}
