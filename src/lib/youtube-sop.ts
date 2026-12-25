export type ScheduleOption = { value: string; label: string };

type PublicationSlot = { scheduled_at: string | null; status: string };

function dateParts(date: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone, year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(date);
  const get = (type: string) => Number(parts.find((part) => part.type === type)?.value);
  return { year: get("year"), month: get("month"), day: get("day") };
}

function addDays(dateKey: string, days: number) {
  const [year, month, day] = dateKey.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + days));
  return [date.getUTCFullYear(), String(date.getUTCMonth() + 1).padStart(2, "0"), String(date.getUTCDate()).padStart(2, "0")].join("-");
}

function keyOf(date: Date, timeZone: string) {
  const p = dateParts(date, timeZone);
  return `${p.year}-${String(p.month).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`;
}

function zonedTimeToUtc(dateKey: string, hour: number, minute: number, timeZone: string) {
  const [year, month, day] = dateKey.split("-").map(Number);
  const target = Date.UTC(year, month - 1, day, hour, minute);
  let guess = target;
  for (let i = 0; i < 4; i += 1) {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone, year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", hourCycle: "h23",
    }).formatToParts(new Date(guess));
    const get = (type: string) => Number(parts.find((part) => part.type === type)?.value);
    const represented = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"));
    guess += target - represented;
  }
  return new Date(guess);
}

export function getVideoTheme(title: string) {
  const value = title.toLowerCase();
  if (/rain|storm|drizzle|thunder|shower/.test(value)) return "rain";
  if (/ocean|sea|wave|shore|beach|coast/.test(value)) return "ocean";
  if (/forest|woods|pine|nature|river|mountain|waterfall/.test(value)) return "nature";
  if (/fireplace|fire|cabin|winter|snow|holiday/.test(value)) return "cozy";
  if (/piano|keys|classical/.test(value)) return "piano";
  if (/focus|study|work|concentration/.test(value)) return "focus";
  if (/meditation|mindful|zen|breath/.test(value)) return "meditation";
  return "sleep";
}

export function buildYouTubeDescription(title: string) {
  const theme = getVideoTheme(title);
  const opening: Record<string, string> = {
    rain: "🌧️ Let gentle rainfall and soothing ambient sounds create a peaceful escape from the noise of the day.",
    ocean: "🌊 Drift into a calming coastal atmosphere with soft ambient music inspired by the quiet rhythm of the ocean.",
    nature: "🌲 Find a moment of stillness with peaceful nature ambience and gentle instrumental soundscapes.",
    cozy: "🔥 Settle into a warm, cozy atmosphere with relaxing ambient music made for slow, quiet moments.",
    piano: "🎹 Enjoy a gentle piano-inspired soundscape designed to bring calm, clarity, and a little breathing room.",
    focus: "☁️ Create a calm space for deep focus, studying, reading, or thoughtful work with this unobtrusive ambient soundscape.",
    meditation: "🧘 Slow down, breathe deeply, and make space for a peaceful meditation or mindful reset.",
    sleep: "🌙 Ease into a quieter state of mind with soft ambient music created for rest, relaxation, and peaceful sleep.",
  };
  const useCases: Record<string, string> = {
    focus: "♫ Ideal for studying, reading, working, and staying gently focused.",
    meditation: "♫ A gentle companion for meditation, yoga, breathing exercises, and mindful breaks.",
    piano: "♫ Enjoy while reading, unwinding, journaling, or easing into a restful evening.",
    sleep: "♫ Let it play softly while you relax, nap, or prepare for sleep.",
  };
  const closing = useCases[theme] || "♫ Let the music play in the background while you relax, read, or unwind.";
  return `✨ ${title}\n\n${opening[theme]}\n\n${closing}\n\n☾ If this atmosphere helps you unwind, consider liking the video and subscribing to Stillora Ambient for more peaceful soundscapes.\n\n#AmbientMusic #RelaxingMusic #StilloraAmbient`;
}

export function buildYouTubeTags(title: string) {
  const theme = getVideoTheme(title);
  const common = ["ambient music", "relaxing music", "peaceful music", "calm music", "instrumental music", "background music", "stress relief", "stillora ambient"];
  const themed: Record<string, string[]> = {
    rain: ["rain ambience", "rain sounds", "rainy night", "rain for sleep", "cozy rain ambience", "relaxing rain"],
    ocean: ["ocean ambience", "ocean waves", "sea sounds", "coastal ambience", "ocean relaxation"],
    nature: ["nature ambience", "forest ambience", "nature sounds", "peaceful nature", "forest relaxation"],
    cozy: ["cozy ambience", "fireplace ambience", "winter ambience", "cozy winter sounds", "warm relaxing music"],
    piano: ["relaxing piano", "soft piano music", "peaceful piano", "gentle instrumental piano"],
    focus: ["focus music", "study music", "concentration music", "deep focus", "work music"],
    meditation: ["meditation music", "mindfulness music", "zen music", "yoga music", "breathing relaxation"],
    sleep: ["sleep music", "deep sleep music", "music for sleeping", "relaxing sleep music", "insomnia relief"],
  };
  const words = title.toLowerCase().match(/[a-z0-9]+/g) || [];
  const titleTags = words.length ? [words.join(" ")] : [];
  const result: string[] = [];
  for (const tag of [...titleTags, ...themed[theme], ...common]) {
    if (!result.includes(tag) && (result.join(", ").length + tag.length + (result.length ? 2 : 0)) <= 500) result.push(tag);
  }
  return result.join(", ");
}


export function sanitizeYouTubeTags(input: string | string[]) {
  const source = Array.isArray(input) ? input : String(input || "").split(",");
  const tags: string[] = [];
  const seen = new Set<string>();
  for (const raw of source) {
    let tag = String(raw || "").trim().replace(/\s+/g, " ");
    tag = tag.replace(/^\d{1,3}\s+(?=[a-z])/i, "").replace(/\b(?:redvid\s*io|redvid\.io)\b/gi, "").trim();
    const key = tag.toLocaleLowerCase();
    if (!tag || seen.has(key)) continue;
    if (tags.join(", ").length + tag.length + (tags.length ? 2 : 0) > 500) continue;
    tags.push(tag);
    seen.add(key);
  }
  return tags;
}

export function normalizeDurationInTitle(title: string, durationHours: number) {
  if (!Number.isFinite(durationHours) || durationHours <= 0) return title.trim();
  const hours = Math.round(durationHours * 100) / 100;
  const label = Number.isInteger(hours) ? String(hours) : String(hours).replace(/\.?0+$/, "");
  const replacement = `${label} ${hours === 1 ? "Hour" : "Hours"}`;
  const durationPattern = /\b\d+(?:\.\d+)?\s*(?:hours?|hrs?)\b/i;
  return durationPattern.test(title) ? title.replace(durationPattern, replacement).replace(/\s+/g, " ").trim() : title.trim();
}

export function recommendPlaylistId(title: string, playlists: Array<{ id: string; title: string }>) {
  const theme = getVideoTheme(title);
  const patterns: Record<string, RegExp> = {
    rain: /rainy night/i,
    ocean: /deep sleep|peaceful ambient/i,
    nature: /peaceful ambient|deep sleep/i,
    cozy: /deep sleep|peaceful ambient/i,
    piano: /peaceful ambient/i,
    focus: /focus|meditation/i,
    meditation: /meditation|peaceful ambient/i,
    sleep: /deep sleep/i,
  };
  return playlists.find((playlist) => patterns[theme].test(playlist.title))?.id || playlists.find((playlist) => /peaceful ambient/i.test(playlist.title))?.id || "";
}

export function buildScheduleOptions(createdAt: string, publications: PublicationSlot[], now = new Date()): ScheduleOption[] {
  const WIB = "Asia/Jakarta";
  const ET = "America/New_York";
  const createdDate = keyOf(new Date(createdAt), WIB);
  const earliest = addDays(createdDate, 2);
  const today = keyOf(now, WIB);
  const startDate = earliest > today ? earliest : today;
  const activePublications = publications.filter((item) => item.status !== "cancelled" && item.scheduled_at);
  const reserved = new Set(
    activePublications.map((item) => {
      const date = new Date(item.scheduled_at!);
      return `${keyOf(date, WIB)} ${new Intl.DateTimeFormat("en-GB", { timeZone: WIB, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(date)}`;
    }),
  );
  const dailyCounts = new Map<string, number>();
  for (const item of activePublications) {
    const dateKey = keyOf(new Date(item.scheduled_at!), WIB);
    dailyCounts.set(dateKey, (dailyCounts.get(dateKey) || 0) + 1);
  }
  const options: ScheduleOption[] = [];
  for (let offset = 0; offset < 30 && options.length < 12; offset += 1) {
    const dateKey = addDays(startDate, offset);
    if ((dailyCounts.get(dateKey) || 0) >= 2) continue;
    for (const hour of [6, 9]) {
      const utc = zonedTimeToUtc(dateKey, hour, 0, WIB);
      if (utc.getTime() <= now.getTime()) continue;
      const slotKey = `${dateKey} ${String(hour).padStart(2, "0")}:00`;
      if (reserved.has(slotKey)) continue;
      const et = new Intl.DateTimeFormat("en-US", {
        timeZone: ET, weekday: "short", month: "short", day: "numeric",
        hour: "2-digit", minute: "2-digit", hour12: true, timeZoneName: "short",
      }).format(utc);
      const wib = new Intl.DateTimeFormat("id-ID", {
        timeZone: WIB, weekday: "short", day: "2-digit", month: "short", year: "numeric",
        hour: "2-digit", minute: "2-digit", hourCycle: "h23",
      }).format(utc);
      options.push({ value: utc.toISOString(), label: `${et} ET · ${wib} WIB` });
    }
  }
  return options;
}
