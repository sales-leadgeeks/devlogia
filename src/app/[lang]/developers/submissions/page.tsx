import type { Metadata } from "next";
import { SubmissionsConsole } from "@/components/devportal/SubmissionsConsole";

export const metadata: Metadata = { title: "Submit a plugin", description: "Send a plugin for the catalogue." };

export default function SubmissionsPage() {
  return (
    <div className="space-y-6">
      <header className="space-y-2">
        <h1 className="text-3xl font-semibold tracking-tight">Submit a plugin</h1>
        <p className="text-sm text-muted-foreground">An administrator of this site looks at it. Approved plugins appear in the catalogue.</p>
      </header>
      <SubmissionsConsole />
    </div>
  );
}
