/**
 * Content script that injects a transparent modal overlay
 * showing the current activity with a reverse timer
 */

interface CurrentEvent {
  id: number;
  name: string;
  description: string | null;
  start_date: string;
  end_date: string;
  color: string;
  activity: string | null;
  completion_note?: string | null;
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
  prayerDate: Date; // Store the actual prayer time as Date for accurate calculation
}

let currentEvent: CurrentEvent | null = null;
let nextPrayer: NextPrayer | null = null;
let modalElement: HTMLDivElement | null = null;
let modalContent: HTMLDivElement | null = null;
let timerInterval: number | null = null;
let prayerInterval: number | null = null;
let isDragging = false;
let dragOffset = { x: 0, y: 0 };
let initialPrayerSeconds: number | null = null; // Store initial time to calculate progress

/**
 * Format time remaining as MM:SS or HH:MM:SS (always shows seconds)
 */
function formatTimeRemaining(seconds: number): string {
  if (seconds <= 0) {
    return "00:00:00";
  }
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const secs = Math.floor(seconds % 60);
  if (hours > 0) {
    return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(
      2,
      "0"
    )}:${String(secs).padStart(2, "0")}`;
  }
  return `${String(minutes).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

/**
 * Format date as YYYY-MM-DD
 */
function formatDateForBackend(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/**
 * Parse time string (HH:MM) to minutes since midnight
 */
function timeToMinutes(timeStr: string | null): number | null {
  if (!timeStr) return null;
  const parts = timeStr.split(":");
  if (parts.length !== 2) return null;
  const hours = Number(parts[0]);
  const minutes = Number(parts[1]);
  if (isNaN(hours) || isNaN(minutes)) return null;
  return hours * 60 + minutes;
}

/**
 * Find the next upcoming prayer
 */
function findNextPrayer(
  todayPrayers: PrayerTime,
  tomorrowPrayers: PrayerTime | null
): NextPrayer | null {
  const now = new Date();
  const currentMinutes = now.getHours() * 60 + now.getMinutes();

  const todayPrayerList = [
    { name: "Fajr", time: todayPrayers.fajr_time, isTomorrow: false },
    { name: "Dhuhr", time: todayPrayers.dhuhr_time, isTomorrow: false },
    { name: "Asr", time: todayPrayers.asr_time, isTomorrow: false },
    { name: "Maghrib", time: todayPrayers.maghrib_time, isTomorrow: false },
    { name: "Isha", time: todayPrayers.isha_time, isTomorrow: false },
  ];

  const tomorrowPrayerList = tomorrowPrayers
    ? [
        { name: "Fajr", time: tomorrowPrayers.fajr_time, isTomorrow: true },
        { name: "Dhuhr", time: tomorrowPrayers.dhuhr_time, isTomorrow: true },
        { name: "Asr", time: tomorrowPrayers.asr_time, isTomorrow: true },
        {
          name: "Maghrib",
          time: tomorrowPrayers.maghrib_time,
          isTomorrow: true,
        },
        { name: "Isha", time: tomorrowPrayers.isha_time, isTomorrow: true },
      ]
    : [];

  const allPrayers = [...todayPrayerList, ...tomorrowPrayerList];

  let nextPrayer: NextPrayer | null = null;
  let minMinutesUntil = Infinity;

  for (const prayer of allPrayers) {
    if (!prayer.time) continue;

    const prayerMinutes = timeToMinutes(prayer.time);
    if (prayerMinutes === null) continue;

    // Calculate minutes until prayer
    let minutesUntil: number;
    if (prayer.isTomorrow) {
      // Tomorrow's prayer: add 24 hours
      minutesUntil = prayerMinutes + 24 * 60 - currentMinutes;
    } else {
      // Today's prayer
      minutesUntil = prayerMinutes - currentMinutes;
      // If it already passed today, skip it (unless it's the last prayer and we don't have tomorrow)
      if (minutesUntil < 0) {
        continue;
      }
    }

    if (minutesUntil >= 0 && minutesUntil < minMinutesUntil) {
      minMinutesUntil = minutesUntil;

      // Create a Date object for the prayer time
      const prayerDate = new Date();
      if (prayer.isTomorrow) {
        prayerDate.setDate(prayerDate.getDate() + 1);
      }
      const [hoursStr, minutesStr] = prayer.time.split(":");
      const hours = Number(hoursStr) || 0;
      const minutes = Number(minutesStr) || 0;
      prayerDate.setHours(hours, minutes, 0, 0);

      nextPrayer = {
        name: prayer.name,
        time: prayer.time,
        prayerDate: prayerDate,
      };
    }
  }

  return nextPrayer;
}

/**
 * Calculate seconds remaining until end_date
 */
function getSecondsRemaining(endDate: string): number {
  const end = new Date(endDate);
  const now = new Date();
  const diff = Math.floor((end.getTime() - now.getTime()) / 1000);
  return Math.max(0, diff);
}

/**
 * Update the timer display
 */
function updateTimer() {
  if (!modalElement) return;

  // Update event timer if there's a current event
  if (currentEvent) {
    const secondsRemaining = getSecondsRemaining(currentEvent.end_date);
    const timerElement = modalElement.querySelector(
      ".event-timer"
    ) as HTMLElement;

    if (timerElement) {
      timerElement.textContent = formatTimeRemaining(secondsRemaining);

      // Change color if less than 5 minutes remaining
      if (secondsRemaining < 300) {
        timerElement.style.color = "#ef4444"; // red
      } else if (secondsRemaining < 900) {
        timerElement.style.color = "#f59e0b"; // orange
      } else {
        timerElement.style.color = "#22c55e"; // green
      }
    }

    // Hide modal if time is up (or slightly past)
    if (secondsRemaining <= 0) {
      hideModal();
    }
  }

  // Update prayer time display (will be called every second by prayerInterval)
  updatePrayerDisplay();
}

/**
 * Format time remaining as "Xm Ys" (minutes and seconds)
 */
function formatPrayerTimeRemaining(seconds: number): string {
  if (seconds <= 0) {
    return "0m 0s";
  }
  const minutes = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${minutes}m ${secs}s`;
}

/**
 * Update prayer time display
 */
function updatePrayerDisplay() {
  if (!modalElement || !nextPrayer) return;

  const prayerElement = modalElement.querySelector(
    ".prayer-info"
  ) as HTMLElement;

  if (!prayerElement) return;

  const now = new Date();
  const secondsUntil = Math.floor(
    (nextPrayer.prayerDate.getTime() - now.getTime()) / 1000
  );

  if (secondsUntil <= 0) {
    // Prayer time passed, refresh
    initialPrayerSeconds = null;
    fetchPrayerTimes();
    return;
  }

  // Store initial time on first update
  if (initialPrayerSeconds === null) {
    initialPrayerSeconds = secondsUntil;
  }

  // Format as "Xm Ys" (e.g., "5m 30s")
  const timeStr = formatPrayerTimeRemaining(secondsUntil);

  prayerElement.innerHTML = `<span class="prayer-label">${nextPrayer.name}:</span> <span class="prayer-time">${nextPrayer.time}</span> <span class="prayer-countdown">(${timeStr})</span>`;
}

/**
 * Load saved position from storage
 */
async function loadSavedPosition(): Promise<{ top: string; right: string }> {
  try {
    return new Promise<{ top: string; right: string }>((resolve) => {
      chrome.storage.local.get("wiseTimeModalPosition", (result) => {
        if (chrome.runtime.lastError) {
          console.error(
            "Error loading saved position:",
            chrome.runtime.lastError
          );
          resolve({ top: "20px", right: "20px" });
        } else if (
          result.wiseTimeModalPosition &&
          typeof result.wiseTimeModalPosition === "object"
        ) {
          const pos = result.wiseTimeModalPosition as {
            top?: string;
            right?: string;
          };
          if (pos.top && pos.right) {
            resolve({ top: pos.top, right: pos.right });
          } else {
            resolve({ top: "20px", right: "20px" });
          }
        } else {
          resolve({ top: "20px", right: "20px" });
        }
      });
    });
  } catch (error) {
    console.error("Error loading saved position:", error);
    return { top: "20px", right: "20px" };
  }
}

/**
 * Save position to storage
 */
function savePosition(top: string, right: string) {
  try {
    chrome.storage.local.set(
      {
        wiseTimeModalPosition: { top, right },
      },
      () => {
        if (chrome.runtime.lastError) {
          console.error("Error saving position:", chrome.runtime.lastError);
        }
      }
    );
  } catch (error) {
    console.error("Error saving position:", error);
  }
}

/**
 * Create and inject the modal overlay
 */
async function createModal() {
  // Remove existing modal if any
  const existing = document.getElementById("wise-time-overlay");
  if (existing) {
    existing.remove();
  }

  modalElement = document.createElement("div");
  modalElement.id = "wise-time-overlay";
  modalElement.innerHTML = `
    <div class="wise-time-modal" id="wiseTimeModal">
      <div class="wise-time-drag-handle"></div>
      <div class="wise-time-content">
        <div class="event-name" id="eventName">Loading...</div>
        <div class="event-timer" id="eventTimer">--:--</div>
        <div class="prayer-section">
          <div class="prayer-info" id="prayerInfo"></div>
        </div>
      </div>
    </div>
  `;

  document.body.appendChild(modalElement);
  modalContent = modalElement.querySelector(
    ".wise-time-content"
  ) as HTMLDivElement;

  // Load saved position
  const savedPosition = await loadSavedPosition();
  const modal = modalElement.querySelector("#wiseTimeModal") as HTMLElement;
  if (modal) {
    modal.style.top = savedPosition.top;
    modal.style.right = savedPosition.right;
  }

  // Add drag functionality
  setupDrag(modal);
}

/**
 * Setup drag functionality for the modal
 */
function setupDrag(modal: HTMLElement) {
  let startX = 0;
  let startY = 0;
  let initialRight = 0;
  let initialTop = 0;

  const startDrag = (e: MouseEvent) => {
    isDragging = true;
    startX = e.clientX;
    startY = e.clientY;

    const rect = modal.getBoundingClientRect();
    initialRight = window.innerWidth - rect.right;
    initialTop = rect.top;

    modal.style.cursor = "grabbing";
    e.preventDefault();
    e.stopPropagation();
  };

  const onDrag = (e: MouseEvent) => {
    if (!isDragging) return;

    const deltaX = startX - e.clientX;
    const deltaY = e.clientY - startY;

    const newRight = initialRight + deltaX;
    const newTop = initialTop + deltaY;

    // Keep modal within viewport bounds
    const maxRight = window.innerWidth - modal.offsetWidth;
    const maxTop = window.innerHeight - modal.offsetHeight;

    const clampedRight = Math.max(0, Math.min(newRight, maxRight));
    const clampedTop = Math.max(0, Math.min(newTop, maxTop));

    modal.style.right = `${clampedRight}px`;
    modal.style.top = `${clampedTop}px`;
    modal.style.left = "auto";

    savePosition(`${clampedTop}px`, `${clampedRight}px`);
  };

  const stopDrag = () => {
    if (isDragging) {
      isDragging = false;
      modal.style.cursor = "grab";
    }
  };

  // Allow dragging from anywhere on the modal
  modal.addEventListener("mousedown", (e) => {
    // Don't start drag if clicking on links or buttons
    const target = e.target as HTMLElement;
    if (
      target.tagName === "A" ||
      target.tagName === "BUTTON" ||
      target.closest("a, button")
    ) {
      return;
    }
    startDrag(e);
  });

  document.addEventListener("mousemove", onDrag);
  document.addEventListener("mouseup", stopDrag);
  document.addEventListener("mouseleave", stopDrag);
}

/**
 * Show the modal with current event data
 */
function showModal(event: CurrentEvent) {
  currentEvent = event;

  if (!modalElement) {
    createModal();
    return;
  }

  const nameElement = modalElement.querySelector("#eventName") as HTMLElement;
  const timerElement = modalElement.querySelector("#eventTimer") as HTMLElement;

  if (nameElement) {
    nameElement.textContent = event.name;
    nameElement.style.color = "#22c55e"; // green
  }

  if (timerElement) {
    timerElement.className = "event-timer";
    updateTimer();
  }

  // Start timer interval
  if (timerInterval) {
    clearInterval(timerInterval);
  }
  timerInterval = window.setInterval(updateTimer, 1000);
}

/**
 * Show completion note modal when event ends
 */
async function showCompletionModal(event: CurrentEvent) {
  console.log("showCompletionModal called for event:", event.id, event.name);

  // Check if modal already shown for this event (in-memory check) - prevent duplicate modals
  if (completionModalShownForEventId === event.id) {
    console.log("Modal already shown for this event (in memory), skipping");
    return; // Already shown in this session
  }

  // Check storage - if already shown in this browser session, skip
  const storageKey = `completion_modal_${event.id}`;
  chrome.storage.local.get([storageKey], (storageResult) => {
    if (storageResult[storageKey]) {
      console.log("Modal already shown for this event (in storage), skipping");
      return;
    }

    // Mark as shown before displaying
    completionModalShownForEventId = event.id;
    chrome.storage.local.set({ [storageKey]: true }, () => {
      console.log("Marked modal as shown in storage for event:", event.id);
    });

    // Show the modal - backend will handle if note already exists
    console.log("Showing completion modal for event:", event.id);
    showCompletionModalInternal(event);
  });
}

/**
 * Internal function to actually show the completion modal
 */
async function showCompletionModalInternal(event: CurrentEvent) {
  console.log("showCompletionModalInternal called for event:", event.id);

  // Check if modal already exists
  const existingModal = document.getElementById("completion-modal-overlay");
  if (existingModal) {
    console.log("Modal already exists in DOM, removing it first");
    existingModal.remove();
  }

  // Create completion modal
  const completionModal = document.createElement("div");
  completionModal.id = "completion-modal-overlay";
  completionModal.style.cssText = `
    position: fixed;
    top: 0;
    left: 0;
    width: 100%;
    height: 100%;
    background: rgba(0, 0, 0, 0.7);
    z-index: 2147483646;
    display: flex;
    align-items: center;
    justify-content: center;
    font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Oxygen, Ubuntu, Cantarell, sans-serif;
  `;

  completionModal.innerHTML = `
    <div style="
      background: #1f2937;
      border-radius: 12px;
      padding: 24px;
      max-width: 500px;
      width: 90%;
      max-height: 80vh;
      overflow-y: auto;
      box-shadow: 0 8px 32px rgba(0, 0, 0, 0.5);
    ">
      <h2 style="color: #f9fafb; margin: 0 0 16px 0; font-size: 20px;">
        Activity Completed: ${event.name}
      </h2>
      
      <label style="
        display: block;
        color: #d1d5db;
        margin-bottom: 8px;
        font-size: 14px;
        font-weight: 500;
      ">
        How did it go? (Optional)
      </label>
      <textarea
        id="completion-note-input"
        placeholder="e.g., Completed successfully, or faced some challenges..."
        style="
          width: 100%;
          min-height: 100px;
          padding: 12px;
          background: #111827;
          border: 1px solid #374151;
          border-radius: 8px;
          color: #f9fafb;
          font-size: 14px;
          font-family: inherit;
          resize: vertical;
          box-sizing: border-box;
        "
      ></textarea>
      
      <div style="display: flex; gap: 12px; margin-top: 16px;">
        <button
          id="submit-completion"
          style="
            flex: 1;
            padding: 12px;
            background: #22c55e;
            color: white;
            border: none;
            border-radius: 8px;
            font-size: 14px;
            font-weight: 600;
            cursor: pointer;
            transition: background 0.2s;
          "
          onmouseover="this.style.background='#16a34a'"
          onmouseout="this.style.background='#22c55e'"
        >
          Submit
        </button>
        <button
          id="skip-completion"
          style="
            flex: 1;
            padding: 12px;
            background: #374151;
            color: #d1d5db;
            border: none;
            border-radius: 8px;
            font-size: 14px;
            font-weight: 600;
            cursor: pointer;
            transition: background 0.2s;
          "
          onmouseover="this.style.background='#4b5563'"
          onmouseout="this.style.background='#374151'"
        >
          Skip
        </button>
      </div>
    </div>
  `;

  document.body.appendChild(completionModal);

  // Handle submit
  const submitBtn = completionModal.querySelector("#submit-completion");
  const skipBtn = completionModal.querySelector("#skip-completion");
  const noteInput = completionModal.querySelector(
    "#completion-note-input"
  ) as HTMLTextAreaElement;

  const closeModal = () => {
    completionModal.remove();
  };

  submitBtn?.addEventListener("click", async () => {
    const note = noteInput?.value.trim() || "";
    if (note && chrome.runtime && chrome.runtime.sendMessage) {
      // Submit via background script to avoid ad blocker issues
      chrome.runtime.sendMessage(
        {
          action: "submitCompletionNote",
          eventId: event.id,
          completionNote: note,
        },
        (response) => {
          if (chrome.runtime.lastError) {
            // Silently handle - extension might be reloading
            return;
          }
          if (response && response.success) {
            console.log("Completion note submitted successfully");
            // Broadcast to all tabs that completion note was submitted
            if (chrome.runtime && chrome.runtime.sendMessage) {
              chrome.runtime.sendMessage({
                action: "completionNoteSubmitted",
                eventId: event.id,
              });
            }
          }
        }
      );
    }
    closeModal();
  });

  skipBtn?.addEventListener("click", () => {
    // Mark as skipped in storage so it doesn't show again
    const storageKey = `completion_modal_${event.id}`;
    chrome.storage.local.set({ [storageKey]: true });
    closeModal();
  });

  // Close on Escape key
  const handleEscape = (e: KeyboardEvent) => {
    if (e.key === "Escape") {
      closeModal();
      document.removeEventListener("keydown", handleEscape);
    }
  };
  document.addEventListener("keydown", handleEscape);
}

/**
 * Play a bell sound notification
 */
function playBellSound() {
  try {
    const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioContextClass) {
      console.warn("Web Audio API not supported");
      return;
    }

    const audioContext = new AudioContextClass();
    
    // Resume audio context if suspended (required by some browsers)
    if (audioContext.state === 'suspended') {
      audioContext.resume().catch((err) => {
        console.error("Error resuming audio context:", err);
      });
    }

    const baseTime = audioContext.currentTime;
    
    const playBell = (frequency: number, duration: number, delay: number, volume: number) => {
      try {
        const oscillator = audioContext.createOscillator();
        const gainNode = audioContext.createGain();

        oscillator.connect(gainNode);
        gainNode.connect(audioContext.destination);

        // Bell-like sound with frequency decay
        oscillator.type = 'sine';
        const startTime = baseTime + delay;
        oscillator.frequency.setValueAtTime(frequency, startTime);
        oscillator.frequency.exponentialRampToValueAtTime(frequency * 0.5, startTime + duration);

        // Envelope: quick attack, slow decay
        gainNode.gain.setValueAtTime(0, startTime);
        gainNode.gain.linearRampToValueAtTime(volume, startTime + 0.01);
        gainNode.gain.exponentialRampToValueAtTime(0.01, startTime + duration);

        oscillator.start(startTime);
        oscillator.stop(startTime + duration);
      } catch (error) {
        console.error("Error playing bell tone:", error);
      }
    };

    // Play two bell tones for a richer sound
    playBell(800, 0.5, 0, 0.3);
    playBell(1000, 0.4, 0.1, 0.2);
  } catch (error) {
    console.error("Error playing bell sound:", error);
  }
}

/**
 * Hide the modal (but keep it in DOM, just show "No current activity")
 */
function hideModal() {
  const eventThatEnded = currentEvent; // Save reference before clearing

  if (modalElement) {
    const nameElement = modalElement.querySelector("#eventName") as HTMLElement;
    const timerElement = modalElement.querySelector(
      "#eventTimer"
    ) as HTMLElement;

    if (nameElement) {
      nameElement.textContent = "No current activity";
      nameElement.style.color = "#9ca3af"; // gray
    }
    if (timerElement) {
      timerElement.textContent = "--:--";
      timerElement.style.color = "#6b7280"; // darker gray
    }
  }
  if (timerInterval) {
    clearInterval(timerInterval);
    timerInterval = null;
  }

  // Clear current event
  currentEvent = null;

  // Show completion modal if we had a current event
  if (eventThatEnded) {
    console.log(
      "Event ended, showing completion modal:",
      eventThatEnded.id,
      eventThatEnded.name
    );

    // Play bell sound to notify user that activity finished
    playBellSound();

    // Clear storage for this event to allow modal to show again
    const storageKey = `completion_modal_${eventThatEnded.id}`;
    chrome.storage.local.remove([storageKey], () => {
      // Always show modal when event ends - backend will handle if note already exists
      showCompletionModal(eventThatEnded);
    });
  } else {
    console.log("No event ended, not showing completion modal");
  }
}

/**
 * Fetch current event from API via background script (works on all sites)
 */
async function fetchCurrentEvent() {
  try {
    const response = await new Promise<{
      success: boolean;
      data?: CurrentEvent | null;
      error?: string;
    }>((resolve) => {
      chrome.runtime.sendMessage(
        { action: "fetchCurrentEvent" },
        (response) => {
          if (chrome.runtime.lastError) {
            resolve({
              success: false,
              error: chrome.runtime.lastError.message,
            });
          } else {
            resolve(response || { success: false });
          }
        }
      );
    });

    if (!response.success) {
      console.error("Error fetching current event:", response.error);
      if (modalElement) {
        hideModal();
      }
      return;
    }

    const event = response.data;

    if (event) {
      // Reset completion modal tracking if it's a different event
      if (completionModalShownForEventId !== event.id) {
        completionModalShownForEventId = null;
      }
      showModal(event as CurrentEvent);
    } else {
      hideModal();
    }
  } catch (error) {
    console.error("Error fetching current event:", error);
    // Don't hide modal on error, just show "No current activity"
    if (modalElement) {
      hideModal();
    }
  }
}

/**
 * Fetch prayer times for today and tomorrow via background script
 */
async function fetchPrayerTimes() {
  try {
    const today = formatDateForBackend(new Date());
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    const tomorrowStr = formatDateForBackend(tomorrow);

    const response = await new Promise<{
      success: boolean;
      data?: { today: PrayerTime | null; tomorrow: PrayerTime | null };
      error?: string;
    }>((resolve) => {
      chrome.runtime.sendMessage(
        { action: "fetchPrayerTimesForContent", today, tomorrow: tomorrowStr },
        (response) => {
          if (chrome.runtime.lastError) {
            resolve({
              success: false,
              error: chrome.runtime.lastError.message,
            });
          } else {
            resolve(response || { success: false });
          }
        }
      );
    });

    if (!response.success || !response.data) {
      console.error("Error fetching prayer times:", response.error);
      return;
    }

    const { today: todayPrayers, tomorrow: tomorrowPrayers } = response.data;

    if (todayPrayers) {
      nextPrayer = findNextPrayer(todayPrayers, tomorrowPrayers);
      // Reset initial seconds when we get a new prayer
      initialPrayerSeconds = null;
      updatePrayerDisplay();

      // Update prayer display every second for real-time countdown
      if (prayerInterval) {
        clearInterval(prayerInterval);
      }
      prayerInterval = window.setInterval(updatePrayerDisplay, 1000);
    }
  } catch (error) {
    console.error("Error fetching prayer times:", error);
  }
}

// Track if completion modal has been shown/submitted for current event
let completionModalShownForEventId: number | null = null;

const WISE_TIME_EVENT_SYNC_KEY = "wiseTimeEventSync";
const WISE_TIME_COMPLETION_DISMISS_KEY = "wiseTimeCompletionDismiss";

/**
 * Real-time updates from the service worker without the "tabs" permission
 * (WebSocket → storage.session → all injected pages).
 */
chrome.storage.onChanged.addListener(
  (
    changes: Record<string, chrome.storage.StorageChange>,
    areaName: chrome.storage.AreaName
  ) => {
    if (areaName !== "session") return;

    if (changes[WISE_TIME_EVENT_SYNC_KEY]) {
      console.log("Event sync signal, refreshing current event...");
      fetchCurrentEvent();
    }

    if (changes[WISE_TIME_COMPLETION_DISMISS_KEY]) {
      const existingModal = document.getElementById("completion-modal-overlay");
      if (existingModal) {
        existingModal.remove();
        completionModalShownForEventId = null;
      }
    }
  }
);

/**
 * Initialize the content script
 */
function init() {
  // Inject styles
  const style = document.createElement("style");
  style.textContent = `
    #wise-time-overlay {
      position: fixed;
      top: 0;
      left: 0;
      width: 100%;
      height: 100%;
      pointer-events: none;
      z-index: 2147483645;
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Oxygen, Ubuntu, Cantarell, sans-serif;
    }

    .wise-time-modal {
      position: fixed;
      background: #1f2937;
      border-radius: 8px;
      padding: 10px 14px;
      min-width: 200px;
      max-width: 280px;
      box-shadow: 0 4px 16px rgba(0, 0, 0, 0.5);
      border: 1px solid rgba(255, 255, 255, 0.2);
      pointer-events: auto;
      animation: slideIn 0.3s ease-out;
      cursor: grab;
      user-select: none;
    }

    .wise-time-modal:hover {
      background: #111827;
    }

    .wise-time-modal:active {
      cursor: grabbing;
    }

    .wise-time-drag-handle {
      position: absolute;
      top: 0;
      left: 0;
      right: 0;
      height: 20px;
      cursor: grab;
      border-radius: 8px 8px 0 0;
    }

    .wise-time-drag-handle::before {
      content: '';
      position: absolute;
      top: 6px;
      left: 50%;
      transform: translateX(-50%);
      width: 30px;
      height: 3px;
      background: rgba(255, 255, 255, 0.4);
      border-radius: 2px;
    }

    @keyframes slideIn {
      from {
        opacity: 0;
        transform: translateY(-10px);
      }
      to {
        opacity: 1;
        transform: translateY(0);
      }
    }

    .wise-time-content {
      color: #f9fafb;
      display: flex;
      flex-direction: column;
      gap: 4px;
    }

    .event-name {
      font-size: 14px;
      font-weight: 600;
      color: #34d399;
      line-height: 1.3;
    }

    .event-timer {
      font-size: 22px;
      font-weight: 700;
      font-variant-numeric: tabular-nums;
      color: #34d399;
      letter-spacing: 1px;
      font-family: 'Courier New', monospace;
      line-height: 1.3;
    }

    .prayer-section {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 8px;
      margin-top: 8px;
    }

    .prayer-info {
      font-size: 11px;
      color: #d1d5db;
      line-height: 1.4;
      text-align: center;
    }

    .prayer-label {
      color: #d1d5db;
    }

    .prayer-time {
      color: #34d399;
      font-weight: 600;
    }

    .prayer-countdown {
      color: #9ca3af;
    }
  `;
  document.head.appendChild(style);

  // Create modal immediately (visible by default)
  createModal()
    .then(() => {
      // Fetch current event and prayer times after modal is created
      fetchCurrentEvent();
      fetchPrayerTimes();

      // Poll for updates every 30 seconds
      setInterval(fetchCurrentEvent, 30000);
      // Refresh prayer times every hour
      setInterval(fetchPrayerTimes, 3600000);
    })
    .catch((error) => {
      console.error("Error creating modal:", error);
      // Still try to fetch event even if position loading fails
      fetchCurrentEvent();
      fetchPrayerTimes();
      setInterval(fetchCurrentEvent, 30000);
      setInterval(fetchPrayerTimes, 3600000);
    });
}

// Initialize when DOM is ready
if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", init);
} else {
  init();
}
