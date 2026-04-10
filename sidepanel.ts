interface CurrentEvent {
  id: number;
  name: string;
  end_date: string;
  activity: string | null;
}

interface PrayerTime {
  fajr_time: string | null;
  dhuhr_time: string | null;
  asr_time: string | null;
  maghrib_time: string | null;
  isha_time: string | null;
}

interface NextPrayer {
  name: string;
  time: string;
  prayerDate: Date;
}

let currentEvent: CurrentEvent | null = null;
let nextPrayer: NextPrayer | null = null;
let todayPrayersCache: PrayerTime | null = null;
let tomorrowPrayersCache: PrayerTime | null = null;
const isCompactMode = new URLSearchParams(window.location.search).get("compact") === "1";

const SIDEPANEL_CACHE_KEY = "wiseTimeSidepanelCache";

interface SidepanelCache {
  currentEvent: CurrentEvent | null;
  todayPrayers: PrayerTime | null;
  tomorrowPrayers: PrayerTime | null;
  updatedAt: number;
}

function formatDateForBackend(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function formatHms(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const hours = Math.floor(s / 3600);
  const minutes = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function timeToMinutes(timeStr: string | null): number | null {
  if (!timeStr) return null;
  const [h, m] = timeStr.split(":");
  const hh = Number(h);
  const mm = Number(m);
  if (Number.isNaN(hh) || Number.isNaN(mm)) return null;
  return hh * 60 + mm;
}

function findNextPrayer(today: PrayerTime, tomorrow: PrayerTime | null): NextPrayer | null {
  const now = new Date();
  const currentMinutes = now.getHours() * 60 + now.getMinutes();
  const rows = [
    { name: "Fajr", time: today.fajr_time, tomorrow: false },
    { name: "Dhuhr", time: today.dhuhr_time, tomorrow: false },
    { name: "Asr", time: today.asr_time, tomorrow: false },
    { name: "Maghrib", time: today.maghrib_time, tomorrow: false },
    { name: "Isha", time: today.isha_time, tomorrow: false },
    ...(tomorrow
      ? [
          { name: "Fajr", time: tomorrow.fajr_time, tomorrow: true },
          { name: "Dhuhr", time: tomorrow.dhuhr_time, tomorrow: true },
          { name: "Asr", time: tomorrow.asr_time, tomorrow: true },
          { name: "Maghrib", time: tomorrow.maghrib_time, tomorrow: true },
          { name: "Isha", time: tomorrow.isha_time, tomorrow: true },
        ]
      : []),
  ];

  let best: NextPrayer | null = null;
  let minMinutes = Infinity;

  for (const row of rows) {
    if (!row.time) continue;
    const mins = timeToMinutes(row.time);
    if (mins === null) continue;
    const delta = row.tomorrow ? mins + 1440 - currentMinutes : mins - currentMinutes;
    if (delta < 0 || delta >= minMinutes) continue;
    const when = new Date();
    if (row.tomorrow) when.setDate(when.getDate() + 1);
    const [h, m] = row.time.split(":");
    when.setHours(Number(h) || 0, Number(m) || 0, 0, 0);
    best = { name: row.name, time: row.time, prayerDate: when };
    minMinutes = delta;
  }

  return best;
}

function sendMessage<T = unknown>(message: Record<string, unknown>): Promise<T> {
  return new Promise((resolve, reject) => {
    chrome.runtime.sendMessage(message, (response) => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
        return;
      }
      resolve(response as T);
    });
  });
}

async function fetchCurrentEvent() {
  const response = await sendMessage<{ success: boolean; data: CurrentEvent | null }>(
    { action: "fetchCurrentEvent" }
  );
  currentEvent = response?.success ? response.data : null;
}

async function fetchPrayerTimes() {
  const today = formatDateForBackend(new Date());
  const tomorrowDate = new Date();
  tomorrowDate.setDate(tomorrowDate.getDate() + 1);
  const tomorrow = formatDateForBackend(tomorrowDate);

  const response = await sendMessage<{
    success: boolean;
    data?: { today: PrayerTime | null; tomorrow: PrayerTime | null };
  }>({ action: "fetchPrayerTimesForContent", today, tomorrow });

  if (!response?.success || !response.data?.today) {
    todayPrayersCache = null;
    tomorrowPrayersCache = null;
    nextPrayer = null;
    return;
  }
  todayPrayersCache = response.data.today;
  tomorrowPrayersCache = response.data.tomorrow ?? null;
  nextPrayer = findNextPrayer(todayPrayersCache, tomorrowPrayersCache);
}

async function loadCachedSnapshot() {
  try {
    const result = await chrome.storage.session.get(SIDEPANEL_CACHE_KEY);
    const cache = result[SIDEPANEL_CACHE_KEY] as SidepanelCache | undefined;
    if (!cache) return;
    currentEvent = cache.currentEvent ?? null;
    todayPrayersCache = cache.todayPrayers ?? null;
    tomorrowPrayersCache = cache.tomorrowPrayers ?? null;
    if (todayPrayersCache) {
      nextPrayer = findNextPrayer(todayPrayersCache, tomorrowPrayersCache);
    }
  } catch {
    // Ignore cache read errors.
  }
}

async function saveCachedSnapshot() {
  const payload: SidepanelCache = {
    currentEvent,
    todayPrayers: todayPrayersCache,
    tomorrowPrayers: tomorrowPrayersCache,
    updatedAt: Date.now(),
  };
  await chrome.storage.session.set({ [SIDEPANEL_CACHE_KEY]: payload });
}

function render() {
  const eventName = document.getElementById("event-name") as HTMLElement;
  const eventTimer = document.getElementById("event-timer") as HTMLElement;
  const eventMeta = document.getElementById("event-meta") as HTMLElement;
  const prayerLine = document.getElementById("prayer-line") as HTMLElement;
  const prayerMeta = document.getElementById("prayer-meta") as HTMLElement;

  if (!currentEvent) {
    eventName.textContent = "No active event";
    eventTimer.textContent = "00:00:00";
    eventTimer.className = "value";
    eventMeta.textContent = "No event currently running.";
  } else {
    const secondsLeft = Math.max(
      0,
      Math.floor((new Date(currentEvent.end_date).getTime() - Date.now()) / 1000)
    );
    eventName.textContent = currentEvent.name;
    eventTimer.textContent = formatHms(secondsLeft);
    eventTimer.className = `value ${secondsLeft < 300 ? "danger" : secondsLeft < 900 ? "warning" : "ok"}`;
    eventMeta.textContent = currentEvent.activity
      ? `Activity: ${currentEvent.activity}`
      : "No activity linked";
  }

  if (!nextPrayer) {
    prayerLine.textContent = "-";
    prayerMeta.textContent = "Prayer times unavailable.";
  } else {
    const sec = Math.max(0, Math.floor((nextPrayer.prayerDate.getTime() - Date.now()) / 1000));
    prayerLine.textContent = `${nextPrayer.name} - ${nextPrayer.time}`;
    prayerMeta.textContent = `In ${formatHms(sec)}`;
  }
}

async function refreshAll() {
  await Promise.allSettled([fetchCurrentEvent(), fetchPrayerTimes()]);
  await saveCachedSnapshot().catch(() => {});
  render();
}

chrome.runtime.onMessage.addListener((request) => {
  if (request.action === "wiseTimeEventUpdated") {
    void refreshAll();
  }
  if (request.action === "wiseTimeCompletionNoteSubmitted") {
    void refreshAll();
  }
  return false;
});

void loadCachedSnapshot().then(() => render());
void refreshAll();
if (isCompactMode) {
  document.body.classList.add("compact");
}
setInterval(render, 1000);
setInterval(() => void refreshAll(), 10000);
