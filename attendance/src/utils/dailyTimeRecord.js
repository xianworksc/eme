/* Helpers for the monthly daily time record (AM / Afternoon / PM punches). */

/** "8:02 AM" from "08:02:00" / "8:02 AM"; "" when empty. */
export const formatPunch = (value) => {
  if (!value) return "";
  const match = String(value).trim().match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)?$/i);
  if (!match) return String(value);
  let hour = Number(match[1]);
  let meridiem = match[3]?.toUpperCase();
  if (!meridiem) {
    meridiem = hour >= 12 ? "PM" : "AM";
    hour = hour % 12 || 12;
  }
  return `${hour}:${match[2]} ${meridiem}`;
};

/** The AM, afternoon and PM (evening) in/out punches of one attendance record. */
export const punchColumnsOf = (record) => [
  [record?.amTimeIn, record?.amTimeOut || record?.noonTimeOut],
  [record?.pmTimeIn || record?.noonTimeIn, record?.pmTimeOut],
  [record?.eveningTimeIn, record?.eveningTimeOut]
].map(([timeIn, timeOut]) => ({ in: formatPunch(timeIn), out: formatPunch(timeOut) }));
