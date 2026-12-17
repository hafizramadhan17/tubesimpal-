export const REUSEMARKET_API_URL = (
  process.env.NEXT_PUBLIC_REUSEMARKET_API_URL || "http://localhost:5051"
).replace(/\/+$/, "");
