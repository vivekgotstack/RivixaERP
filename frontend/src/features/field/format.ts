// Report dates are India business dates. Never reinterpret them in the device timezone.
export function dayLabel(day: string, options: Intl.DateTimeFormatOptions) {
  return new Date(day).toLocaleDateString("en-IN", { ...options, timeZone: "UTC" });
}

// Use UTC for calendar arithmetic so moving a day never depends on the local clock.
export function shiftDay(day: string, offset: number) {
  const date = new Date(day);
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}

// Visit times already belong to the field team. Only change the display format.
export function timeLabel(value: string) {
  const [hour, minute] = value.split(":");
  return `${Number(hour) % 12 || 12}:${minute} ${Number(hour) < 12 ? "am" : "pm"}`;
}

export function initials(name: string) {
  return name.replace(/^Dr\. /, "").split(" ").slice(0, 2).map(word => word[0]).join("");
}
