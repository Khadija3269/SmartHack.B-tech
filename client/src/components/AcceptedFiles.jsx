import { ALLOWED_FILE_TYPES, MAX_FILE_BYTES } from "@/lib/validation";

// The one place that spells out which submission files are accepted.
const GROUPS = [
  { title: "Documents", exts: ["pdf", "doc", "docx", "ppt", "pptx", "txt", "md"] },
  { title: "Archives", exts: ["zip"] },
  { title: "Images", exts: ["png", "jpg", "jpeg"] },
];

export function AcceptedFiles({ compact = false }) {
  return (
    <div className="rounded-md border border-blue-200 bg-blue-50 px-3 py-2 text-xs text-[#1f3a68]" data-testid="accepted-files">
      <p className="font-semibold mb-1">
        Accepted submission files <span className="font-normal">(one file, up to {MAX_FILE_BYTES / 1024 / 1024} MB)</span>
      </p>
      <ul className={compact ? "flex flex-wrap gap-x-4 gap-y-0.5" : "space-y-0.5"}>
        {GROUPS.map((g) => (
          <li key={g.title}>
            <span className="font-semibold">{g.title}:</span>{" "}
            {g.exts.map((e) => `.${e}`).join(" ")}
            <span className="text-gray-500"> ({[...new Set(g.exts.map((e) => ALLOWED_FILE_TYPES[e].label))].join(", ")})</span>
          </li>
        ))}
      </ul>
      {!compact && <p className="mt-1 text-gray-600">Anything else (for example .exe, .js, .rar) is rejected. The file's contents are checked too, not just its name.</p>}
    </div>
  );
}
