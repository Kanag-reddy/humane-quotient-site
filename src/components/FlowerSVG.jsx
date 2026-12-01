import React, { useEffect, useRef } from 'react';
import { values, levels } from '../data/huqData';
import { simple } from '../data/huqSimple';
import { ValueIcon } from './Icons';

/* The HuQ flower, drawn like the HuQ logo: one petal per value, all the same size.
   The colour of the inner petal shows the level for that value; the score sits next to each value's icon.
   (Petals no longer grow or shrink with the score.) */

const FL = { R0: 14, OUT: 190, OW: 65, IN: 129, IW: 44, CEN: 50, BR: 252, BAD: 31 };
const VIEWBOX = '-372 -352 744 704';
const PALE = '#C4453B';
export const STAR = 'M0,-9 2.6,-3 9,-2.5 4.2,1.8 5.6,8 0,4.7 -5.6,8 -4.2,1.8 -9,-2.5 -2.6,-3Z';
export const ARROW = 'M-4.6,4.6 L4.4,-4.4 M-1.2,-4.6 H4.6 V1.2';
export const LEVEL_TAGS = ['I', 'WE', 'ALL'];

function petalPath(r0, L, w) {
  const d = L - r0;
  return `M0,${-r0} C${w},${-(r0 + d * 0.22)} ${w * 0.95},${-(r0 + d * 0.78)} 0,${-L} C${-w * 0.95},${-(r0 + d * 0.78)} ${-w},${-(r0 + d * 0.22)} 0,${-r0}Z`;
}

function polar(r, i) {
  const a = (i * Math.PI) / 4;
  return [r * Math.sin(a), -r * Math.cos(a)];
}

const f1 = (n) => (Math.round(n * 10) / 10).toFixed(1);

/* strongest values (none when all eight are equal) and the one value with the most room to grow */
export function flowerFacts(result) {
  const scores = result.values.map((v) => v.score);
  const min = Math.min(...scores);
  const max = Math.max(...scores);
  const allEqual = min === max;
  return {
    allEqual,
    strongest: allEqual ? [] : (result.strongest || []),
    growKey: allEqual ? null : result.values.find((v) => v.score === min)?.key || null
  };
}

/* shrink any label that would run past the edge of the picture or into its neighbour (long words, other scripts) */
function fitLabels(svg) {
  svg.querySelectorAll('text.fl-nm, text.fl-sc').forEach((t) => {
    if (!t.dataset.fs) t.dataset.fs = t.getAttribute('font-size') || '22';
    t.setAttribute('font-size', t.dataset.fs);
    const x = Math.abs(Number(t.getAttribute('x')) || 0);
    const avail = 2 * Math.min(372 - x - 8, 118);
    const w = t.getComputedTextLength ? t.getComputedTextLength() : 0;
    if (w > avail) t.setAttribute('font-size', ((t.dataset.fs * avail) / w).toFixed(1));
  });
}

export function FlowerSVG({ result, onReplay, isBlooming = true, animated = true, large = false }) {
  const svgRef = useRef(null);

  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return undefined;
    let frame = 0;
    const run = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => fitLabels(svg));
    };
    run();
    const observer = new MutationObserver(run);
    observer.observe(svg, { childList: true, characterData: true, subtree: true });
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(run).catch(() => {});
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [result]);

  if (!result || !result.values) return null;

  const facts = flowerFacts(result);
  const cls = (name) => (animated ? name : undefined);
  const delay = (t) => (animated ? { animationDelay: `${t.toFixed(2)}s` } : undefined);
  const nameSize = large ? 26 : 22;
  const scoreSize = large ? 20.5 : 17.5;

  return (
    <svg
      ref={svgRef}
      className={animated ? `bloom ${isBlooming ? 'go' : ''}` : 'rp-bloom'}
      viewBox={VIEWBOX}
      role="img"
      aria-label={`Your HuQ flower: one petal for each of the eight values, all the same size. The colour of the inner petal shows your level for that value. Your overall HuQ is ${f1(result.huq)} out of 10.`}
      onClick={onReplay}
      style={{ cursor: onReplay ? 'pointer' : 'default' }}
    >
      {onReplay && <title>Click to watch the flower bloom again</title>}
      <circle className={cls('bring')} r={FL.BR} fill="none" stroke="#D5BDAF" strokeWidth="1.4" strokeDasharray="2 8" />

      <g className={cls('bsway')}>
        {result.values.map((v, i) => (
          <g key={`out-${v.key}`} transform={`rotate(${i * 45})`}>
            <g className={cls('bt')} style={delay(0.15 + i * 0.06)}>
              <path d={petalPath(FL.R0, FL.OUT, FL.OW)} fill={PALE} fillOpacity="0.3" />
            </g>
          </g>
        ))}
        {result.values.map((v, i) => (
          <g key={`in-${v.key}`} transform={`rotate(${i * 45})`}>
            <g className={cls('bp')} style={delay(0.6 + i * 0.07)}>
              <path d={petalPath(FL.R0, FL.IN, FL.IW)} fill={levels[v.level].color} fillOpacity="0.93" />
            </g>
          </g>
        ))}
      </g>

      {result.values.map((v, i) => {
        const color = levels[v.level].color;
        const [nx, ny] = polar(FL.BR, i);
        const [ax, ay] = polar(FL.OUT + 8, i);
        const [bx, by] = polar(FL.BR - FL.BAD - 3, i);
        const isTop = facts.strongest.includes(v.key);
        const isGrow = !isTop && facts.growKey === v.key;
        return (
          <g key={`badge-${v.key}`} className={cls('bl')} style={delay(1.0 + i * 0.06)}>
            <path d={`M${ax.toFixed(1)},${ay.toFixed(1)} L${bx.toFixed(1)},${by.toFixed(1)}`} stroke={color} strokeWidth="3" strokeLinecap="round" opacity="0.75" />
            <circle cx={nx.toFixed(1)} cy={ny.toFixed(1)} r={FL.BAD} fill="#FFFDE9" stroke={color} strokeWidth="3.6" />
            <g transform={`translate(${(nx - 20).toFixed(1)},${(ny - 20).toFixed(1)})`}>
              <ValueIcon name={v.key} size={40} color="#850500" />
            </g>
            {(isTop || isGrow) && (
              <g transform={`translate(${(nx + 23).toFixed(1)},${(ny - 23).toFixed(1)})`}>
                <g className={cls('bs')} style={delay(1.5 + i * 0.07)}>
                  <circle r="13" fill="#FFFDE9" stroke="#470500" strokeWidth="1.4" />
                  {isTop ? (
                    <path transform="scale(.95)" d={STAR} fill="#E0AC27" stroke="#470500" strokeWidth="1.3" strokeLinejoin="round" />
                  ) : (
                    <path transform="scale(.95)" d={ARROW} fill="none" stroke="#470500" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" />
                  )}
                </g>
              </g>
            )}
          </g>
        );
      })}

      {result.values.map((v, i) => {
        const def = values.find((x) => x.key === v.key);
        const [nx, ny] = polar(FL.BR, i);
        const up = i === 0 || i === 1 || i === 7;
        const yName = up ? ny - FL.BAD - 34 : ny + FL.BAD + 24;
        const yScore = up ? ny - FL.BAD - 12 : ny + FL.BAD + 46;
        return (
          <g key={`label-${v.key}`} className={cls('bl')} style={delay(1.2 + i * 0.06)}>
            <text
              x={nx.toFixed(1)}
              y={yName.toFixed(1)}
              textAnchor="middle"
              className="fl-nm"
              fontFamily="'Cormorant Garamond', Georgia, serif"
              fontWeight="600"
              fontSize={nameSize}
              letterSpacing=".6"
              fill="#470500"
            >
              {def ? def.name : v.name}
            </text>
            <text
              x={nx.toFixed(1)}
              y={yScore.toFixed(1)}
              textAnchor="middle"
              className="fl-sc"
              fontFamily="Jost, Arial, sans-serif"
              fontWeight="600"
              fontSize={scoreSize}
              fill="#8A6528"
            >
              <tspan>{`${v.score} / 60 · `}</tspan>
              <tspan fontWeight="500" fill="#A8450F">{LEVEL_TAGS[v.level]}</tspan>
            </text>
          </g>
        );
      })}

      <g className={cls('bc')}>
        <circle r={FL.CEN} fill="#FFFDE9" stroke="#B3202D" strokeWidth="3.2" />
        <text y="7" textAnchor="middle" fontFamily="'Cormorant Garamond', Georgia, serif" fontWeight="600" fontSize="34" fill="#850500">
          {f1(result.huq)}
        </text>
        <text y="22" textAnchor="middle" fontFamily="Jost, Arial, sans-serif" fontWeight="600" fontSize="9" letterSpacing="1" fill="#470500">
          HuQ / 10
        </text>
      </g>
    </svg>
  );
}

/* How to read the flower: a short note and a key, shown under it on the page and in the printout */
export function FlowerKey({ result, showLevels = true, compact = false }) {
  const facts = flowerFacts(result);
  return (
    <div className={`fl-key${compact ? ' compact' : ''}`}>
      <p className="fl-how">
        <b>How to read this flower.</b> Like the HuQ logo, it has one petal for each value, all the same size. The colour of the inner petal shows my level for that value (I, WE or ALL). Next to each icon is my score out of 60. The centre shows my overall HuQ out of 10.
      </p>
      <ul aria-label="Key to the flower">
        {showLevels && levels.map((level, i) => (
          <li key={level.key}>
            <i className="sw" style={{ background: level.color, color: level.ink }}>{LEVEL_TAGS[i]}</i>
            <span>
              <b>{level.name}</b>
              <small>{simple.levels[i].range}</small>
            </span>
          </li>
        ))}
        {!facts.allEqual && (
          <li>
            <svg className="ky" viewBox="-14 -14 28 28" aria-hidden="true">
              <circle r="13" fill="#FFFDE9" stroke="#470500" strokeWidth="1.4" />
              <path transform="scale(.95)" d={STAR} fill="#E0AC27" stroke="#470500" strokeWidth="1.3" strokeLinejoin="round" />
            </svg>
            <span>
              <b>Strongest value</b>
              <small>the star by the icon</small>
            </span>
          </li>
        )}
        {facts.growKey && (
          <li>
            <svg className="ky" viewBox="-14 -14 28 28" aria-hidden="true">
              <circle r="13" fill="#FFFDE9" stroke="#470500" strokeWidth="1.4" />
              <path transform="scale(.95)" d={ARROW} fill="none" stroke="#470500" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <span>
              <b>Room to grow</b>
              <small>the arrow by the icon</small>
            </span>
          </li>
        )}
        <li>
          <svg className="ky" viewBox="-14 -14 28 28" aria-hidden="true">
            <circle r="12" fill="#FFFDE9" stroke="#B3202D" strokeWidth="2.6" />
            <circle r="4" fill="#850500" />
          </svg>
          <span>
            <b>Centre</b>
            <small>my overall HuQ, out of 10</small>
          </span>
        </li>
      </ul>
    </div>
  );
}
