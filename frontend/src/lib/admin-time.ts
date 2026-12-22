// SQLite serializes UTC timestamps without an offset.
export function adminDate(value: string) {
  return new Date(/T/.test(value) && !/(?:Z|[+-]\d\d:?\d\d)$/i.test(value) ? value + "Z" : value);
}

export function formatAdminDate(value: string, mode: "date" | "time" | "full" = "full") {
  const date = adminDate(value);
  if (!Number.isFinite(date.getTime())) return "—";
  const options = { timeZone: "Asia/Kolkata" };
  if (mode === "date") return date.toLocaleDateString("en-IN", options);
  const text = mode === "time" ? date.toLocaleTimeString("en-IN", options) : date.toLocaleString("en-IN", options);
  return text + " IST";
}
