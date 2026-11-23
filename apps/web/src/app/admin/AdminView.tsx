'use client';

import '../you/you.css';
import './admin.css';

import { type AdminReport, type PendingImport, type SoftLaunchMetrics } from '@hangout/shared';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';

import { useSession } from '@/components/SessionProvider';
import { SignInRequired } from '@/components/SignInRequired';
import { api } from '@/lib/api';
import { errorMessage } from '@/lib/errors';

const when = (iso: string) =>
  new Date(iso).toLocaleString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });

type MetricRow = { label: string; value: number | null; suffix?: string; target: number; why: string };

/** Same rows, targets and wording as the phone app's admin screen. */
function metricRows(m: SoftLaunchMetrics): MetricRow[] {
  return [
    { label: 'Live hangouts per day', value: m.livePerDay, target: 1, why: 'The map-is-empty problem, directly' },
    {
      label: 'Opens with something nearby',
      value: m.opensWithEventPct,
      suffix: '%',
      target: 70,
      why: 'What a user actually experiences',
    },
    { label: 'Hosts who are not you (14d)', value: m.otherHosts14d, target: 3, why: 'Whether it can outlive your effort' },
    {
      label: 'Repeat attendance',
      value: m.repeatAttendancePct,
      suffix: '%',
      target: 40,
      why: 'Whether it is worth coming back to',
    },
    { label: 'Joins per hangout', value: m.joinsPerHangout, target: 3, why: 'Whether events are worth showing up to' },
  ];
}

function Metrics({ metrics }: { metrics: SoftLaunchMetrics }) {
  return (
    <>
      <ul className="you-list" aria-label="Soft-launch metrics">
        {metricRows(metrics).map((r) => {
          const met = r.value !== null && r.value >= r.target;
          return (
            <li key={r.label} className="you-row">
              <span>
                <strong>{r.label}</strong>
                <br />
                <span className="muted">{r.why}</span>
              </span>
              <span className="admin-metric">
                <span className={r.value === null ? undefined : met ? 'admin-good' : 'admin-bad'}>
                  {r.value === null ? '—' : `${r.value}${r.suffix ?? ''}`}
                </span>
                <span className="muted">
                  target {r.target}
                  {r.suffix ?? ''}
                </span>
              </span>
            </li>
          );
        })}
      </ul>
      <p className="muted">
        {metrics.events14d} hangouts and {metrics.opens14d} app opens in the last 14 days. A dash means there is no
        data yet, which is not the same as zero.
      </p>
    </>
  );
}

const importKey = (i: PendingImport) => `${i.sourceId}/${i.externalId}`;

function AdminPage() {
  const { me } = useSession();
  const [imports, setImports] = useState<PendingImport[] | null>(null);
  const [reports, setReports] = useState<AdminReport[] | null>(null);
  const [metrics, setMetrics] = useState<SoftLaunchMetrics | null | undefined>(undefined);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ text: string; eventId?: string } | null>(null);
  const live = useRef(true);
  useEffect(
    () => () => {
      live.current = false;
    },
    [],
  );

  const isAdmin = me?.isAdmin === true;

  const loadReports = useCallback(async () => {
    const r = await api.adminReports();
    if (live.current) setReports(r.reports);
  }, []);

  useEffect(() => {
    if (!isAdmin) return;
    api.adminImports().then(
      (r) => live.current && setImports(r.imports),
      (e) => live.current && setLoadError(errorMessage(e, "Couldn't load the admin page. Try again.")),
    );
    loadReports().catch(
      (e) => live.current && setLoadError(errorMessage(e, "Couldn't load the admin page. Try again.")),
    );
    api.adminMetrics().then(
      (r) => live.current && setMetrics(r.metrics),
      () => live.current && setMetrics(null),
    );
  }, [isAdmin, loadReports]);

  async function act(key: string, fn: () => Promise<void>, failure: string) {
    if (busy) return;
    setBusy(key);
    setNotice(null);
    try {
      await fn();
    } catch (e) {
      if (live.current) setNotice({ text: errorMessage(e, failure) });
    } finally {
      if (live.current) setBusy(null);
    }
  }

  const dropImport = (i: PendingImport) =>
    setImports((list) => list?.filter((x) => importKey(x) !== importKey(i)) ?? null);

  const approve = (i: PendingImport) =>
    act(
      importKey(i),
      async () => {
        const { id } = await api.adminApproveImport({ sourceId: i.sourceId, externalId: i.externalId });
        if (!live.current) return;
        dropImport(i);
        setNotice({ text: `“${i.title}” is on the map.`, eventId: id });
      },
      "Couldn't approve that event. Try again.",
    );

  const reject = (i: PendingImport) => {
    if (!window.confirm(`Reject “${i.title}”? The importer will skip it from now on.`)) return;
    void act(
      importKey(i),
      async () => {
        await api.adminRejectImport({ sourceId: i.sourceId, externalId: i.externalId });
        if (!live.current) return;
        dropImport(i);
        setNotice({ text: `Rejected “${i.title}”.` });
      },
      "Couldn't reject that event. Try again.",
    );
  };

  const onReport = (r: AdminReport, action: 'dismiss' | 'remove' | 'ban') => {
    if (action === 'remove' && !window.confirm('Remove this hangout for everyone? This cannot be undone.')) return;
    if (action === 'ban' && !window.confirm('Ban this user? They will no longer be able to post or join.')) return;
    void act(
      r.id,
      async () => {
        if (action === 'dismiss') await api.adminResolveReport(r.id);
        else if (action === 'remove') await api.adminRemoveEvent(r.targetId);
        else await api.adminBanUser(r.targetId);
        await loadReports();
      },
      "Couldn't apply that action. Try again.",
    );
  };

  if (!me) return null;
  if (!isAdmin) {
    return (
      <main className="event-page">
        <h1>Admin</h1>
        <p className="muted">This page is for Hangout admins.</p>
      </main>
    );
  }

  return (
    <main className="event-page">
      <h1>Admin</h1>
      {loadError && (
        <p className="you-error" role="alert">
          {loadError}
        </p>
      )}
      <div className="admin-notice" role="status" aria-live="polite">
        {notice && (
          <>
            {notice.text}{' '}
            {notice.eventId && <Link href={`/e/${notice.eventId}`}>See it</Link>}
          </>
        )}
      </div>

      <section className="you-section" aria-labelledby="admin-imports">
        <h2 id="admin-imports">Waiting for approval{imports && imports.length > 0 ? ` (${imports.length})` : ''}</h2>
        <p className="muted">Imported events that go on the map only once you approve them.</p>
        {imports === null ? null : imports.length === 0 ? (
          <p className="muted">Nothing is waiting.</p>
        ) : (
          <ul className="admin-cards" aria-label="Imported events waiting for approval">
            {imports.map((i) => (
              <li key={importKey(i)} className="admin-card">
                <div className="admin-card-head">
                  <strong className="admin-title">{i.title}</strong>
                  <span className="admin-source">From {i.source}</span>
                </div>
                <span className="muted">
                  {when(i.startsAt)}
                  {i.locationName ? ` · ${i.locationName}` : ''}
                  {i.vibe ? ` · ${i.vibe}` : ''}
                </span>
                {i.url && (
                  <a href={i.url} target="_blank" rel="noopener noreferrer">
                    See the original listing ↗
                  </a>
                )}
                <div className="admin-actions">
                  <button
                    type="button"
                    className="btn"
                    disabled={busy !== null}
                    aria-label={`Approve ${i.title}`}
                    onClick={() => void approve(i)}
                  >
                    Approve
                  </button>
                  <button
                    type="button"
                    className="btn-ghost"
                    disabled={busy !== null}
                    aria-label={`Reject ${i.title}`}
                    onClick={() => reject(i)}
                  >
                    Reject
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="you-section" aria-labelledby="admin-reports">
        <h2 id="admin-reports">Reports</h2>
        {reports === null ? null : reports.length === 0 ? (
          <p className="muted">No open reports.</p>
        ) : (
          <ul className="admin-cards" aria-label="Open reports">
            {reports.map((r) => (
              <li key={r.id} className="admin-card">
                <strong>{r.reason}</strong>
                <span className="muted">
                  {r.targetType === 'event' ? 'A hangout' : 'A user'} · reported by {r.reporterHandle ? `@${r.reporterHandle}` : 'someone'} ·{' '}
                  {when(r.createdAt)}
                </span>
                <Link href={r.targetType === 'event' ? `/e/${r.targetId}` : `/user/${r.targetId}`}>
                  {r.targetType === 'event' ? 'Open the hangout' : 'Open the profile'}
                </Link>
                <div className="admin-actions">
                  {r.targetType === 'event' ? (
                    <button
                      type="button"
                      className="btn-ghost admin-danger"
                      disabled={busy !== null}
                      onClick={() => onReport(r, 'remove')}
                    >
                      Remove hangout
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="btn-ghost admin-danger"
                      disabled={busy !== null}
                      onClick={() => onReport(r, 'ban')}
                    >
                      Ban user
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn-ghost"
                    disabled={busy !== null}
                    onClick={() => onReport(r, 'dismiss')}
                  >
                    Dismiss
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="you-section" aria-labelledby="admin-metrics">
        <h2 id="admin-metrics">Soft launch</h2>
        {metrics === undefined ? null : metrics === null ? (
          <p className="muted">Metrics unavailable.</p>
        ) : (
          <Metrics metrics={metrics} />
        )}
      </section>
    </main>
  );
}

export function AdminView() {
  return (
    <SignInRequired prompt="Sign in to open the admin page">
      <AdminPage />
    </SignInRequired>
  );
}
