const datedHeadingPattern = /^#{2,3}\s+\[?(\d{4}-\d{2}-\d{2})\]?[^\r\n]*$/gm;
const literalPowerShellNewline = `${String.fromCharCode(96)}r${String.fromCharCode(96)}n`;

export function containsLiteralPowerShellNewline(value) {
  return value.includes(literalPowerShellNewline);
}

function isValidIsoDate(value) {
  const timestamp = Date.parse(`${value}T00:00:00.000Z`);
  return Number.isFinite(timestamp) && new Date(timestamp).toISOString().slice(0, 10) === value;
}

export function findLatestDatedEntry(log) {
  const headings = [...log.matchAll(datedHeadingPattern)].map((match) => ({
    date: match[1],
    start: match.index,
    heading: match[0],
  })).filter((heading) => isValidIsoDate(heading.date));
  if (!headings.length) return null;

  const latestDate = headings.reduce((latest, heading) => heading.date > latest ? heading.date : latest, headings[0].date);
  const latest = headings.find((heading) => heading.date === latestDate);
  const nextHeading = headings.find((heading) => heading.start > latest.start);
  const end = nextHeading?.start ?? log.length;
  return { ...latest, end, content: log.slice(latest.start, end) };
}
