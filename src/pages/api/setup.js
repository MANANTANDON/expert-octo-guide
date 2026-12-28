import { isConfigured, missingEnv } from "@/lib/auth";

// Reports whether the server has the env vars it needs. Names only —
// never values.
export default function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  return res.status(200).json({
    configured: isConfigured(),
    missing: missingEnv(),
    phase: 2,
    mode: "send-and-sync",
  });
}
