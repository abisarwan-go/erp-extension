/**
 * Copy this file to `config.ts` and adjust URLs for your backend.
 * The committed `config.ts` may point at a specific deployment.
 */
export const USE_LOCAL_BACKEND = true;

export const API_BASE_URL = USE_LOCAL_BACKEND
  ? "http://localhost:8001"
  : "https://your-api.example.com";

export const WS_BASE_URL = USE_LOCAL_BACKEND
  ? "ws://localhost:8001"
  : "wss://your-api.example.com";
