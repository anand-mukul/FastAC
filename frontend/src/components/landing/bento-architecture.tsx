import { ClipboardCheck, FolderTree, KeyRound } from "lucide-react";

const features = [
  {icon:ClipboardCheck, name:"Review before inserting", description:"Check the suggested solution, then copy it or insert it directly in Ace or Monaco."},
  {icon:FolderTree, name:"Work across files", description:"In a VS Code Web lab, review edits by file and download a ZIP of the changed files."},
  {icon:KeyRound, name:"Use your own API key", description:"With AutoPilot, connect OpenAI, Anthropic, Google Gemini, DeepSeek or OpenRouter in the extension."},
];

export function ProductFeatures() {
  return (
    <div className="grid gap-8 md:grid-cols-3 md:gap-12">
      {features.map(({ icon: Icon, name, description }) => (
        <div key={name} className="space-y-2">
          <Icon className="mb-4 size-6 text-primary" aria-hidden="true" />
          <h3 className="text-lg font-semibold tracking-tight">{name}</h3>
          <p className="text-muted-foreground leading-relaxed">{description}</p>
        </div>
      ))}
    </div>
  );
}
