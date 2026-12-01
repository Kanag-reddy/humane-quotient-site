import React, { useEffect, useState } from 'react';
import { LANGUAGES } from '../i18n';
import { levels, options, questions, quickQuestions, values } from '../data/huqData';

async function downloadExport(token, format, identified) {
  const params = new URLSearchParams();
  if (identified) params.set('identified', 'true');
  const response = await fetch(`/api/admin/exports.${format}?${params.toString()}`, {
    headers: { Authorization: `Bearer ${token}` }
  });
  if (!response.ok) {
    const data = await response.json();
    throw new Error(data.error || 'Could not download the export.');
  }
  const blob = await response.blob();
  const url = window.URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `HuQ_Research_${identified ? 'Identified' : 'Anonymized'}.${format}`;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => window.URL.revokeObjectURL(url), 1000);
}

export function AdminResearchTools({ token, onOwnerStatus }) {
  const [activePanel, setActivePanel] = useState('controls');
  const [settings, setSettings] = useState(null);
  const [failedSaves, setFailedSaves] = useState(null);
  const [selectedFailure, setSelectedFailure] = useState(null);
  const [loadingFailureId, setLoadingFailureId] = useState('');
  const [audit, setAudit] = useState(null);
  const [failedSavesPage, setFailedSavesPage] = useState(1);
  const [auditPage, setAuditPage] = useState(1);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  const request = async (path, options = {}) => {
    const response = await fetch(path, {
      ...options,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
        ...options.headers
      }
    });
    const data = await response.json();
    if (!response.ok || !data.ok) throw new Error(data.error || 'The request could not be completed.');
    return data;
  };

  const loadSettings = async () => {
    try {
      const data = await request('/api/admin/settings');
      setSettings(data.settings);
      onOwnerStatus(data.settings.isOwner);
      setError('');
    } catch (loadError) {
      setError(loadError.message);
    }
  };

  const loadFailedSaves = async () => {
    try {
      const data = await request(`/api/admin/failed-submissions?page=${failedSavesPage}&limit=50`);
      setFailedSaves(data);
      setError('');
    } catch (loadError) {
      setError(loadError.message);
    }
  };

  const loadAudit = async () => {
    try {
      const data = await request(`/api/admin/audit?page=${auditPage}&limit=100`);
      setAudit(data);
      setError('');
    } catch (loadError) {
      setError(loadError.message);
    }
  };

  useEffect(() => {
    loadSettings();
  }, [token]);

  useEffect(() => {
    if (activePanel === 'failed-saves') loadFailedSaves();
    if (activePanel === 'audit') loadAudit();
    if (activePanel === 'controls') loadSettings();
  }, [activePanel, auditPage, failedSavesPage, token]);

  const saveSettings = async (updates) => {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const data = await request('/api/admin/settings', {
        method: 'PATCH',
        body: JSON.stringify(updates)
      });
      setSettings(data.settings);
      onOwnerStatus(data.settings.isOwner);
      window.dispatchEvent(new CustomEvent('huq-settings-change'));
      setNotice('Research settings saved.');
    } catch (saveError) {
      setError(saveError.message);
    } finally {
      setBusy(false);
    }
  };

  const changeLanguage = (code, enabled) => {
    const next = new Set(settings.enabledLanguages);
    if (enabled) next.add(code);
    else next.delete(code);
    saveSettings({ enabledLanguages: Array.from(next) });
  };

  const exportData = async (format, identified) => {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await downloadExport(token, format, identified);
      setNotice(`${identified ? 'Identified' : 'Anonymized'} official ${format.toUpperCase()} export downloaded.`);
    } catch (exportError) {
      setError(exportError.message);
    } finally {
      setBusy(false);
    }
  };

  const retrySubmission = async (failureId) => {
    setBusy(true);
    setError('');
    try {
      await request(`/api/admin/failed-submissions/${encodeURIComponent(failureId)}/retry`, { method: 'POST' });
      setNotice('Failed submission saved to the submissions list.');
      await loadFailedSaves();
    } catch (retryError) {
      setError(retryError.message);
    } finally {
      setBusy(false);
    }
  };

  const reviewFailure = async (failureId) => {
    if (selectedFailure?.id === failureId) {
      setSelectedFailure(null);
      return;
    }
    setLoadingFailureId(failureId);
    setError('');
    try {
      const data = await request(`/api/admin/failed-submissions/${encodeURIComponent(failureId)}`);
      setSelectedFailure(data.failure);
    } catch (reviewError) {
      setError(reviewError.message);
    } finally {
      setLoadingFailureId('');
    }
  };

  const deleteFailedParticipant = async (failureId) => {
    if (!window.confirm('Delete this participant’s submission data, failed saves, and non-admin account? This cannot be undone.')) return;
    setBusy(true);
    setError('');
    try {
      await request(`/api/admin/failed-submissions/${encodeURIComponent(failureId)}`, { method: 'DELETE' });
      setNotice('Participant data was deleted.');
      await loadFailedSaves();
    } catch (deleteError) {
      setError(deleteError.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="big-card admin-research-tools" style={{ marginTop: '28px' }}>
      <div className="admin-research-header">
        <div>
          <h2>Research operations</h2>
          <p>Controls, privacy-safe exports, failed saves and audit history.</p>
        </div>
        <div className="admin-research-tabs" role="tablist" aria-label="Research operations">
          {[
            ['controls', 'Controls & exports'],
            ['failed-saves', 'Failed saves'],
            ['audit', 'Audit log']
          ].map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={activePanel === key}
              className={activePanel === key ? 'active' : ''}
              onClick={() => setActivePanel(key)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {error && <p className="modal-err" role="alert">{error}</p>}
      {notice && <p className="admin-status-message" role="status">{notice}</p>}

      {activePanel === 'controls' && (
        <div className="admin-research-grid">
          <div className="admin-research-section">
            <h3>Study controls</h3>
            {!settings ? <p role="status">Loading settings…</p> : (
              <>
                <label className="admin-setting-switch">
                  <input
                    type="checkbox"
                    checked={settings.testOpen}
                    disabled={busy}
                    onChange={(event) => saveSettings({ testOpen: event.target.checked })}
                  />
                  <span><b>Accept test submissions</b><small>Pause or reopen collection without redeploying.</small></span>
                </label>
                <label className="admin-setting-switch">
                  <input
                    type="checkbox"
                    checked={settings.quickPreviewEnabled}
                    disabled={busy}
                    onChange={(event) => saveSettings({ quickPreviewEnabled: event.target.checked })}
                  />
                  <span><b>Enable quick preview</b><small>Preview submissions are unofficial and excluded from research exports.</small></span>
                </label>
                <h4>Available languages</h4>
                <div className="admin-language-switches">
                  {LANGUAGES.map(([code, label]) => (
                    <label key={code} className="admin-setting-switch">
                      <input
                        type="checkbox"
                        checked={settings.enabledLanguages.includes(code)}
                        disabled={busy || code === 'en'}
                        onChange={(event) => changeLanguage(code, event.target.checked)}
                      />
                      <span>{label}{code === 'en' ? ' (required)' : ''}</span>
                    </label>
                  ))}
                </div>
                <div className="admin-privacy-notice">
                  <b>Consent notice: {settings.privacyNoticeVersion}</b>
                  <p>{settings.privacyNoticeText}</p>
                  <small>Provisional notice only. University legal and IT review is required before research collection.</small>
                </div>
              </>
            )}
          </div>

          <div className="admin-research-section">
            <h3>Research exports</h3>
            <p>Exports include official 96-item responses, aspect and value scores, quotients, levels, HuQ, language and scoring/book versions. Preview rows are always excluded. Participant-ID exports are pseudonymized and may not meet a legal standard of irreversible anonymisation.</p>
            <div className="admin-export-buttons">
              <button className="btn primary" type="button" disabled={busy} onClick={() => exportData('csv', false)}>Anonymized CSV</button>
              <button className="btn primary" type="button" disabled={busy} onClick={() => exportData('xlsx', false)}>Anonymized Excel</button>
              {settings?.isOwner && (
                <>
                  <button className="btn ghost" type="button" disabled={busy} onClick={() => exportData('csv', true)}>Identified CSV</button>
                  <button className="btn ghost" type="button" disabled={busy} onClick={() => exportData('xlsx', true)}>Identified Excel</button>
                </>
              )}
            </div>
            <p className="admin-owner-note">Identified exports are available only to admins listed in the Vercel OWNER_EMAILS environment variable.</p>
            <div className="admin-backup-note">
              <h4>MongoDB Atlas backup and restore checks</h4>
              <p>Backup scheduling and restore testing are managed in Atlas, not by this app. Configure Atlas backups, then test a restore to an isolated cluster before relying on research data.</p>
              <p>See <a href="https://www.mongodb.com/docs/atlas/backup/cloud-backup/overview/" target="_blank" rel="noreferrer">Atlas Cloud Backup documentation</a> and record restore-test dates with the university IT team.</p>
            </div>
          </div>
        </div>
      )}

      {activePanel === 'failed-saves' && (
        <div className="admin-failed-saves-panel">
          <div className="admin-ops-heading">
            <div>
              <h3>Failed submissions</h3>
              <p>Review and retry submissions that could not be saved.</p>
            </div>
            <button className="btn ghost" type="button" disabled={busy} onClick={loadFailedSaves}>Refresh</button>
          </div>
          {!failedSaves ? <p role="status">Loading failed submissions…</p> : (
            <>
              <h4>Failed or pending saves</h4>
              {failedSaves.failures.length ? (
                <div className="admin-ops-list">
                  {failedSaves.failures.map((failure) => (
                    <div className="admin-ops-row" key={failure.id}>
                      <div>
                        <b>{failure.name || 'Participant'} · {failure.submissionId}</b>
                        <small>{failure.version === 'quick' ? 'Unofficial preview' : 'Official'} · {failure.answerCount} answers · {new Date(failure.createdAt).toLocaleString()}</small>
                        <small>{failure.failureReason}</small>
                      </div>
                      <div className="admin-ops-actions">
                        <button
                          className="btn ghost"
                          type="button"
                          disabled={busy || loadingFailureId === failure.id}
                          onClick={() => reviewFailure(failure.id)}
                        >
                          {loadingFailureId === failure.id ? 'Loading…' : selectedFailure?.id === failure.id ? 'Hide details' : 'Review answers'}
                        </button>
                        <button className="btn primary" type="button" disabled={busy} onClick={() => retrySubmission(failure.id)}>Retry save</button>
                        {settings?.isOwner && (
                          <button className="btn ghost" type="button" disabled={busy} onClick={() => deleteFailedParticipant(failure.id)}>Delete participant data</button>
                        )}
                      </div>
                      {selectedFailure?.id === failure.id && (
                        <div className="admin-failure-details" style={{ flexBasis: '100%' }}>
                          <h4>Response and generated profile</h4>
                          <p>
                            HuQ {Number(selectedFailure.scores?.huq || 0).toFixed(1)} · {levels[selectedFailure.scores?.level]?.name || 'Level unavailable'} ·
                            {' '}{selectedFailure.language || 'unknown'} · {selectedFailure.version === 'quick' ? 'Unofficial preview' : 'Official'}
                          </p>
                          <div className="admin-ops-list">
                            {(selectedFailure.scores?.values || []).map((score) => (
                              <div className="admin-ops-row" key={score.key}>
                                <b>{score.name}</b>
                                <small>Score {score.score} · quotient {Number(score.quotient || 0).toFixed(2)} · {levels[score.level]?.name || 'Level unavailable'}</small>
                                {score.aspects && (
                                  <small>Aspect scores: {score.aspects.join(', ')}</small>
                                )}
                              </div>
                            ))}
                          </div>
                          <h4>Answers</h4>
                          <div className="admin-ops-list">
                            {(selectedFailure.answers || []).map((answer, index) => {
                              const question = selectedFailure.version === 'quick' ? quickQuestions[index] : questions[index];
                              const answerOption = options.find((option) => option.marks === answer);
                              return (
                                <div className="admin-ops-row" key={`${failure.id}-${index}`}>
                                  <b>{index + 1}. {question?.text || 'Question unavailable'}</b>
                                  <small>{values.find((value) => value.key === question?.value)?.name || 'Value unavailable'} · {answerOption?.label || `Answer ${answer}`}</small>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              ) : <p>No reported failed saves.</p>}

              <p className="admin-owner-note">A failed save can be reported to this panel only after the browser can reach the API and MongoDB. Until then, the response is held in that browser session and retry reporting runs when it is online.</p>
              <div className="admin-submissions-pagination">
                <span>Page {failedSaves.pagination.page} of {Math.max(failedSaves.pagination.totalPages, 1)}</span>
                <div>
                  <button
                    className="btn ghost"
                    type="button"
                    disabled={busy || failedSavesPage <= 1}
                    onClick={() => setFailedSavesPage((page) => page - 1)}
                  >Previous</button>
                  <button
                    className="btn ghost"
                    type="button"
                    disabled={busy || failedSavesPage >= failedSaves.pagination.totalPages}
                    onClick={() => setFailedSavesPage((page) => page + 1)}
                  >Next</button>
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {activePanel === 'audit' && (
        <div className="admin-audit-panel">
          <div className="admin-ops-heading">
            <div>
              <h3>Audit history</h3>
              <p>Record access, searches, exports, privacy requests, retries and settings changes.</p>
            </div>
            <button className="btn ghost" type="button" onClick={loadAudit}>Refresh</button>
          </div>
          {!audit ? <p role="status">Loading audit history…</p> : audit.events.length ? (
            <div className="admin-ops-list">
              {audit.events.map((event) => (
                <div className="admin-ops-row" key={event._id}>
                  <div>
                    <b>{event.action} · {event.outcome}</b>
                    <small>{event.actorEmail} ({event.actorRole}) · {event.targetSubmissionId || 'No single record'} · {new Date(event.createdAt).toLocaleString()}</small>
                    {event.outcomeMessage && <small>{event.outcomeMessage}</small>}
                    {event.details?.format && <small>{event.details.format.toUpperCase()} · {event.details.identified ? 'identified' : 'anonymized'}</small>}
                  </div>
                </div>
              ))}
            </div>
          ) : <p>No audit events recorded yet.</p>}
          {audit && (
            <div className="admin-submissions-pagination">
              <span>Page {auditPage} of {Math.max(audit.pagination.totalPages, 1)}</span>
              <div>
                <button className="btn ghost" type="button" disabled={auditPage <= 1} onClick={() => setAuditPage((page) => page - 1)}>Previous</button>
                <button className="btn ghost" type="button" disabled={auditPage >= audit.pagination.totalPages} onClick={() => setAuditPage((page) => page + 1)}>Next</button>
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
