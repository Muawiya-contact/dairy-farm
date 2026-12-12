export type FileType = "CSV" | "XLSX" | "PDF" | "JSON";

const tones: Record<FileType, string> = {
  CSV: "#1f7a6c",
  XLSX: "#1d6f42",
  PDF: "#d93025",
  JSON: "#5b3a73",
};

export function FileTypeBadge({ ext, className = "" }: { ext: FileType; className?: string }) {
  return <svg className={className} width="46" height="54" viewBox="0 0 46 54" role="img" aria-label={`${ext} file`}>
    <path d="M8 1.5h19l17 17V49a3.5 3.5 0 0 1-3.5 3.5h-32A6.5 6.5 0 0 1 2 46V8a6.5 6.5 0 0 1 6-6.5Z" fill="#fff" stroke="#d9dfd4" strokeWidth="2" />
    <path d="M27 2v13a4 4 0 0 0 4 4h13" fill="#f3f2ec" stroke="#d9dfd4" strokeWidth="2" />
    <rect x="0" y="33" width="46" height="15" rx="4" fill={tones[ext]} />
    <text x="23" y="44" textAnchor="middle" fill="#fff" fontFamily="Arial, sans-serif" fontSize={ext === "XLSX" ? 8.5 : 10} fontWeight="700">{ext}</text>
  </svg>;
}
