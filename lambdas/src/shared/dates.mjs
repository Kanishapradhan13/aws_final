export const TIME_ZONE = 'Asia/Thimphu';

const formatter = new Intl.DateTimeFormat('en-US', {
  timeZone: TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  hourCycle: 'h23',
});

function parts(date) {
  return Object.fromEntries(formatter.formatToParts(date).map((p) => [p.type, p.value]));
}

/** The calendar date in Thimphu as YYYY-MM-DD. */
export function thimphuDate(date) {
  const { year, month, day } = parts(date);
  return `${year}-${month}-${day}`;
}

/** The hour of the day in Thimphu, 0 to 23. */
export function thimphuHour(date) {
  return Number(parts(date).hour);
}
