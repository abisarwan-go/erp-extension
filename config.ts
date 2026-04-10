/**
 * Extension → backend URLs.
 * Set USE_LOCAL_BACKEND to true only when the API runs on this machine (port 8001).
 */
export const USE_LOCAL_BACKEND = false;

export const API_BASE_URL = USE_LOCAL_BACKEND
  ? "http://localhost:8001"
  : "https://api-erp.madinahdev.com";

export const WS_BASE_URL = USE_LOCAL_BACKEND
  ? "ws://localhost:8001"
  : "wss://api-erp.madinahdev.com";
