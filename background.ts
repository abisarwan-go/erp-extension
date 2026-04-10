/**
 * Background service worker for extension
 * Handles API communication and timer state management
 */

import { API_BASE_URL, WS_BASE_URL } from "./config";
import { getAuthState, getAuthToken } from "./auth";
import {
  fetchActivities,
  fetchPrayerTimes,
  formatDateForBackend,
  handleUnauthorized,
} from "./utils/api";

// WebSocket connection
let ws: WebSocket | null = null;
let reconnectAttempts = 0;
let pingInterval: ReturnType<typeof setInterval> | null = null;
const MAX_RECONNECT_ATTEMPTS = 5;
const RECONNECT_DELAY = 3000; // 3 seconds
let miniWindowId: number | null = null;

let shouldMaintainWebSocket = false;

/** Content scripts listen on chrome.storage.session (runtime.sendMessage does not reach them). */
const STORAGE_SESSION_EVENT_SYNC = "wiseTimeEventSync";
const STORAGE_SESSION_COMPLETION_DISMISS = "wiseTimeCompletionDismiss";

function notifyContentScriptsEventChanged(eventId?: number) {
  chrome.storage.session.set({
    [STORAGE_SESSION_EVENT_SYNC]: {
      seq: Date.now(),
      eventId: eventId ?? null,
    },
  });
}

function notifyContentScriptsCompletionDismiss(eventId: number) {
  chrome.storage.session.set({
    [STORAGE_SESSION_COMPLETION_DISMISS]: {
      seq: Date.now(),
      eventId,
    },
  });
}

function notifyUi(action: string, payload?: Record<string, unknown>) {
  chrome.runtime.sendMessage({ action, ...(payload ?? {}) }).catch(() => {
    // No popup/sidepanel listener active.
  });
}

/**
 * Connect to WebSocket server
 */
function disconnectWebSocket() {
  shouldMaintainWebSocket = false;
  reconnectAttempts = 0;
  if (pingInterval) {
    clearInterval(pingInterval);
    pingInterval = null;
  }
  if (ws) {
    ws.close();
    ws = null;
  }
}

async function syncAuthStateAndWebSocket() {
  const auth = await getAuthState();
  if (auth.isAuthenticated) {
    shouldMaintainWebSocket = true;
    void connectWebSocket();
    return;
  }
  disconnectWebSocket();
}

async function connectWebSocket() {
  const token = await getAuthToken();
  if (!token) {
    disconnectWebSocket();
    return;
  }

  shouldMaintainWebSocket = true;

  if (ws && ws.readyState === WebSocket.OPEN) {
    return; // Already connected
  }

  try {
    ws = new WebSocket(`${WS_BASE_URL}/ws?token=${encodeURIComponent(token)}`);

    ws.onopen = () => {
      console.log("WebSocket connected");
      reconnectAttempts = 0;

      if (pingInterval) {
        clearInterval(pingInterval);
      }

      pingInterval = setInterval(() => {
        if (ws && ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: "ping" }));
        }
      }, 30000);
    };

    ws.onmessage = (event) => {
      try {
        const message = JSON.parse(event.data);

        if (
          message.type === "event_updated" ||
          message.type === "event_created" ||
          message.type === "event_deleted"
        ) {
          notifyContentScriptsEventChanged(message.event_id);
          notifyUi("wiseTimeEventUpdated", { eventId: message.event_id ?? null });
        }
      } catch (error) {
        console.error("Error parsing WebSocket message:", error);
      }
    };

    ws.onerror = (error) => {
      console.error("WebSocket error:", error);
    };

    ws.onclose = () => {
      console.log("WebSocket disconnected");
      ws = null;

      if (pingInterval) {
        clearInterval(pingInterval);
        pingInterval = null;
      }

      if (!shouldMaintainWebSocket) {
        return;
      }

      if (reconnectAttempts < MAX_RECONNECT_ATTEMPTS) {
        reconnectAttempts++;
        setTimeout(() => {
          console.log(
            `Attempting to reconnect (${reconnectAttempts}/${MAX_RECONNECT_ATTEMPTS})...`
          );
          void connectWebSocket();
        }, RECONNECT_DELAY);
      } else {
        console.error("Max reconnection attempts reached");
      }
    };
  } catch (error) {
    console.error("Error connecting to WebSocket:", error);
  }
}

void syncAuthStateAndWebSocket();

async function setupSidePanelBehavior() {
  if (!chrome.sidePanel) return;
  try {
    await chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: false });
  } catch (error) {
    console.warn("Could not set side panel behavior:", error);
  }
}

chrome.runtime.onStartup.addListener(() => {
  void syncAuthStateAndWebSocket();
  void setupSidePanelBehavior();
});

// Listen for messages from popup and content scripts
chrome.runtime.onMessage.addListener((request, _sender, sendResponse) => {
  if (request.action === "wiseTimeAuthChanged") {
    void syncAuthStateAndWebSocket()
      .then(() => sendResponse({ success: true }))
      .catch((e) =>
        sendResponse({
          success: false,
          error: e instanceof Error ? e.message : String(e),
        })
      );
    return true;
  }

  if (request.action === "wiseTimeOpenSidePanel") {
    (async () => {
      try {
        if (!chrome.sidePanel) {
          throw new Error("Side Panel API not available in this browser version.");
        }
        const currentWindow = await chrome.windows.getCurrent();
        if (!currentWindow.id) {
          throw new Error("No current window found.");
        }
        await chrome.sidePanel.open({ windowId: currentWindow.id });
        sendResponse({ success: true });
      } catch (error) {
        sendResponse({
          success: false,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    })();
    return true;
  }

  if (request.action === "wiseTimeOpenMiniWindow") {
    (async () => {
      try {
        if (miniWindowId !== null) {
          try {
            await chrome.windows.update(miniWindowId, { focused: true });
            sendResponse({ success: true });
            return;
          } catch {
            miniWindowId = null;
          }
        }

        const created = await chrome.windows.create({
          url: chrome.runtime.getURL("sidepanel.html?compact=1"),
          type: "popup",
          width: 280,
          height: 220,
          focused: true,
        });
        if (!created || !created.id) {
          throw new Error("Mini window was not created.");
        }
        miniWindowId = created.id;
        sendResponse({ success: true });
      } catch (error) {
        sendResponse({
          success: false,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    })();
    return true;
  }

  if (request.action === "fetchActivities") {
    fetchActivities()
      .then((activities) => sendResponse({ success: true, data: activities }))
      .catch((error) => sendResponse({ success: false, error: error.message }));
    return true;
  }

  if (request.action === "fetchPrayerTimes") {
    const date = request.date || formatDateForBackend(new Date());
    fetchPrayerTimes(date)
      .then((prayerTimes) => sendResponse({ success: true, data: prayerTimes }))
      .catch((error) => sendResponse({ success: false, error: error.message }));
    return true;
  }

  if (request.action === "submitCompletionNote") {
    const eventId = request.eventId;
    const completionNote = request.completionNote;
    (async () => {
      try {
        const token = await getAuthToken();
        if (!token) {
          throw new Error("Not authenticated");
        }
        const response = await fetch(
          `${API_BASE_URL}/events/${eventId}/completion-note`,
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({ completion_note: completionNote }),
          }
        );
        await handleUnauthorized(response);

        if (!response.ok) {
          throw new Error(`HTTP ${response.status}`);
        }

        const event = await response.json();
        sendResponse({ success: true, data: event });
      } catch (error) {
        console.error("Error submitting completion note:", error);
        sendResponse({
          success: false,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    })();
    return true;
  }

  if (request.action === "completionNoteSubmitted") {
    const eventId = request.eventId as number;
    notifyContentScriptsCompletionDismiss(eventId);
    notifyUi("wiseTimeCompletionNoteSubmitted", { eventId });
    return false;
  }

  if (request.action === "fetchEventById") {
    const eventId = request.eventId;
    (async () => {
      try {
        const token = await getAuthToken();
        if (!token) {
          throw new Error("Not authenticated");
        }
        const response = await fetch(`${API_BASE_URL}/events/${eventId}`, {
          method: "GET",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
        });
        await handleUnauthorized(response);

        if (!response.ok) {
          throw new Error(`HTTP ${response.status}`);
        }

        const event = await response.json();
        sendResponse({ success: true, data: event });
      } catch (error) {
        console.error("Error fetching event:", error);
        sendResponse({
          success: false,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    })();
    return true;
  }

  if (request.action === "fetchCurrentEvent") {
    (async () => {
      try {
        const token = await getAuthToken();
        if (!token) {
          sendResponse({ success: true, data: null });
          return;
        }
        const response = await fetch(`${API_BASE_URL}/events/current/now`, {
          method: "GET",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
        });
        await handleUnauthorized(response);

        if (!response.ok) {
          if (response.status === 404) {
            sendResponse({ success: true, data: null });
            return;
          }
          throw new Error(`HTTP ${response.status}`);
        }

        const event = await response.json();
        sendResponse({ success: true, data: event });
      } catch (error) {
        console.error("Error fetching current event:", error);
        sendResponse({
          success: false,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    })();
    return true;
  }

  if (request.action === "fetchPrayerTimesForContent") {
    const today = request.today;
    const tomorrow = request.tomorrow;

    (async () => {
      try {
        const token = await getAuthToken();
        if (!token) {
          sendResponse({ success: true, data: { today: null, tomorrow: null } });
          return;
        }
        const [todayResult, tomorrowResult] = await Promise.allSettled([
          fetch(`${API_BASE_URL}/prayer-times/${today}`, {
            method: "GET",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${token}`,
            },
          }).then(async (r) => {
            await handleUnauthorized(r);
            return r.ok ? r.json() : null;
          }),
          fetch(`${API_BASE_URL}/prayer-times/${tomorrow}`, {
            method: "GET",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${token}`,
            },
          }).then(async (r) => {
            await handleUnauthorized(r);
            return r.ok ? r.json() : null;
          }),
        ]);

        const todayPrayers =
          todayResult.status === "fulfilled" ? todayResult.value : null;
        const tomorrowPrayers =
          tomorrowResult.status === "fulfilled" ? tomorrowResult.value : null;
        sendResponse({
          success: true,
          data: { today: todayPrayers, tomorrow: tomorrowPrayers },
        });
      } catch (error) {
        console.error("Error fetching prayer times:", error);
        sendResponse({
          success: false,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    })();
    return true;
  }

  return false;
});

chrome.runtime.onInstalled.addListener(() => {
  void syncAuthStateAndWebSocket();
  void setupSidePanelBehavior();

  const now = new Date();
  const midnight = new Date(now);
  midnight.setHours(24, 0, 0, 0);
  const msUntilMidnight = midnight.getTime() - now.getTime();

  chrome.alarms.create("updatePrayerTimes", {
    when: Date.now() + msUntilMidnight,
    periodInMinutes: 24 * 60,
  });
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === "updatePrayerTimes") {
    chrome.runtime.sendMessage({ action: "refreshPrayerTimes" }).catch(() => {});
  }
});

chrome.windows.onRemoved.addListener((windowId) => {
  if (miniWindowId === windowId) {
    miniWindowId = null;
  }
});
