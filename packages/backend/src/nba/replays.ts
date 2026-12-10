/**
 * Automated basketball-video.com NBA full game replay detector.
 * Matches Houston Rockets games against basketball-video.com uploads.
 */

export interface ReplayMatch {
  gameDate: string; // YYYY-MM-DD
  opponentAbbr: string;
  opponentName: string;
  url: string;
}

const MONTH_NAMES = [
  "january", "february", "march", "april", "may", "june",
  "july", "august", "september", "october", "november", "december"
];

function toUsDateSlug(dateStr: string): { month: string; day: number; year: number } {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  // In US local time, game is usually the previous day or same day depending on UTC
  return {
    month: MONTH_NAMES[dt.getUTCMonth()],
    day: dt.getUTCDate(),
    year: dt.getUTCFullYear(),
  };
}

/**
 * Generate candidate URL patterns for basketball-video.com
 */
export function candidateReplayUrls(
  homeSlug: string,
  awaySlug: string,
  dateStr: string
): string[] {
  const [y, m, d] = dateStr.split("-").map(Number);
  const candidates: string[] = [];
  
  // Test both exact game date and previous day (due to US timezone)
  const datesToTest = [
    new Date(Date.UTC(y, m - 1, d)),
    new Date(Date.UTC(y, m - 1, d - 1)),
  ];

  for (const dt of datesToTest) {
    const month = MONTH_NAMES[dt.getUTCMonth()];
    const day = dt.getUTCDate();
    const year = dt.getUTCFullYear();

    const dateSlug = `${month}-${day}-${year}`;

    // Team order variations (away vs home, home vs away)
    const matchOrders = [
      `${awaySlug}-vs-${homeSlug}`,
      `${homeSlug}-vs-${awaySlug}`,
    ];

    for (const match of matchOrders) {
      const base = `https://basketball-video.com/${match}-nba-full-game-replay-${dateSlug}`;
      candidates.push(base);
      candidates.push(`${base}--`);
      candidates.push(`${base}-`);
    }
  }

  return candidates;
}

/**
 * Scrapes basketball-video.com recent season replay archive and returns matched URLs.
 */
export async function scrapeBasketballVideoReplays(): Promise<Map<string, string>> {
  const foundMap = new Map<string, string>();
  const archiveUrls = [
    "https://basketball-video.com/2026-27",
    "https://basketball-video.com/",
  ];

  for (const archiveUrl of archiveUrls) {
    try {
      const res = await fetch(archiveUrl, {
        headers: {
          "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
          Accept: "text/html,application/xhtml+xml",
        },
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) continue;
      const html = await res.text();
      const re = /<a\s+[^>]*href=["'](https:\/\/basketball-video\.com\/[^"']+)["'][^>]*>(.*?)<\/a>/gis;
      let m: RegExpExecArray | null;
      while ((m = re.exec(html)) !== null) {
        const url = m[1];
        const inner = m[2];
        const altMatch = inner.match(/alt=["']([^"']+)["']/i);
        const title = (altMatch ? altMatch[1] : inner.replace(/<[^>]+>/g, "").trim()).toLowerCase();

        if (title.includes("rockets") && title.includes("replay")) {
          // Extract date from title (e.g. "October 24, 2026")
          for (let monthIdx = 0; monthIdx < MONTH_NAMES.length; monthIdx++) {
            const monthName = MONTH_NAMES[monthIdx];
            const dateMatch = new RegExp(`${monthName}\\s+(\\d{1,2}),?\\s+(\\d{4})`, "i").exec(title);
            if (dateMatch) {
              const day = Number(dateMatch[1]);
              const year = Number(dateMatch[2]);
              const isoMonth = String(monthIdx + 1).padStart(2, "0");
              const isoDay = String(day).padStart(2, "0");
              const dateKey = `${year}-${isoMonth}-${isoDay}`;
              foundMap.set(dateKey, url);
            }
          }
        }
      }
    } catch {
      // Ignore network timeout
    }
  }

  return foundMap;
}
