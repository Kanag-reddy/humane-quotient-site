import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { values, levels } from '../data/huqData';
import { simple } from '../data/huqSimple';
import { ValueIcon } from './Icons';
import { FlowerSVG, FlowerKey, flowerFacts, LEVEL_TAGS } from './FlowerSVG';

/* The printed / "Save as PDF" version of the profile and action plan: three A4 pages laid out like the
   HuQ sample sheet (profile, action plan, action plan in short). It is hidden on screen; the print
   stylesheet hides the app and shows only these pages. */

const f1 = (n) => (Math.round(n * 10) / 10).toFixed(1);
const byKey = (key) => values.find((v) => v.key === key);
const GROW_CARE = ['Notice one need each day.', 'Care beyond my own circle.', 'Put everyone first.'];
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function Tick({ on }) {
  return (
    <span className={`pr-tick${on ? ' on' : ''}`} role="img" aria-label={on ? 'ticked' : 'not ticked'}>
      {on && (
        <svg viewBox="0 0 16 16" aria-hidden="true">
          <path d="M3.2 8.6l3 3 6.6-7" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      )}
    </span>
  );
}

function Icon({ k, size = 22 }) {
  return (
    <span className="pr-ic" aria-hidden="true">
      <ValueIcon name={k} size={size} color="#850500" />
    </span>
  );
}

function Rosette({ size = 18 }) {
  const petal = 'M0,0C5,-5 5,-11 0,-16C-5,-11 -5,-5 0,0Z';
  return (
    <svg viewBox="-17 -17 34 34" width={size} height={size} aria-hidden="true">
      {Array.from({ length: 8 }, (_, k) => <path key={`a${k}`} transform={`rotate(${k * 45})`} d={petal} fill="#E4BFB4" />)}
      {Array.from({ length: 8 }, (_, k) => <path key={`b${k}`} transform={`rotate(${k * 45 + 22.5}) scale(.66)`} d={petal} fill="#D9A79A" />)}
      <circle r="2.7" fill="#FFFDE9" />
    </svg>
  );
}

function PageHead({ title, subtitle }) {
  return (
    <>
      <header className="pr-head">
        <div>
          <span className="pr-kicker">Humane Quotient</span>
          <h1>{title}</h1>
          {subtitle && <p>{subtitle}</p>}
        </div>
        <img src="/img/huq-mark.webp" width="64" height="64" alt="" />
      </header>
      <div className="pr-orn" aria-hidden="true"><i /><u /><Rosette /><u /><i /></div>
    </>
  );
}

function PageFoot({ page }) {
  return (
    <footer className="pr-foot">
      <span>HuQ</span> · <span>My Profile and Action Plan</span> · <span>{`Page ${page}`}</span>
    </footer>
  );
}

function SectionTitle({ n, title, note }) {
  return (
    <div className="pr-sec">
      {n && <span className="pr-num">{n}</span>}
      <h2>{title}</h2>
      {note && <em>{note}</em>}
    </div>
  );
}

/* A page whose words need more room than the sheet (longer scripts such as Tamil or Malayalam) is set a
   little smaller as a whole, never cut off at the bottom. */
function fitPage(page) {
  page.style.removeProperty('--k');
  let k = 1;
  for (let i = 0; i < 16; i++) {
    if (page.scrollHeight - page.clientHeight <= 1) break;
    const step = Math.max(0.9, Math.pow((page.clientHeight - 2) / page.scrollHeight, 0.7));
    if (k * step < 0.62) break;
    k *= step;
    page.style.setProperty('--k', k.toFixed(3));
  }
}

function useFitPages(ref, deps) {
  useEffect(() => {
    const root = ref.current;
    if (!root) return undefined;
    let frame = 0;
    let fitting = false;
    const run = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        fitting = true;
        root.querySelectorAll('.pr-page').forEach(fitPage);
        fitting = false;
      });
    };
    run();
    const observer = new MutationObserver(() => { if (!fitting) run(); });
    observer.observe(root, { childList: true, characterData: true, subtree: true });
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(run).catch(() => {});
    window.addEventListener('beforeprint', run);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener('beforeprint', run);
    };
  }, deps); // eslint-disable-line react-hooks/exhaustive-deps
}

export function PrintReport({ result, name }) {
  const rootRef = useRef(null);
  useFitPages(rootRef, [result, name]);
  if (!result || !result.values || typeof document === 'undefined') return null;

  const facts = flowerFacts(result);
  const cleanName = String(name || '').trim();
  const strongest = facts.allEqual ? [] : facts.strongest.map(byKey).filter(Boolean);
  // names stay separate text nodes so each one is translated
  const strongText = facts.allEqual
    ? 'All eight, equally'
    : strongest.map((v, i) => <React.Fragment key={v.key}>{i > 0 && ' & '}{v.name}</React.Fragment>);
  const grow = facts.growKey ? byKey(facts.growKey) : null;
  const growText = grow ? grow.name : 'Any value I choose';
  const planValue = grow || strongest[0] || values[0];
  const isQuick = result.version === 'quick';

  const pages = (
    <div className="print-report" aria-hidden="true" ref={rootRef}>
      {/* ---------- Page 1: HuQ Profile ---------- */}
      <article className="pr-page pr-p1">
        <PageHead title={cleanName ? `${cleanName} HuQ Profile` : 'My HuQ Profile'} subtitle="How far does my care reach?" />

        <div className="pr-hero">
          <div className="pr-flower">
            <FlowerSVG result={result} animated={false} large />
            <FlowerKey result={result} showLevels={false} compact />
          </div>
          <div className="pr-right">
            <div className="pr-two">
              <div className="pr-box">
                <span className="pr-lab">My HuQ score</span>
                <b className="pr-big">{f1(result.huq)}</b>
                <small>out of 10</small>
              </div>
              <div className="pr-box">
                <span className="pr-lab">My total</span>
                <b className="pr-big">{result.total}</b>
                <small>out of 480</small>
              </div>
            </div>
            <p className="pr-lab pr-lab-red">My care level · tick one</p>
            <div className="pr-levels">
              {simple.levels.map((lv, i) => (
                <div key={lv.name} className={`pr-lvl${i === result.level ? ' on' : ''}`}>
                  <div className={`pr-chip c${i}`}>{LEVEL_TAGS[i]}</div>
                  <div className="pr-lvl-text">
                    <p><b>{levels[i].name}</b> <small>{`HuQ ${lv.total}`}</small></p>
                    <p>{lv.who}</p>
                  </div>
                  <div className="pr-lvl-tick"><Tick on={i === result.level} /></div>
                </div>
              ))}
            </div>
            <div className="pr-two">
              <div className="pr-box">
                <span className="pr-lab">My strongest value</span>
                <b className="pr-fill">{strongText}</b>
              </div>
              <div className="pr-box">
                <span className="pr-lab">I want to grow in</span>
                <b className="pr-fill">{growText}</b>
              </div>
            </div>
          </div>
        </div>

        <SectionTitle title="Humane Values" note={isQuick ? 'Quick preview: each value scaled to 60.' : 'Each value: 12 answers, scored 1 to 5.'} />
        <table className="pr-table pr-values">
          <thead>
            <tr>
              <th aria-label="Icon" />
              <th className="l">Value</th>
              <th>Score<small>out of 60</small></th>
              {simple.levels.map((lv, i) => (
                <th key={lv.name} className={`lv c${i}`}>{levels[i].name}<small>{lv.range}</small></th>
              ))}
            </tr>
          </thead>
          <tbody>
            {result.values.map((v) => {
              const def = byKey(v.key);
              return (
                <tr key={v.key}>
                  <td className="ic"><Icon k={v.key} /></td>
                  <td className="l"><b>{def.name}</b><small>{simple.values[v.key].meaning}</small></td>
                  <td className="sc"><b>{v.score}</b> <small>/ 60</small></td>
                  {[0, 1, 2].map((k) => <td key={k} className="tk"><Tick on={v.level === k} /></td>)}
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr>
              <td colSpan={2} className="l"><b>My HuQ total</b></td>
              <td className="sc"><b>{result.total}</b> <small>/ 480</small></td>
              <td colSpan={3} className="formula">
                <span>Total ÷ 48 = my score out of 10</span> <b>{`= ${f1(result.huq)}`}</b>
              </td>
            </tr>
          </tfoot>
        </table>
        <p className="pr-strip">{simple.disclaimer}</p>
        <PageFoot page={1} />
      </article>

      {/* ---------- Page 2: My HuQ Action Plan ---------- */}
      <article className="pr-page pr-p2">
        <PageHead title="My HuQ Action Plan" subtitle="Small steps. Every week." />

        <SectionTitle n="1" title="My strength" />
        <div className="pr-strength">
          <div className="pr-box">
            <span className="pr-lab">My strongest value</span>
            <b className="pr-fill">{strongText}</b>
          </div>
          <span className="pr-arrow" aria-hidden="true">→</span>
          <div className="pr-box">
            <span className="pr-lab">Then</span>
            <b className="pr-sent">I will use it to grow my other values.</b>
          </div>
        </div>

        <SectionTitle n="2" title="One small step for each value" note="Tip: start with the value I want to grow most." />
        <table className="pr-table pr-steps">
          <thead>
            <tr>
              <th aria-label="Icon" />
              <th className="l">Value</th>
              <th className="l">My small step</th>
              <th>Done</th>
            </tr>
          </thead>
          <tbody>
            {values.map((v) => (
              <tr key={v.key} className={grow && grow.key === v.key ? 'focus' : ''}>
                <td className="ic"><Icon k={v.key} size={18} /></td>
                <td className="l vn"><b>{v.name}</b></td>
                <td className="l">{simple.values[v.key].step}</td>
                <td className="tk"><Tick on={false} /></td>
              </tr>
            ))}
          </tbody>
        </table>

        <SectionTitle n="3" title="Grow my care" />
        <div className="pr-care">
          {simple.levels.map((lv, i) => (
            <div key={lv.name} className={`pr-care-col${i === result.level ? ' on' : ''}`}>
              <div className={`pr-care-head c${i}`}>
                <b>{LEVEL_TAGS[i]}</b>
                <span>{levels[i].name}</span>
              </div>
              <div className="pr-care-body">
                <p>{GROW_CARE[i]}</p>
                <p className="here"><Tick on={i === result.level} /> <b>I am here</b></p>
              </div>
            </div>
          ))}
        </div>

        <SectionTitle n="4" title="My plan this week" />
        <div className="pr-plan">
          <div className="pl"><label>The value I will grow</label><span className="ln">{planValue.name}</span></div>
          <div className="pl"><label>My small step</label><span className="ln">{simple.values[planValue.key].step}</span></div>
          <div className="pl"><label>When I will do it</label><span className="ln" /></div>
          <div className="pl wk">
            <label>Did I do my step?<small>Tick each day.</small></label>
            <div className="days">
              {DAYS.map((d) => (
                <span key={d} className="dy"><b>{d}</b><Tick on={false} /></span>
              ))}
            </div>
          </div>
        </div>
        <p className="pr-strip"><span>Take the test again in 3 months.</span> · <span>{simple.disclaimer}</span></p>
        <PageFoot page={2} />
      </article>

      {/* ---------- Page 3: Action plan in short ---------- */}
      <article className="pr-page pr-p3">
        <PageHead title={cleanName ? `${cleanName}’s Action Plan` : 'My Action Plan'} />
        <div className="pr-cards">
          {values.map((v) => {
            const mine = strongest.some((s) => s.key === v.key);
            const sv = simple.values[v.key];
            return (
              <div key={v.key} className={`pr-card${mine ? ' mine' : ''}`}>
                <div className="hd">
                  <Icon k={v.key} size={24} />
                  <div>
                    <span className="pr-lab"><Tick on={mine} /> <span>If my strength is</span></span>
                    <h3>{v.name}</h3>
                    <i>{sv.line}</i>
                  </div>
                </div>
                <table>
                  <tbody>
                    {values.filter((x) => x.key !== v.key).map((x) => (
                      <tr key={x.key}>
                        <th>{x.name}</th>
                        <td>{sv.acts[x.key]}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
          })}
        </div>
        <p className="pr-strip">Tip: do one activity a week, starting with my lowest score.</p>
        <PageFoot page={3} />
      </article>
    </div>
  );

  return createPortal(pages, document.body);
}
