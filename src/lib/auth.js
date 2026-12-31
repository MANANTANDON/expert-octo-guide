// NextAuth configuration — Google sign-in with Gmail modify access.
//
// Phase 2 requests:
//   openid, email, profile, gmail.modify
// gmail.modify can read, send and organise mail (labels, archive, trash)
// but cannot permanently delete mail bypassing Trash — that needs the
// full-access scope, which MailChat deliberately never requests.
// Tokens live only in the encrypted session JWT (server-side). They are
// never sent to the browser: the session callback exposes identity only.

import GoogleProvider from "next-auth/providers/google";
import { getToken } from "next-auth/jwt";

export const REQUIRED_ENV = [
  "GOOGLE_CLIENT_ID",
  "GOOGLE_CLIENT_SECRET",
  "NEXTAUTH_SECRET",
];

export function missingEnv() {
  return REQUIRED_ENV.filter((name) => !process.env[name]);
}

export function isConfigured() {
  return missingEnv().length === 0;
}

const GMAIL_MODIFY_SCOPE = "https://www.googleapis.com/auth/gmail.modify";

/** Exchange a refresh token for a fresh access token. Server-side only. */
export async function refreshAccessToken(refreshToken) {
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: process.env.GOOGLE_CLIENT_ID,
      client_secret: process.env.GOOGLE_CLIENT_SECRET,
      grant_type: "refresh_token",
      refresh_token: refreshToken,
    }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.access_token) {
    const err = new Error(
      data.error_description || data.error || "token_refresh_failed",
    );
    err.code = data.error || "token_refresh_failed";
    throw err;
  }
  return {
    accessToken: data.access_token,
    expiresAt: Math.floor(Date.now() / 1000) + (data.expires_in || 3600),
    // Google usually does not rotate the refresh token.
    refreshToken: data.refresh_token || refreshToken,
  };
}

export const authOptions = {
  secret: process.env.NEXTAUTH_SECRET,
  providers: [
    GoogleProvider({
      clientId: process.env.GOOGLE_CLIENT_ID || "",
      clientSecret: process.env.GOOGLE_CLIENT_SECRET || "",
      authorization: {
        params: {
          scope: `openid email profile ${GMAIL_MODIFY_SCOPE}`,
          access_type: "offline",
          prompt: "consent",
        },
      },
    }),
  ],
  session: { strategy: "jwt" },
  callbacks: {
    async jwt({ token, account }) {
      if (account) {
        token.accessToken = account.access_token;
        token.refreshToken = account.refresh_token || token.refreshToken;
        token.expiresAt = account.expires_at;
        delete token.error;
        return token;
      }
      const now = Math.floor(Date.now() / 1000);
      if (token.expiresAt && now < token.expiresAt - 60) return token;
      if (!token.refreshToken) {
        token.error = "NoRefreshToken";
        return token;
      }
      try {
        const refreshed = await refreshAccessToken(token.refreshToken);
        token.accessToken = refreshed.accessToken;
        token.refreshToken = refreshed.refreshToken;
        token.expiresAt = refreshed.expiresAt;
        delete token.error;
      } catch (error) {
        // Only a dead refresh token (invalid_grant) means sign in again.
        // Transient failures keep the session and retry next request.
        if (error?.code === "invalid_grant")
          token.error = "RefreshAccessTokenError";
      }
      return token;
    },
    async session({ session, token }) {
      // Identity only — never expose tokens to the client.
      session.user = {
        name: token.name || null,
        email: token.email || null,
        image: token.picture || null,
      };
      session.error = token.error || null;
      return session;
    },
  },
  pages: {
    signIn: "/",
    error: "/",
  },
};

/**
 * Server-side helper for API routes: resolve a valid Gmail access token
 * from the encrypted session cookie, refreshing if it has expired.
 * Returns { accessToken, email, name } or null when unauthenticated.
 */
export async function getGmailAccess(req) {
  if (!isConfigured()) return null;
  const token = await getToken({ req, secret: process.env.NEXTAUTH_SECRET });
  if (!token?.accessToken && !token?.refreshToken) return null;

  const now = Math.floor(Date.now() / 1000);
  if (token.accessToken && token.expiresAt && now < token.expiresAt - 60) {
    return {
      accessToken: token.accessToken,
      email: token.email,
      name: token.name,
    };
  }
  if (token.refreshToken) {
    const refreshed = await refreshAccessToken(token.refreshToken);
    return {
      accessToken: refreshed.accessToken,
      email: token.email,
      name: token.name,
    };
  }
  return null;
}
