export const REUSEMARKET_API_URL = (
  process.env.NEXT_PUBLIC_REUSEMARKET_API_URL || "http://localhost:5051"
).replace(/\/+$/, "");

export async function apiFetch(url: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers);
  const token = localStorage.getItem("sessionToken");
  if (token && url.startsWith(REUSEMARKET_API_URL + "/")) {
    headers.set("Authorization", "Bearer " + token);
  }
  const response = await fetch(url, {...init, headers});
  if (response.status === 401 && token === localStorage.getItem("sessionToken")) {
    localStorage.removeItem("sessionToken");
    window.location.assign("/login");
  }
  return response;
}
