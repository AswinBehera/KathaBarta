// Vercel Function for /api/understand (the LLM "brain"); same worker.js.
import worker from "../worker.js";

export function POST(request) {
  return worker.fetch(request, process.env);
}
