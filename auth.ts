const STORAGE_AUTH_TOKEN = "wiseTimeAuthToken";

export interface AuthState {
  token: string | null;
  isAuthenticated: boolean;
}

export async function getAuthToken(): Promise<string | null> {
  const result = await chrome.storage.local.get(STORAGE_AUTH_TOKEN);
  const token = result[STORAGE_AUTH_TOKEN];
  return typeof token === "string" && token.trim().length > 0 ? token : null;
}

export async function setAuthToken(token: string): Promise<void> {
  const normalized = token.trim();
  if (!normalized) {
    throw new Error("Cannot persist empty token");
  }
  await chrome.storage.local.set({ [STORAGE_AUTH_TOKEN]: normalized });
}

export async function clearAuthToken(): Promise<void> {
  await chrome.storage.local.remove(STORAGE_AUTH_TOKEN);
}

export async function getAuthState(): Promise<AuthState> {
  const token = await getAuthToken();
  return { token, isAuthenticated: token !== null };
}

