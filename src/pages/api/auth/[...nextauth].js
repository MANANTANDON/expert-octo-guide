import NextAuth from "next-auth";
import { authOptions, isConfigured } from "@/lib/auth";

export default function handler(req, res) {
  if (!isConfigured()) {
    return res.status(503).json({
      error: "setup_required",
      message:
        "MailChat is not configured yet. Copy .env.example to .env.local and fill in your Google OAuth credentials (see README.md).",
    });
  }
  return NextAuth(req, res, authOptions);
}
