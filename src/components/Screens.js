import { signIn } from "next-auth/react";

export function LogoMark({ size = 56 }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      aria-hidden="true"
      className="logo-mark"
    >
      <path
        d="M32 6a26 26 0 0 0-22.4 39.2L6 58l13.2-3.5A26 26 0 1 0 32 6z"
        fill="none"
        stroke="currentColor"
        strokeWidth="3.5"
        strokeLinejoin="round"
      />
      <path
        d="M20 24h24v16H20z"
        fill="none"
        stroke="currentColor"
        strokeWidth="3.5"
        strokeLinejoin="round"
      />
      <path
        d="M20 25l12 9 12-9"
        fill="none"
        stroke="currentColor"
        strokeWidth="3.5"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function SignInScreen({ error }) {
  return (
    <main className="screen">
      <div className="screen-card">
        <LogoMark />
        <h1>MailChat</h1>
        <p className="screen-tagline">Your Gmail inbox, as chats.</p>
        <p className="screen-body">
          Every person you email becomes one ongoing chat — no more hunting
          through pages of mail. Payments, subscriptions, orders and OTPs get
          their own categories instead of clogging your Primary tab.
        </p>
        {error ? (
          <p className="screen-error" role="alert">
            Sign-in did not complete. Please try again.
          </p>
        ) : null}
        <button className="google-button" onClick={() => signIn("google")}>
          <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
            <path
              fill="#FFC107"
              d="M43.6 20.1H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 8 3l5.7-5.7C34.3 6.1 29.3 4 24 4 13 4 4 13 4 24s9 20 20 20 20-9 20-20c0-1.3-.1-2.7-.4-3.9z"
            />
            <path
              fill="#FF3D00"
              d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 8 3l5.7-5.7C34.3 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"
            />
            <path
              fill="#4CAF50"
              d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"
            />
            <path
              fill="#1976D2"
              d="M43.6 20.1H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C36.9 39.2 44 34 44 24c0-1.3-.1-2.7-.4-3.9z"
            />
          </svg>
          Continue with Google
        </button>
        <p className="screen-privacy">
          MailChat asks Google for permission to{" "}
          <strong>read, send and organise</strong> your mail — so chats can mark
          mail read, archive and delete (to Trash, never permanently) in sync
          with Gmail. Your mail stays in your Gmail.
        </p>
      </div>
    </main>
  );
}

export function SetupScreen({ missing }) {
  return (
    <main className="screen">
      <div className="screen-card screen-card-wide">
        <LogoMark />
        <h1>Almost there</h1>
        <p className="screen-tagline">
          MailChat needs your Google OAuth credentials.
        </p>
        <p className="screen-body">
          The app is running, but these environment variables are not set yet:
        </p>
        <ul className="missing-list">
          {missing.map((name) => (
            <li key={name}>
              <code>{name}</code>
            </li>
          ))}
        </ul>
        <ol className="setup-steps">
          <li>
            Copy <code>.env.example</code> to <code>.env.local</code>
          </li>
          <li>
            Create a Google Cloud project, enable the <strong>Gmail API</strong>
            , and create an OAuth <strong>Web client</strong> (exact steps in{" "}
            <code>README.md</code>)
          </li>
          <li>
            Authorised redirect URI:{" "}
            <code>http://localhost:3000/api/auth/callback/google</code>
          </li>
          <li>Add yourself as a test user on the OAuth consent screen</li>
          <li>
            Fill in <code>.env.local</code>, then restart{" "}
            <code>npm run dev</code>
          </li>
        </ol>
      </div>
    </main>
  );
}

export function LoadingScreen({ label = "Loading your chats…" }) {
  return (
    <main className="screen loading-screen" aria-busy="true">
      <div className="loading-logo" aria-hidden="true">
        <svg viewBox="0 0 64 64" width="84" height="84">
          <rect
            className="loading-logo-tile"
            x="4"
            y="4"
            width="56"
            height="56"
            rx="15"
          />
          <path
            className="loading-logo-bubble"
            d="M32 17a15 15 0 0 0-12.9 22.6L17 47l7.6-2A15 15 0 1 0 32 17z"
          />
          <path
            className="loading-logo-mail"
            d="M24 27h16v10H24zM24 28l8 6 8-6"
          />
        </svg>
      </div>
      <p className="loading-label">{label}</p>
      <div className="loading-bar" role="progressbar" aria-label={label}>
        <div className="loading-bar-fill" />
      </div>
    </main>
  );
}
