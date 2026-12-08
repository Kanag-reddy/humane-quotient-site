import React, { useState, useEffect, useRef } from 'react';
import confetti from 'canvas-confetti';
import { useTest } from '../context/TestContext';
import { useAuth } from '../context/AuthContext';
import { values, quickQuestions, levels, VALUE_MIN, VALUE_MAX, TOTAL_MIN, TOTAL_MAX, huqAssessment } from '../data/huqData';
import { FlowerSVG, FlowerKey } from '../components/FlowerSVG';
import { PrintReport } from '../components/PrintReport';
import { BudSVG } from '../components/BudSVG';
import { PetalsBackground } from '../components/PetalsBackground';
import { ValueIcon, DownloadIcon } from '../components/Icons';

const responseLabels = ['Almost Never', 'Rarely', 'Sometimes', 'Often', 'Almost Always'];

function describeResponseAverage(total, questionCount) {
  const average = total / questionCount;
  const lowerMark = Math.floor(average);
  const upperMark = Math.ceil(average);
  const interpretation = lowerMark === upperMark
    ? `closest to “${responseLabels[lowerMark - 1]}”`
    : `between “${responseLabels[lowerMark - 1]}” and “${responseLabels[upperMark - 1]}”`;

  return `${average.toFixed(1)} out of 5, ${interpretation}`;
}

/* Keep each name its own text node so the page translator can translate it. */
function joinNodes(items, separator) {
  return items.map((item, index) => (
    <React.Fragment key={index}>
      {index > 0 && separator}
      {item}
    </React.Fragment>
  ));
}

function describeScoreBand(score) {
  if (score <= 20) return 'Your answers leaned toward the lower end of the response scale.';
  if (score <= 28) return 'Your answers leaned toward the lower part of the response scale.';
  if (score <= 36) return 'Your answers clustered around the middle of the response scale.';
  if (score <= 44) return 'Your answers leaned above the middle of the response scale.';
  if (score <= 52) return 'Your answers leaned toward the upper part of the response scale.';
  return 'Your answers consistently leaned toward the upper end of the response scale.';
}

function describeAspectBand(score) {
  if (score <= 5) return 'answers leaned toward the lower end of the frequency scale';
  if (score <= 8) return 'answers were between Rarely and Sometimes on average';
  if (score <= 11) return 'answers were between Sometimes and Often on average';
  return 'answers leaned toward the upper end of the frequency scale';
}

export function ProfileView({ onGoPlan, onRetake }) {
  const { result, demographics, submissionError, isSubmitting, submitTest } = useTest();
  const { user } = useAuth();

  const [revealed, setRevealed] = useState(false);
  const [detailsExpanded, setDetailsExpanded] = useState(false);
  const [budOpen, setBudOpen] = useState(false);
  const [bloomActive, setBloomActive] = useState(false);
  const animationTimersRef = useRef([]);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' });
    return () => {
      animationTimersRef.current.forEach(clearTimeout);
      animationTimersRef.current = [];
    };
  }, []);

  useEffect(() => {
    const revealReportForPrint = () => {
      setBudOpen(true);
      setBloomActive(false);
      setRevealed(true);
      setDetailsExpanded(true);
    };
    window.addEventListener('beforeprint', revealReportForPrint);
    return () => window.removeEventListener('beforeprint', revealReportForPrint);
  }, []);

  useEffect(() => {
    if (!revealed) return undefined;

    const metrics = document.querySelectorAll('.profile-metric');
    if (!('IntersectionObserver' in window)) {
      metrics.forEach((metric) => metric.classList.add('is-visible'));
      return undefined;
    }

    const observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-visible');
          observer.unobserve(entry.target);
        }
      });
    }, { threshold: 0.35 });

    metrics.forEach((metric) => observer.observe(metric));
    return () => observer.disconnect();
  }, [revealed, result]);

  const clearAnimationTimers = () => {
    animationTimersRef.current.forEach(clearTimeout);
    animationTimersRef.current = [];
  };

  const scheduleAnimation = (callback, delay) => {
    const timer = setTimeout(callback, delay);
    animationTimersRef.current.push(timer);
  };

  const handleReveal = () => {
    clearAnimationTimers();
    setBudOpen(true);
    scheduleAnimation(() => {
      setRevealed(true);
      setBloomActive(true);
      if (result && result.level >= 1) {
        confetti({
          particleCount: 12,
          spread: 60,
          origin: { y: 0.6 },
          colors: ['#E0AC27', '#C97F1C', '#A8450F', '#850500', '#FFFDE9']
        });
      }
    }, 500);
  };

  const handleReplayBloom = () => {
    clearAnimationTimers();
    setBloomActive(false);
    scheduleAnimation(() => setBloomActive(true), 150);
  };

  const handleRetrySave = () => {
    submitTest().catch((error) => {
      console.error('Could not retry saving the test response.', error);
    });
  };

  if (!result) {
    return (
      <div className="state-page">
        <div className="wrap">
          <div className="state state-empty">
            <div className="state-logo">
              <img className="state-mark" src="/img/huq-mark.webp" width="120" height="120" alt="" />
            </div>
            <span className="eyebrow">No data yet</span>
            <h1>Your profile is waiting for your answers</h1>
            <p className="lead">
              Your profile appears here once you have completed a test. Choose the Full or Beta test to begin.
            </p>
            <div className="state-actions">
              <button className="btn primary" onClick={onRetake}>
                Begin the test →
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const currentLevel = levels[result.level];
  const isQuick = result.version === 'quick';
  const strongestKeys = result.strongest || [];
  const topValues = strongestKeys.map((k) => values.find((v) => v.key === k)).filter(Boolean);
  const primaryTop = topValues[0] || values[0];
  const scoredValues = result.values
    .map((score) => ({ ...score, definition: values.find((value) => value.key === score.key) }))
    .filter((score) => score.definition);
  const sortedValues = [...scoredValues].sort((a, b) => b.score - a.score);
  const lowestScore = Math.min(...scoredValues.map((value) => value.score));
  const highestScore = Math.max(...scoredValues.map((value) => value.score));
  const growthValues = scoredValues.filter((value) => value.score === lowestScore);
  const levelCounts = levels.map((level, index) => ({
    ...level,
    count: scoredValues.filter((value) => value.level === index).length
  }));
  const currentLevelCount = levelCounts[result.level]?.count || 0;
  const formatValueNames = (items) => joinNodes(items.map((item) => item.definition.name), ', ');

  const totalPct = Math.max(0, Math.min(100, ((result.total - TOTAL_MIN) / (TOTAL_MAX - TOTAL_MIN)) * 100));

  const displayName = demographics.name || (user && user.name) || 'Your';

  return (
    <div className={`profile-report-page${revealed ? '' : ' profile-locked'}`}>
      <section className="prof-hero huq-hero--art">
        <PetalsBackground />

        <div className="wrap">
          <span className="eyebrow huq-eyebrow huq-eyebrow--pill">Your Humane Quotient Profile</span>
          <h1 className="huq-hero-title">{displayName === 'Your' ? 'Your HuQ' : `${displayName}’s HuQ`}</h1>

          {!revealed ? (
            <div className="hx hx-wait">
              <p className="d">Your results are ready. Open the flower below to reveal them.</p>
            </div>
          ) : (
            <div className="hx hx-res">
              <span className="lvl" style={{ background: currentLevel.color, color: currentLevel.ink }}>
                {currentLevel.name} is your priority
              </span>
            </div>
          )}
        </div>
      </section>

      {/* Profile results and full report */}
      <div className="wrap pull profile-results-wrap">
        <div className={`big-card fl-card profile-results-card ${!revealed ? 'locked' : ''}`} id="flCard">
          {isSubmitting && !submissionError && (
            <div className="note submission-warning" role="status">
              <p>Saving your test response…</p>
            </div>
          )}
          {submissionError && (
            <div className="note submission-warning" role="alert">
              <p>Your profile is available in this browser session, but we could not save your test response.</p>
              <button className="btn ghost" type="button" onClick={handleRetrySave} disabled={isSubmitting}>
                Retry save
              </button>
            </div>
          )}
          <div className="fl-res">
            <div className="fl-flower">
              {!revealed ? (
                <button className="fl-bud-trigger" type="button" onClick={handleReveal} aria-label="Reveal your Humane Quotient profile">
                  <div className="fl-stack">
                    <BudSVG isOpen={budOpen} />
                  </div>
                </button>
              ) : (
                <div className="fl-stack">
                  <FlowerSVG result={result} onReplay={handleReplayBloom} isBlooming={bloomActive} large />
                </div>
              )}
            </div>

            {revealed && (
              <div className="profile-score-panel">
                <span className="eyebrow">Your Humane Quotient</span>
                <div className="profile-score">
                  <b>{(Math.round(result.huq * 10) / 10).toFixed(1)}</b>
                  <span>/ 10</span>
                </div>
                <p>{huqAssessment[result.level]}</p>
              </div>
            )}
          </div>

          {revealed && (
            <div className="profile-details-card">
              <div className="legend fl-keywrap">
                <FlowerKey result={result} />
              </div>

              <div className="fl-details">
                <div className="strong">
                  <span className="eyebrow">
                    Your strongest quotient{topValues.length > 1 ? 's' : ''}
                  </span>
                  <h3>{joinNodes(topValues.map((v) => v.name), ' & ')}</h3>
                  <div className="fc">
                    {joinNodes(topValues.map((v) => v.facet), ' · ')} — {(Math.round((result.max / 6) * 10) / 10).toFixed(1)}/10
                  </div>
                  <p>
                    {topValues.length > 1 ? 'You are equally strong across these values. ' : ''}
                    {primaryTop.leverage}
                  </p>
                </div>

                <h3 className="profile-metrics-heading">Your values</h3>
                <div className="profile-metrics">
                  {sortedValues.map((v) => {
                    const valDef = values.find((x) => x.key === v.key);
                    const quotient = Math.max(0, Math.min(10, v.quotient));
                    const circumference = 2 * Math.PI * 42;
                    const progressOffset = circumference * (1 - quotient / 10);
                    const displayQuotient = (Math.round(quotient * 10) / 10).toFixed(1);

                    return (
                      <div
                        key={v.key}
                        className="profile-metric"
                        style={{
                          '--progress-offset': `${progressOffset}px`,
                          '--level-accent': levels[v.level].color
                        }}
                        role="img"
                        aria-label={`${valDef.name}: ${displayQuotient} out of 10`}
                      >
                        <div className="profile-metric-gauge" aria-hidden="true">
                          <svg viewBox="0 0 100 100">
                            <circle className="profile-metric-track" cx="50" cy="50" r="42" />
                            <circle className="profile-metric-progress" cx="50" cy="50" r="42" />
                          </svg>
                          <span className="profile-metric-icon">
                            <ValueIcon name={v.key} size={34} />
                          </span>
                          <b className="profile-metric-score">{displayQuotient}</b>
                        </div>
                        <b className="profile-metric-name">{valDef.name}</b>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {revealed && (
            <section className="profile-strength">
              <span className="eyebrow">Characteristics of humaneness</span>
              <h2>What your strength looks like</h2>
              <div className="chars">
                {topValues.slice(0, 2).map((v) => (
                  <article key={v.key} className="profile-characteristic">
                    <h3>{v.name} · {v.facet}</h3>
                    <ul>
                      {v.traits.map((trait, index) => (
                        <li key={index}>{trait}</li>
                      ))}
                    </ul>
                  </article>
                ))}
              </div>
            </section>
          )}

          {revealed && (
            <div className="profile-report-controls">
              <button className="btn ghost" onClick={() => window.print()}>
                <DownloadIcon size={16} /> Download / Save as PDF
              </button>
              <button
                className="btn primary"
                type="button"
                aria-expanded={detailsExpanded}
                aria-controls={detailsExpanded ? 'profile-expanded-content' : undefined}
                onClick={() => setDetailsExpanded((expanded) => !expanded)}
              >
                {detailsExpanded ? 'View less ↑' : 'View more ↓'}
              </button>
            </div>
          )}

          {revealed && detailsExpanded && (
            <>
              <div className="huq-divider" aria-hidden="true"></div>
              <section className="profile-expanded-content" id="profile-expanded-content">
                <div className="personal-report" aria-labelledby="personal-report-heading">
              <span className="eyebrow">Your HuQ report</span>
              <h2 id="personal-report-heading">A closer look at your results</h2>
              <p className="personal-report-intro">
                This report reflects your answers in this assessment. It is a snapshot for self-reflection—not a fixed personality type, diagnosis, or judgment.
              </p>
              <div className="report-grid">
                <article className="report-card">
                  <span className="report-label">Your overall picture</span>
                  <h3>{currentLevel.name}</h3>
                  <p>
                    Your HuQ is {(Math.round(result.huq * 10) / 10).toFixed(1)}/10 ({result.total}/480). {currentLevelCount} of your eight value scores {currentLevelCount === 1 ? 'is' : 'are'} in this care band.
                  </p>
                  <p>
                    Across the eight values, your scores range from {lowestScore} to {highestScore} out of 60.
                  </p>
                </article>

                <article className="report-card">
                  <span className="report-label">Your strongest pattern</span>
                  <h3>{joinNodes(topValues.map((value) => value.name), ' & ')}</h3>
                  <p>
                    {topValues.length > 1 ? 'These values are tied for your highest score. ' : ''}
                    {primaryTop.leverage} The related value reports below show the reflection areas that contributed to each score.
                  </p>
                </article>

                <article className="report-card">
                  <span className="report-label">A place to grow</span>
                  <h3>{formatValueNames(growthValues)}</h3>
                  <p>
                    {growthValues.length > 1 ? 'These values are tied for your lowest score. ' : ''}
                    This is a useful place to begin exploring small, practical changes. A lower score is not a flaw; it points to an area your answers rated differently in this snapshot.
                  </p>
                </article>

                <article className="report-card">
                  <span className="report-label">Your eight-value spread</span>
                  <h3>{highestScore - lowestScore === 1 ? '1 point between highest and lowest' : `${highestScore - lowestScore} points between highest and lowest`}</h3>
                  <p>
                    <span>Highest:</span> {formatValueNames(scoredValues.filter((value) => value.score === highestScore))}. <span>Lowest:</span> {formatValueNames(growthValues)}.{' '}
                    <span>{isQuick ? 'Compare each value’s two reflection areas below to see where those scores came from.' : 'Compare each value’s four reflection areas below to see where those scores came from.'}</span>
                  </p>
                </article>
              </div>
              <p className="report-level-summary">
                <span>Across your eight quotients:</span>{' '}
                {joinNodes(levelCounts.filter((level) => level.count > 0).map((level) => (
                  <React.Fragment key={level.key}>{level.count} <span>{level.name}</span></React.Fragment>
                )), ' · ')}.
              </p>
            </div>

            {/* Journey Spectrum */}
            <div className="profile-report-block">
              <h2>Your journey from Self-Care to Universal Care</h2>
              <p style={{ color: '#6b3a33', marginBottom: '16px' }}>
                Overall HuQ score <b>{result.total}</b> out of 480. The marker indicates where your care currently rests on the Evolution of Care.
              </p>

              <div className="spectrum" role="img" aria-label={`HuQ Total ${result.total}: Between Self-Care, Socio-Care, and Universal Care`}>
                <div className="zones">
                  <span className="z z1" style={{ width: '34.4%' }}>Self-Care</span>
                  <span className="z z2" style={{ width: '33.3%' }}>Socio-Care</span>
                  <span className="z z3" style={{ width: '32.3%' }}>Universal Care</span>
                </div>
                <div className="mk go" style={{ '--pct': `${totalPct}%`, left: `${totalPct}%` }}>
                  <b>{result.total}</b>
                  <i />
                </div>
              </div>
            </div>

            {/* Quotient Cards */}
            <div style={{ marginTop: '56px' }}>
              <span className="eyebrow">Quotient by quotient</span>
              <h2>Where you stand on each value</h2>
              <p style={{ maxWidth: '62ch' }}>
                Each quotient is scored out of 60 and shown out of 10. Scores of 12–28 reflect <b>Self-Care</b>, 29–44 <b>Socio-Care</b>, and 45–60 <b>Universal Care</b>.
              </p>
            </div>

            <div className="vgrid">
              {sortedValues.map((v) => {
                const def = v.definition;
                const isTop = strongestKeys.includes(v.key);
                const l = levels[v.level];
                const cardPct = Math.max(0, Math.min(100, ((v.score - VALUE_MIN) / (VALUE_MAX - VALUE_MIN)) * 100));
                const aspectScores = isQuick
                  ? Array.from(new Set(
                      quickQuestions.filter((question) => question.value === v.key).map((question) => question.aspect)
                    )).map((name) => {
                      const index = Array.from(new Set(
                        quickQuestions.filter((question) => question.value === v.key).map((question) => question.aspect)
                      )).indexOf(name);
                      return { name, score: v.aspects?.[index] || 0 };
                    })
                  : def.aspects.map((aspect, index) => ({
                      name: aspect.name,
                      score: v.aspects?.[index] || 0
                    }));
                const highestAspect = Math.max(...aspectScores.map((aspect) => aspect.score));
                const lowestAspect = Math.min(...aspectScores.map((aspect) => aspect.score));
                const leadingAspects = aspectScores.filter((aspect) => aspect.score === highestAspect);
                const exploringAspects = aspectScores.filter((aspect) => aspect.score === lowestAspect);

                return (
                  <article
                    key={v.key}
                    className={`vcard ${isTop ? 'top' : ''}`}
                    style={{ '--level-accent': isTop ? 'var(--gold)' : l.color }}
                  >
                    {isTop && <span className="badge">★ Strongest</span>}
                    <header>
                      <div className="ic" style={{ background: l.color, color: l.ink }}>
                        <ValueIcon name={v.key} size={24} />
                      </div>
                      <h3>
                        {def.name}
                        <small>
                          {def.facet} · {def.code}
                        </small>
                      </h3>
                      <div className="num">
                        <b>{(Math.round(v.quotient * 10) / 10).toFixed(1)}</b>
                        <span>{v.score}/60</span>
                      </div>
                    </header>

                    <span className="lv" style={{ background: l.color, color: l.ink }}>
                      {l.name}
                    </span>

                    <div className="spectrum sm">
                      <div className="zones">
                        <span className="z z1" style={{ width: '34.4%' }} />
                        <span className="z z2" style={{ width: '33.3%' }} />
                        <span className="z z3" style={{ width: '32.3%' }} />
                      </div>
                      <div className="mk go" style={{ '--pct': `${cardPct}%`, left: `${cardPct}%` }}>
                        <b>{v.score}</b>
                        <i />
                      </div>
                    </div>

                    <p className="as">{def.assess[v.level]}</p>

                    <div className="score-narrative">
                      <h4>What this score means</h4>
                      <p>
                        {describeScoreBand(v.score)} Across {isQuick ? '4' : '12'} {def.name.toLowerCase()} statements, your average response was {describeResponseAverage(isQuick ? (v.raw || 0) : v.score, isQuick ? 4 : 12)}. HuQ describes this score band as {l.name}; this is a summary of your answers, not a comparison with other people.
                      </p>
                      <p>
                        <b>{`${def.name} through ${def.facet.toLowerCase()}:`}</b> {def.facetText}
                      </p>
                      <p>
                        <b>At this care level:</b> {def.assess[v.level]}
                      </p>
                    </div>

                    <div className="aspect-insight">
                      {highestAspect === lowestAspect ? (
                        <p>
                          <b>Your reflection areas are even:</b> {`all ${aspectScores.length} areas are rated ${highestAspect}/${isQuick ? '10' : '15'} in this value.`}
                        </p>
                      ) : (
                        <>
                          <p>
                            <b>Most present in your answers:</b> {joinNodes(leadingAspects.map((aspect) => aspect.name), ', ')} ({highestAspect}/{isQuick ? '10' : '15'}).
                          </p>
                          <p>
                            <b>Worth exploring:</b> {joinNodes(exploringAspects.map((aspect) => aspect.name), ', ')} ({lowestAspect}/{isQuick ? '10' : '15'}).
                          </p>
                        </>
                      )}
                    </div>

                    <div className="mini">
                      {aspectScores.map((aspect, k) => (
                        <div key={k}>
                          <span>{aspect.name}</span>
                          <span className="t">
                            <i style={{ width: `${(aspect.score / (isQuick ? 10 : 15)) * 100}%` }} />
                          </span>
                          <em>{aspect.score}/{isQuick ? '10' : '15'}</em>
                        </div>
                      ))}
                    </div>
                    <ul className="aspect-explanations">
                      {aspectScores.map((aspect) => (
                        <li key={aspect.name}>
                          <b>{aspect.name}:</b> {`${aspect.score}/${isQuick ? '10' : '15'} across ${isQuick ? 2 : 3} statements; average response ${describeResponseAverage(aspect.score, isQuick ? 2 : 3)}. ${describeAspectBand(aspect.score)}.`}
                        </li>
                      ))}
                    </ul>
                  </article>
                );
              })}
            </div>

            {/* Assessment Summary Table */}
            <div className="profile-report-block profile-summary-block">
              <h2>Assessment summary</h2>
              <table className="sumtable" role="table">
                <thead>
                  <tr>
                    <th>Core humane value</th>
                    <th>Score</th>
                    <th>Quotient</th>
                    <th>Care level</th>
                  </tr>
                </thead>
                <tbody>
                  {result.values.map((v, i) => (
                    <tr key={v.key}>
                      <td>
                        <b>{values[i].name}</b> <span style={{ color: 'var(--bronze)' }}>({values[i].code})</span>
                      </td>
                      <td data-label="Score">{v.score}/60</td>
                      <td data-label="Quotient">{(Math.round(v.quotient * 10) / 10).toFixed(1)}/10</td>
                      <td data-label="Care level">
                        <span className="chip" style={{ background: levels[v.level].color, color: levels[v.level].ink }}>
                          {levels[v.level].name}
                        </span>
                      </td>
                    </tr>
                  ))}
                  <tr style={{ background: 'rgba(224,172,39,0.1)' }}>
                    <td>
                      <b>Humane Quotient (HuQ)</b>
                    </td>
                    <td data-label="Score">
                      <b>{result.total}/480</b>
                    </td>
                    <td data-label="Quotient">
                      <b>{(Math.round(result.huq * 10) / 10).toFixed(1)}/10</b>
                    </td>
                    <td data-label="Care level">
                      <span className="chip" style={{ background: currentLevel.color, color: currentLevel.ink }}>
                        {currentLevel.name}
                      </span>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            {/* Action Row */}
            <div className="cta-row" style={{ marginTop: '40px' }}>
              <button className="btn primary" onClick={onGoPlan}>
                See my action plan →
              </button>

              <button className="btn ghost" onClick={onRetake}>
                Retake the test
              </button>
            </div>
            <p className="print-report-note">
              This report describes your responses at the time you completed the HuQ assessment. It is intended for personal reflection and is not a clinical diagnosis or a fixed label.
            </p>
              </section>
            </>
          )}
        </div>
      </div>

      <PrintReport result={result} name={demographics.name || (user && user.name) || ''} />
    </div>
  );
}
