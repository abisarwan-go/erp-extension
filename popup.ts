import { API_BASE_URL } from "./config";
import { clearAuthToken, getAuthState, setAuthToken } from "./auth";

interface LoginResponse {
  access_token: string;
  token_type: string;
  expires_in: number;
  user: {
    id: number;
    username: string;
    name: string;
  };
}

function el<T extends HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error(`Missing #${id}`);
  return node as T;
}

async function notifyBackgroundAuthChanged(): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    chrome.runtime.sendMessage({ action: "wiseTimeAuthChanged" }, (response) => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
        return;
      }
      if (response?.success) {
        resolve();
        return;
      }
      reject(new Error(response?.error || "Failed to sync auth state"));
    });
  });
}

function setAuthStatus(message: string, isError = false) {
  const authStatus = el<HTMLParagraphElement>("auth-status");
  authStatus.style.color = isError ? "#b91c1c" : "#6b7280";
  authStatus.textContent = message;
}

async function renderAuthView() {
  const loginView = el<HTMLElement>("auth-login-view");
  const userView = el<HTMLElement>("auth-user-view");
  const display = el<HTMLElement>("auth-username-display");
  const usernameInput = el<HTMLInputElement>("auth-username");
  const passwordInput = el<HTMLInputElement>("auth-password");

  const auth = await getAuthState();
  if (!auth.isAuthenticated) {
    loginView.style.display = "block";
    userView.style.display = "none";
    display.textContent = "";
    passwordInput.value = "";
    usernameInput.focus();
    return;
  }

  try {
    const response = await fetch(`${API_BASE_URL}/auth/me`, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${auth.token}`,
        "Content-Type": "application/json",
      },
    });
    if (!response.ok) {
      throw new Error(`Auth validation failed (${response.status})`);
    }
    const me = await response.json();
    display.textContent = me.username ?? "user";
    loginView.style.display = "none";
    userView.style.display = "block";
    setAuthStatus("Authenticated. Real-time sync is enabled.");
  } catch {
    await clearAuthToken();
    await notifyBackgroundAuthChanged().catch(() => {});
    loginView.style.display = "block";
    userView.style.display = "none";
    setAuthStatus("Session expired. Please login again.", true);
  }
}

document.addEventListener("DOMContentLoaded", async () => {
  const loginButton = el<HTMLButtonElement>("auth-login-btn");
  const logoutButton = el<HTMLButtonElement>("auth-logout-btn");
  const openMiniWindowButton = el<HTMLButtonElement>("open-mini-window-btn");
  const usernameInput = el<HTMLInputElement>("auth-username");
  const passwordInput = el<HTMLInputElement>("auth-password");

  await renderAuthView();

  loginButton.addEventListener("click", async () => {
    const username = usernameInput.value.trim();
    const password = passwordInput.value;
    if (!username || !password) {
      setAuthStatus("Username and password are required.", true);
      return;
    }

    loginButton.disabled = true;
    setAuthStatus("Logging in...");
    try {
      const response = await fetch(`${API_BASE_URL}/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password }),
      });
      if (!response.ok) {
        throw new Error(`Login failed (${response.status})`);
      }
      const payload = (await response.json()) as LoginResponse;
      await setAuthToken(payload.access_token);
      await notifyBackgroundAuthChanged();
      await renderAuthView();
      setAuthStatus("Login successful.");
    } catch (e) {
      setAuthStatus(e instanceof Error ? e.message : "Login failed.", true);
    } finally {
      loginButton.disabled = false;
    }
  });

  logoutButton.addEventListener("click", async () => {
    logoutButton.disabled = true;
    try {
      await clearAuthToken();
      await notifyBackgroundAuthChanged();
      await renderAuthView();
      setAuthStatus("Logged out.");
    } catch (e) {
      setAuthStatus(e instanceof Error ? e.message : "Logout failed.", true);
    } finally {
      logoutButton.disabled = false;
    }
  });

  openMiniWindowButton.addEventListener("click", async () => {
    openMiniWindowButton.disabled = true;
    setAuthStatus("Opening compact timer...");
    try {
      await new Promise<void>((resolve, reject) => {
        chrome.runtime.sendMessage({ action: "wiseTimeOpenMiniWindow" }, (response) => {
          if (chrome.runtime.lastError) {
            reject(new Error(chrome.runtime.lastError.message));
            return;
          }
          if (response?.success) {
            resolve();
            return;
          }
          reject(new Error(response?.error || "Failed to open mini window"));
        });
      });
      setAuthStatus("Mini window opened.");
      window.close();
    } catch (e) {
      setAuthStatus(
        e instanceof Error ? e.message : "Could not open mini window.",
        true
      );
    } finally {
      openMiniWindowButton.disabled = false;
    }
  });
});
