import { SubmissionsConsole } from "@/components/devportal/SubmissionsConsole";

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
