// Vercel Function for /api/health. Hands the request to the same worker.js that
// Cloudflare and docker compose run, so there is one copy of the backend.
// Keys come from the Vercel project's environment variables.
import worker from "../worker.js";

export function GET(request) {
  return worker.fetch(request, process.env);
}
