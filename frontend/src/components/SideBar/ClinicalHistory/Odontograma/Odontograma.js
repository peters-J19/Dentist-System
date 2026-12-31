// Odontograma section of the Ficha Clinica page: the large read-only chart
// with a list of findings and the Observaciones, plus the editor that takes
// over the area in "focus mode" (Editar odontograma). The chart uses FDI
// numbering and draws each tooth as the classic five-surface square (top,
// right, bottom, left, centre). Surface tools paint one face; whole-tooth
// tools put a mark over the tooth. Red = por tratar, blue = realizado.
// Not saved to the database yet (there's no odontogramas table): the
// parent keeps the value in local state.
import React, { useState } from 'react';
import { LuPencil, LuX } from 'react-icons/lu';
import FichaActions from '../FichaActions';
import './Odontograma.css';

export const EMPTY_ODONTOGRAMA = { adult: {}, child: {}, obs: '' };

const ADULT = [
  [18, 17, 16, 15, 14, 13, 12, 11],
  [21, 22, 23, 24, 25, 26, 27, 28],
  [48, 47, 46, 45, 44, 43, 42, 41],
  [31, 32, 33, 34, 35, 36, 37, 38],
];
const CHILD = [
  [55, 54, 53, 52, 51],
  [61, 62, 63, 64, 65],
  [85, 84, 83, 82, 81],
  [71, 72, 73, 74, 75],
];

const TOOLS = [
  { id: 'caries', label: 'Caries', kind: 'surface', red: true },
  { id: 'rest', label: 'Restauración', kind: 'surface' },
  { id: 'corona', label: 'Corona', kind: 'whole' },
  { id: 'extraccion', label: 'Extracción indicada', kind: 'whole', red: true },
  { id: 'ausente', label: 'Ausente', kind: 'whole' },
  { id: 'borrar', label: 'Borrar', kind: 'clear' },
];
const TOOL_BY_ID = Object.fromEntries(TOOLS.map((tool) => [tool.id, tool]));

// Tooth size, gap between teeth, gap at the midline, side padding; the
// viewBox is sized for the 8-teeth-per-quadrant adult chart, and the child
// chart is centred inside it so both draw teeth at the same size.
const T = 34;
const G = 7;
const MID = 26;
const PAD = 14;
const VB_W = 2 * (8 * T + 7 * G) + MID + 2 * PAD;
const VB_H = 18 + T + 34 + T + 18;

function Swatch({ tool }) {
  const red = '#e5484d';
  const blue = '#2f6fd6';
  return (
    <svg className="odo-swatch" viewBox="0 0 18 18" aria-hidden="true">
      {tool === 'caries' && <rect x="2" y="2" width="14" height="14" rx="3" fill={red} />}
      {tool === 'rest' && <rect x="2" y="2" width="14" height="14" rx="3" fill={blue} />}
      {tool === 'corona' && <circle cx="9" cy="9" r="6.5" fill="none" stroke={blue} strokeWidth="2.4" />}
      {(tool === 'extraccion' || tool === 'ausente') && (
        <path
          d="M3 3l12 12M15 3 3 15"
          stroke={tool === 'extraccion' ? red : blue}
          strokeWidth="2.6"
          strokeLinecap="round"
        />
      )}
      {tool === 'borrar' && (
        <>
          <path
            d="m6 15-3.2-3.2c-.7-.7-.7-1.8 0-2.5l6.5-6.5c.7-.7 1.8-.7 2.5 0l3.9 3.9c.7.7.7 1.8 0 2.5L10 15"
            fill="none"
            stroke="#5b6a64"
            strokeWidth="1.8"
            strokeLinejoin="round"
          />
          <path d="M6 15h10" stroke="#5b6a64" strokeWidth="1.8" strokeLinecap="round" />
        </>
      )}
    </svg>
  );
}

function ToothChart({ teeth, dentition = 'adult', onSurfaceClick }) {
  const quads = dentition === 'child' ? CHILD : ADULT;
  const n = quads[0].length;
  const halfW = n * T + (n - 1) * G;
  const x0 = (VB_W - (2 * halfW + MID)) / 2;
  const interactive = Boolean(onSurfaceClick);

  return (
    <svg
      className={`odo-chart${interactive ? ' is-interactive' : ''}`}
      viewBox={`0 0 ${VB_W} ${VB_H}`}
      role="img"
      aria-label={dentition === 'child' ? 'Odontograma infantil' : 'Odontograma adulto'}
    >
      <line className="odo-mid" x1={VB_W / 2} y1="6" x2={VB_W / 2} y2={VB_H - 6} />
      <line className="odo-mid" x1={PAD} y1={VB_H / 2} x2={VB_W - PAD} y2={VB_H / 2} />
      {quads.map((quad, qi) =>
        quad.map((num, i) => {
          const upper = qi < 2;
          const x = qi % 2 === 0 ? x0 + i * (T + G) : x0 + halfW + MID + i * (T + G);
          const y = upper ? 18 : 18 + T + 34;
          const state = teeth[num] || {};
          const surfaces = state.s || {};
          const k = T * 0.3;
          const cls = (face) => `odo-srf${surfaces[face] ? ` is-${surfaces[face]}` : ''}`;
          const click = interactive ? (face) => () => onSurfaceClick(num, face) : () => undefined;
          return (
            <g key={num} className={state.w === 'ausente' ? 'is-gone' : undefined}>
              <polygon className={cls('t')} onClick={click('t')} points={`${x},${y} ${x + T},${y} ${x + T - k},${y + k} ${x + k},${y + k}`} />
              <polygon className={cls('r')} onClick={click('r')} points={`${x + T},${y} ${x + T},${y + T} ${x + T - k},${y + T - k} ${x + T - k},${y + k}`} />
              <polygon className={cls('b')} onClick={click('b')} points={`${x},${y + T} ${x + T},${y + T} ${x + T - k},${y + T - k} ${x + k},${y + T - k}`} />
              <polygon className={cls('l')} onClick={click('l')} points={`${x},${y} ${x},${y + T} ${x + k},${y + T - k} ${x + k},${y + k}`} />
              <rect className={cls('c')} onClick={click('c')} x={x + k} y={y + k} width={T - 2 * k} height={T - 2 * k} />
              <text className="odo-num" x={x + T / 2} y={upper ? y - 6 : y + T + 14}>
                {num}
              </text>
              {(state.w === 'ausente' || state.w === 'extraccion') && (
                <path
                  className={`odo-mark ${state.w === 'ausente' ? 'is-blue' : 'is-red'}`}
                  d={`M${x - 3} ${y - 3}L${x + T + 3} ${y + T + 3}M${x + T + 3} ${y - 3}L${x - 3} ${y + T + 3}`}
                />
              )}
              {state.w === 'corona' && (
                <circle className="odo-mark is-blue" cx={x + T / 2} cy={y + T / 2} r={T * 0.68} />
              )}
            </g>
          );
        })
      )}
    </svg>
  );
}

// One entry per marked tooth and kind, adult teeth first.
function findingsOf(value) {
  const list = [];
  ['adult', 'child'].forEach((dentition) => {
    Object.keys(value[dentition])
      .sort()
      .forEach((num) => {
        const state = value[dentition][num];
        const kinds = new Set(Object.values(state.s || {}).filter(Boolean));
        if (state.w) kinds.add(state.w);
        kinds.forEach((kind) => list.push({ num, kind }));
      });
  });
  return list;
}

function OdontogramaEditor({ value, patientLabel, onSave, onCancel }) {
  const [draft, setDraft] = useState(() => JSON.parse(JSON.stringify(value)));
  const [dentition, setDentition] = useState('adult');
  const [tool, setTool] = useState('caries');
  const [changes, setChanges] = useState(0);

  const handleSurfaceClick = (num, face) => {
    setDraft((prev) => {
      const next = JSON.parse(JSON.stringify(prev));
      const teeth = next[dentition];
      const state = teeth[num] || (teeth[num] = {});
      const { kind } = TOOL_BY_ID[tool];
      if (kind === 'clear') delete teeth[num];
      else if (kind === 'whole') state.w = state.w === tool ? undefined : tool;
      else {
        state.s = state.s || {};
        state.s[face] = state.s[face] === tool ? undefined : tool;
      }
      return next;
    });
    setChanges((c) => c + 1);
  };

  const handleObsChange = (e) => {
    const obs = e.target.value;
    setDraft((prev) => ({ ...prev, obs }));
    setChanges((c) => c || 1);
  };

  const changesText = changes === 1 ? '1 cambio' : `${changes} cambios`;

  return (
    <div className="odo-editor">
      <div className="odo-editor-head">
        <div className="odo-title">
          <strong>Odontograma</strong>
          {patientLabel && <small>{patientLabel}</small>}
        </div>
        <div className="odo-tabs" role="tablist" aria-label="Dentición">
          {[
            ['adult', 'Adulto'],
            ['child', 'Niño'],
          ].map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={dentition === id}
              onClick={() => setDentition(id)}
            >
              {label}
            </button>
          ))}
        </div>
        <button
          type="button"
          className="odo-close"
          onClick={() => onCancel(changes > 0)}
          title="Cerrar sin guardar"
          aria-label="Cerrar sin guardar"
        >
          <LuX />
        </button>
      </div>

      <div className="odo-tools">
        {TOOLS.map((t) => (
          <button
            key={t.id}
            type="button"
            className="odo-tool"
            aria-pressed={tool === t.id}
            onClick={() => setTool(t.id)}
          >
            <Swatch tool={t.id} />
            {t.label}
          </button>
        ))}
      </div>

      <div className="odo-editor-chart">
        <ToothChart teeth={draft[dentition]} dentition={dentition} onSurfaceClick={handleSurfaceClick} />
      </div>

      <aside className="odo-editor-side">
        <label htmlFor="odo-observaciones">Observaciones</label>
        <textarea
          id="odo-observaciones"
          maxLength={2000}
          placeholder="Notas sobre el estado de la boca…"
          value={draft.obs}
          onChange={handleObsChange}
        />
        <div className="odo-legend">
          <span>
            <Swatch tool="caries" />
            Rojo: por tratar
          </span>
          <span>
            <Swatch tool="rest" />
            Azul: realizado
          </span>
        </div>
      </aside>

      <div className="odo-editor-foot">
        <span className="odo-hint">Elige una herramienta y toca la cara del diente.</span>
        <FichaActions
          status={changes > 0 ? 'dirty' : 'clean'}
          tabText={changes > 0 ? changesText : 'Al día'}
          saveLabel="Guardar odontograma"
          onCancel={() => onCancel(changes > 0)}
          onSave={() => onSave(draft, changes > 0)}
        />
      </div>
    </div>
  );
}

function Odontograma({ value, editing, patientLabel, onEdit, onSave, onCancel }) {
  const findings = findingsOf(value);

  return (
    <section className={`odontograma${editing ? ' is-editing' : ''}`}>
      <div className="odo-view" aria-hidden={editing}>
        <div className="odo-view-head">
          <h2>Odontograma</h2>
          <span className="odo-legend-mini">
            <span><i className="is-red" />Por tratar</span>
            <span><i className="is-blue" />Realizado</span>
          </span>
          <button type="button" className="odo-edit-btn" onClick={onEdit} tabIndex={editing ? -1 : 0}>
            <LuPencil aria-hidden="true" />
            Editar odontograma
          </button>
        </div>
        <div className="odo-view-chart">
          <ToothChart teeth={value.adult} />
        </div>
        <div className="odo-findings">
          <b>Hallazgos</b>
          {findings.length === 0 && <span className="odo-finding odo-finding--empty">Sin hallazgos</span>}
          {findings.map(({ num, kind }) => (
            <span key={`${num}-${kind}`} className="odo-finding">
              <span className={`odo-finding-num${TOOL_BY_ID[kind].red ? ' is-red' : ' is-blue'}`}>{num}</span>
              {TOOL_BY_ID[kind].label}
            </span>
          ))}
        </div>
        <div className="odo-obs">
          <b>Observaciones:</b>
          <span>{value.obs.trim() || 'Sin observaciones'}</span>
        </div>
      </div>

      {editing && (
        <div className="odo-editor-wrap">
          <OdontogramaEditor value={value} patientLabel={patientLabel} onSave={onSave} onCancel={onCancel} />
        </div>
      )}
    </section>
  );
}

export default Odontograma;
