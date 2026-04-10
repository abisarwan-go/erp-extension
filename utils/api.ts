/**
 * API client for extension to communicate with backend
 */

import { API_BASE_URL } from "../config";
import { clearAuthToken, getAuthToken } from "../auth";

export interface Activity {
  id: number;
  name: string;
  color: string | null;
  created_at: string;
  updated_at: string;
}

export interface PrayerTime {
  id: number;
  prayer_date: string;
  fajr_time: string | null;
  dhuhr_time: string | null;
  asr_time: string | null;
  maghrib_time: string | null;
  isha_time: string | null;
  created_at: string;
  updated_at: string;
}

async function withAuthHeaders(
  extraHeaders?: Record<string, string>
): Promise<Record<string, string>> {
  const token = await getAuthToken();
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(extraHeaders ?? {}),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

export async function handleUnauthorized(response: Response): Promise<boolean> {
  if (response.status === 401) {
    await clearAuthToken();
    return true;
  }
  return false;
}

/**
 * Fetch all activities from backend
 */
export async function fetchActivities(): Promise<Activity[]> {
  try {
    const headers = await withAuthHeaders();
    const response = await fetch(`${API_BASE_URL}/activities/`, {
      method: "GET",
      headers,
    });
    await handleUnauthorized(response);

    if (!response.ok) {
      throw new Error(`Failed to fetch activities: ${response.statusText}`);
    }

    return (await response.json()) as Activity[];
  } catch (error) {
    console.error("Error fetching activities:", error);
    throw error;
  }
}

/**
 * Fetch prayer times for a specific date
 */
export async function fetchPrayerTimes(
  prayerDate: string
): Promise<PrayerTime | null> {
  try {
    const headers = await withAuthHeaders();
    const response = await fetch(`${API_BASE_URL}/prayer-times/${prayerDate}`, {
      method: "GET",
      headers,
    });
    await handleUnauthorized(response);

    if (response.status === 404) {
      return null;
    }

    if (!response.ok) {
      throw new Error(`Failed to fetch prayer times: ${response.statusText}`);
    }

    return (await response.json()) as PrayerTime;
  } catch (error) {
    console.error("Error fetching prayer times:", error);
    throw error;
  }
}

/**
 * Format date as YYYY-MM-DD for backend API
 */
export function formatDateForBackend(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}
