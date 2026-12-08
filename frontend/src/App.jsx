import { useCallback, useEffect, useState } from "react";

const TOKEN_KEY = "focus-flow-token";

async function request(path, options = {}) {
  const token = localStorage.getItem(TOKEN_KEY);
  const response = await fetch(path, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...options.headers
    }
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "The request failed.");
  return data;
}

function AuthCard({ onSignedIn }) {
  const [mode, setMode] = useState("register");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const endpoint = mode === "register" ? "/api/auth/register" : "/api/auth/login";
      const payload = await request(endpoint, {
        method: "POST",
        body: JSON.stringify({ name, email, password })
      });
      localStorage.setItem(TOKEN_KEY, payload.token);
      onSignedIn(payload.user);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="auth-card">
      <div className="eyebrow">YOUR PERSONAL PRODUCTIVITY SPACE</div>
      <h2>{mode === "register" ? "Create your account" : "Welcome back"}</h2>
      <p className="muted">Your extension keeps working locally. Sign in to start building your synced dashboard.</p>
      <form onSubmit={submit} className="auth-form">
        {mode === "register" && (
          <label>
            Name
            <input autoComplete="name" value={name} onChange={(event) => setName(event.target.value)} required maxLength={80} />
          </label>
        )}
        <label>
          Email
          <input type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} required />
        </label>
        <label>
          Password
          <input type="password" autoComplete={mode === "register" ? "new-password" : "current-password"} value={password} onChange={(event) => setPassword(event.target.value)} minLength={8} required />
        </label>
        {error && <p className="form-error" role="alert">{error}</p>}
        <button className="primary-button" disabled={busy}>{busy ? "Please wait…" : mode === "register" ? "Create account" : "Sign in"}</button>
      </form>
      <button className="text-button" onClick={() => { setMode(mode === "register" ? "login" : "register"); setError(""); }}>
        {mode === "register" ? "Already have an account? Sign in" : "New to Focus Flow? Create an account"}
      </button>
    </section>
  );
}

export default function App() {
  const [user, setUser] = useState(null);
  const [health, setHealth] = useState({ state: "checking", message: "Checking API and database…" });
  const [summary, setSummary] = useState(null);
  const [summaryError, setSummaryError] = useState("");
  const [summaryLoading, setSummaryLoading] = useState(false);
  const [rangeDays, setRangeDays] = useState(7);
  const [authLoading, setAuthLoading] = useState(Boolean(localStorage.getItem(TOKEN_KEY)));

  const checkHealth = useCallback(async () => {
    try {
      const result = await request("/api/health");
      setHealth({ state: "connected", message: `API and PostgreSQL are connected${result.status ? "." : "."}` });
    } catch {
      setHealth({ state: "offline", message: "API or PostgreSQL is unavailable. Start the backend and database." });
    }
  }, []);

  const loadSummary = useCallback(async () => {
    setSummaryLoading(true);
    setSummaryError("");
    try {
      setSummary(await request(`/api/dashboard/summary?days=${rangeDays}`));
    } catch (error) {
      setSummaryError(error.message);
    } finally {
      setSummaryLoading(false);
    }
  }, [rangeDays]);

  useEffect(() => {
    checkHealth();
    const token = localStorage.getItem(TOKEN_KEY);
    if (!token) return;
    request("/api/auth/me")
      .then((result) => setUser(result.user))
      .catch(() => localStorage.removeItem(TOKEN_KEY))
      .finally(() => setAuthLoading(false));
  }, [checkHealth]);

  useEffect(() => {
    if (user) loadSummary();
    else setSummary(null);
  }, [user, loadSummary]);

  function signOut() {
    localStorage.removeItem(TOKEN_KEY);
    setUser(null);
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <a className="brand" href="/" aria-label="Focus Flow home">
          <span className="brand-mark">↗</span>
          <span>Focus Flow</span>
        </a>
        {user && <button className="text-button sign-out" onClick={signOut}>Sign out</button>}
      </header>

      <main>
        <section className="hero">
          <div className="hero-copy">
            <p className="eyebrow">FOCUS WITH INTENTION</p>
            <h1>Make room for<br /><em>what matters.</em></h1>
            <p className="hero-description">A calmer way to manage your online habits, one focused session at a time.</p>
          </div>
          <div className="hero-orbit" aria-hidden="true"><span>F</span><i>FLOW</i></div>
        </section>

        <section className={`connection-card ${health.state}`}>
          <span className="connection-dot" />
          <div><strong>{health.state === "connected" ? "System connected" : health.state === "offline" ? "System offline" : "Connecting"}</strong><p>{health.message}</p></div>
          <button className="small-button" onClick={checkHealth}>Check again</button>
        </section>

        {authLoading ? <div className="auth-placeholder">Loading your account…</div> : user ? (
          <section className="dashboard-card">
            <div className="dashboard-heading">
              <div>
                <p className="eyebrow">YOUR LAST {rangeDays} DAYS</p>
                <h2>Hi, {user.name}.</h2>
                <p className="muted">Your extension data appears here after you sync it from the Focus Flow popup.</p>
              </div>
              <div className="dashboard-actions">
                <label className="range-picker">Range
                  <select value={rangeDays} onChange={(event) => setRangeDays(Number(event.target.value))}>
                    <option value={7}>7 days</option>
                    <option value={14}>14 days</option>
                    <option value={30}>30 days</option>
                  </select>
                </label>
                <button className="small-button" onClick={loadSummary} disabled={summaryLoading}>{summaryLoading ? "Refreshing…" : "Refresh"}</button>
              </div>
            </div>
            <div className="dashboard-grid">
              <MetricCard label="ACTIVE WEBSITE TIME" value={formatDuration((summary?.usage ?? []).reduce((sum, row) => sum + row.seconds, 0))} delta={periodDelta((summary?.usage ?? []).reduce((sum, row) => sum + row.seconds, 0), (summary?.previousUsage ?? []).reduce((sum, row) => sum + row.seconds, 0))} />
              <MetricCard label="WEBSITE VISITS" value={(summary?.usage ?? []).reduce((sum, row) => sum + row.visits, 0)} delta={periodDelta((summary?.usage ?? []).reduce((sum, row) => sum + row.visits, 0), (summary?.previousUsage ?? []).reduce((sum, row) => sum + row.visits, 0))} />
              <MetricCard label="FOCUS SESSIONS" value={(summary?.focusSessions ?? []).filter((session) => session.status === "COMPLETED").length} delta={periodDelta((summary?.focusSessions ?? []).filter((session) => session.status === "COMPLETED").length, (summary?.previousFocusSessions ?? []).filter((session) => session.status === "COMPLETED").length)} />
            </div>
            <div className="trend-grid">
              <MiniBarChart title="Daily website time" data={buildRange(summary?.usage ?? [], summary?.focusSessions ?? [], rangeDays).map((day) => ({ ...day, value: day.seconds }))} formatValue={formatDuration} color="green" />
              <MiniBarChart title="Completed focus sessions" data={buildRange(summary?.usage ?? [], summary?.focusSessions ?? [], rangeDays).map((day) => ({ ...day, value: day.sessions }))} formatValue={(value) => String(value)} color="gold" />
            </div>
            <HourlyChart rows={summary?.hourlyUsage ?? []} />
            <Recommendations usage={summary?.usage ?? []} hourlyUsage={summary?.hourlyUsage ?? []} days={rangeDays} />
            {summaryError && <p className="form-error summary-error">{summaryError}</p>}
            <div className="website-summary-heading"><strong>Most used websites</strong><span>{summary?.policies?.length ?? 0} synced policies</span></div>
            <UsageSummary rows={summary?.usage ?? []} loading={summaryLoading} />
          </section>
        ) : <AuthCard onSignedIn={setUser} />}
      </main>
      <footer className="page-footer">FOCUS FLOW <span>·</span> SMALL STEPS, STEADY FOCUS</footer>
    </div>
  );
}

function formatDuration(seconds) {
  const minutes = Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60);
  return hours ? `${hours}h ${minutes % 60}m` : `${minutes} min`;
}

function periodDelta(current, previous) {
  if (previous === 0) return current === 0 ? "No change vs prior period" : "New vs prior period";
  const change = Math.round((current - previous) / previous * 100);
  return `${change > 0 ? "+" : ""}${change}% vs prior period`;
}

function MetricCard({ label, value, delta }) {
  return <article><span className="metric-label">{label}</span><strong>{value}</strong><small className="metric-delta">{delta}</small></article>;
}

function dateKey(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function buildRange(usage, focusSessions, days = 7) {
  const today = new Date();
  const rows = [];
  for (let offset = days - 1; offset >= 0; offset -= 1) {
    const date = new Date(today);
    date.setDate(today.getDate() - offset);
    const key = dateKey(date);
    const dailyRows = usage.filter((row) => row.date === key);
    const sessions = focusSessions.filter((session) => session.status === "COMPLETED"
      && session.endedAt && dateKey(new Date(session.endedAt)) === key).length;
    rows.push({
      key,
      label: days > 7 ? date.toLocaleDateString([], { month: "numeric", day: "numeric" }) : date.toLocaleDateString([], { weekday: "short" }),
      seconds: dailyRows.reduce((total, row) => total + row.seconds, 0),
      sessions
    });
  }
  return rows;
}

function HourlyChart({ rows }) {
  const width = 900;
  const height = 190;
  const left = 16;
  const right = 12;
  const top = 18;
  const bottom = 34;
  const plotHeight = height - top - bottom;
  const band = (width - left - right) / 24;
  const barWidth = band * 0.56;
  const max = Math.max(...rows.map((row) => row.seconds), 1);

  return (
    <article className="hourly-card">
      <div className="insight-heading"><div><h3>When you browse</h3><p>Active website time by hour across the selected range</p></div><span>LOCAL TIME</span></div>
      {rows.every((row) => row.seconds === 0) ? (
        <p className="summary-empty">Hourly insights will appear after the extension collects activity and you sync again.</p>
      ) : (
        <div className="chart-scroll">
          <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Website activity grouped by local hour">
            {[0, 0.5, 1].map((fraction) => {
              const y = top + plotHeight * fraction;
              return <line key={fraction} className="chart-gridline" x1={left} x2={width - right} y1={y} y2={y} />;
            })}
            {Array.from({ length: 24 }, (_, hour) => {
              const seconds = rows.find((row) => row.hour === hour)?.seconds ?? 0;
              const barHeight = seconds > 0 ? Math.max(2, seconds / max * plotHeight) : 0;
              const x = left + hour * band + (band - barWidth) / 2;
              const y = top + plotHeight - barHeight;
              const label = hour === 0 ? "12a" : hour < 12 ? `${hour}a` : hour === 12 ? "12p" : `${hour - 12}p`;
              return (
                <g key={hour}>
                  {seconds > 0 && <rect className="chart-bar green" x={x} y={y} width={barWidth} height={barHeight} rx="4"><title>{label}: {formatDuration(seconds)}</title></rect>}
                  {hour % 2 === 0 && <text className="chart-label" x={x + barWidth / 2} y={height - 11} textAnchor="middle">{label}</text>}
                </g>
              );
            })}
          </svg>
        </div>
      )}
    </article>
  );
}

function Recommendations({ usage, hourlyUsage, days }) {
  const totalSeconds = usage.reduce((total, row) => total + row.seconds, 0);
  const byDomain = Object.values(usage.reduce((result, row) => {
    result[row.domain] ??= { domain: row.domain, seconds: 0 };
    result[row.domain].seconds += row.seconds;
    return result;
  }, {})).sort((a, b) => b.seconds - a.seconds);
  const busiestHour = [...hourlyUsage].sort((a, b) => b.seconds - a.seconds)[0];
  const suggestions = [];

  if (hourlyUsage.every((row) => row.seconds === 0)) {
    suggestions.push("Collect and sync new activity to unlock hourly insights and personalized suggestions.");
  } else if (busiestHour?.seconds > 0) {
    const hourLabel = busiestHour.hour === 0 ? "12 AM" : busiestHour.hour < 12 ? `${busiestHour.hour} AM` : busiestHour.hour === 12 ? "12 PM" : `${busiestHour.hour - 12} PM`;
    suggestions.push(`Your busiest browsing hour is around ${hourLabel}. Consider planning a short focus block before that time.`);
  }

  if (byDomain[0] && totalSeconds > 0) {
    const share = Math.round(byDomain[0].seconds / totalSeconds * 100);
    if (share >= 40) suggestions.push(`${byDomain[0].domain} accounts for ${share}% of your tracked website time. A daily limit can help keep it intentional.`);
  }
  if (totalSeconds / days >= 2 * 60 * 60) suggestions.push("Your tracked website activity averages over two hours per day in this range. Consider adding regular screen breaks.");
  if (suggestions.length === 0) suggestions.push("Your usage is spread across websites. Keep checking in with your goals and focus sessions.");

  return (
    <section className="recommendations-card" aria-labelledby="recommendations-title">
      <div className="insight-heading"><div><h3 id="recommendations-title">A few ideas for your routine</h3><p>Based on activity synced for the selected range</p></div></div>
      <ul>{suggestions.slice(0, 3).map((suggestion) => <li key={suggestion}>{suggestion}</li>)}</ul>
    </section>
  );
}

function MiniBarChart({ title, data, formatValue, color }) {
  const width = Math.max(680, data.length * 64);
  const height = 210;
  const left = 18;
  const right = 18;
  const top = 18;
  const bottom = 42;
  const plotHeight = height - top - bottom;
  const band = (width - left - right) / data.length;
  const barWidth = Math.min(38, band * 0.48);
  const max = Math.max(...data.map((item) => item.value), 1);

  return (
    <article className="trend-card">
      <h3>{title}</h3>
      <div className="chart-scroll">
      <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`${title} for the selected date range`}>
        {[0, 0.5, 1].map((fraction) => {
          const y = top + plotHeight * fraction;
          return <line key={fraction} className="chart-gridline" x1={left} x2={width - right} y1={y} y2={y} />;
        })}
        {data.map((item, index) => {
          const x = left + index * band + (band - barWidth) / 2;
          const barHeight = item.value > 0 ? Math.max(2, item.value / max * plotHeight) : 0;
          const y = top + plotHeight - barHeight;
          const date = new Date(`${item.key}T00:00:00`);
          return (
            <g key={item.key}>
              {item.value > 0 && <rect className={`chart-bar ${color}`} x={x} y={y} width={barWidth} height={barHeight} rx="6" />}
              <text className="chart-value" x={x + barWidth / 2} y={Math.max(12, y - 7)} textAnchor="middle">{formatValue(item.value)}</text>
              <text className="chart-label" x={x + barWidth / 2} y={height - 14} textAnchor="middle">{item.label}</text>
            </g>
          );
        })}
      </svg>
      </div>
    </article>
  );
}

function UsageSummary({ rows, loading }) {
  const totals = Object.values(rows.reduce((byDomain, row) => {
    byDomain[row.domain] ??= { domain: row.domain, seconds: 0, visits: 0 };
    byDomain[row.domain].seconds += row.seconds;
    byDomain[row.domain].visits += row.visits;
    return byDomain;
  }, {})).sort((a, b) => b.seconds - a.seconds).slice(0, 5);

  if (loading && rows.length === 0) return <p className="summary-empty">Loading your usage…</p>;
  if (totals.length === 0) return <p className="summary-empty">No synced usage yet. Open the extension popup and choose Sync now.</p>;
  const maxSeconds = Math.max(...totals.map((row) => row.seconds), 1);
  return (
    <div className="website-summary">
      {totals.map((row) => (
        <div className="website-row" key={row.domain}>
          <div className="website-row-label"><strong>{row.domain}</strong><span>{formatDuration(row.seconds)} · {row.visits} visits</span></div>
          <div className="bar-track"><div className="bar-fill" style={{ width: `${Math.max(3, row.seconds / maxSeconds * 100)}%` }} /></div>
        </div>
      ))}
    </div>
  );
}
