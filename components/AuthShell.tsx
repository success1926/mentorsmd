import type { Paint } from "@/components/PaintFrame";

// Split layout for login / signup / password pages: a painted panel on the
// left (hidden on phones), form on the right. The panel heading is a styled
// paragraph so each page's own H1 is its only top heading.
const TEAM_PHOTOS = ["/images/team/stephen.jpg", "/images/team/shwetabh.jpg", "/images/team/rachel.jpg"];

export function AuthShell({ children, title, body, paint = "plum", steps }: { children: React.ReactNode; title?: string; body?: string | string[]; paint?: Paint; steps?: { title: string; text: string }[] }) {
  return (
    <div className="auth-wrap">
      <div className={`auth-art paint-${paint}`}>
        <p className="auth-art-title">{title || "Your White Coat Starts Here"}</p>
        {[body || "One-on-one help from med students, residents, gap-year students and more, every one vetted by our senior team. Book a free intro call, then pay by the hour."].flat().map((p) => (
          <p key={p} className="auth-art-body">{p}</p>
        ))}
        {steps && steps.length > 0 && (
          <ol className="auth-steps">
            {steps.map((s, i) => (
              <li key={s.title} aria-current={i === 0 ? "step" : undefined}>
                <b>{s.title}</b>
                <span>{s.text}</span>
              </li>
            ))}
          </ol>
        )}
        <div className="auth-team">
          <div className="auth-team-faces" aria-hidden="true">
            {TEAM_PHOTOS.map((src) => (
              // eslint-disable-next-line @next/next/no-img-element
              <img key={src} src={src} alt="" width={44} height={44} />
            ))}
          </div>
          <span>Every mentor is interviewed by our senior team.</span>
        </div>
      </div>
      <div className="auth-form">
        <div>{children}</div>
      </div>
    </div>
  );
}

export function GoogleButton({ onClick, label = "Continue with Google" }: { onClick: () => void; label?: string }) {
  return (
    <button type="button" onClick={onClick} className="btn btn-block btn-lg btn-google">
      <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
        <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
        <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
        <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
        <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
      </svg>
      {label}
    </button>
  );
}
