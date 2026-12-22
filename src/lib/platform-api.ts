import { getNeonAccessToken } from "../auth/client";

export async function platformApiFetch(input: RequestInfo | URL, init: RequestInit = {}) {
  const headers = new Headers(init.headers);
  try {
    headers.set("authorization", `Bearer ${await getNeonAccessToken()}`);
  } catch {
    // The HttpOnly platform-token session cookie can still authorize this request.
  }
  const response = await fetch(input, { ...init, headers });
  if (response.status === 401) window.dispatchEvent(new Event("platform-session-expired"));
  return response;
}
