import { useId } from 'react';
import { formatShortDay } from '../lib/format.js';

export function BarList({ items = [], emptyLabel = 'No data yet.' }) {
  const max = Math.max(1, ...items.map((item) => Number(item.count) || 0));
  if (!items.length) return <p className="muted small">{emptyLabel}</p>;

  return (
    <ul className="bar-list">
      {items.map((item) => (
        <li key={item.name}>
          <span className="bar-label">{item.name}</span>
          <span className="bar-track">
            <span
              className="bar-fill"
              style={{
                width: `${Math.max(3, ((Number(item.count) || 0) / max) * 100)}%`,
                background: item.color || '#f5a524',
              }}
            />
          </span>
          <span className="bar-value">{item.count}</span>
        </li>
      ))}
    </ul>
  );
}

export function TrendChart({ data = [] }) {
  const gradientId = useId().replace(/:/g, '');
  if (!data.length) return <p className="muted small">No data yet.</p>;

  const width = 660;
  const height = 210;
  const pad = { top: 18, right: 14, bottom: 30, left: 34 };
  const max = Math.max(1, ...data.map((point) => Number(point.count) || 0));
  const innerWidth = width - pad.left - pad.right;
  const innerHeight = height - pad.top - pad.bottom;
  const step = data.length > 1 ? innerWidth / (data.length - 1) : 0;
  const x = (index) => pad.left + index * step;
  const y = (value) => pad.top + innerHeight - (value / max) * innerHeight;

  const line = data.map((point, index) => `${index === 0 ? 'M' : 'L'}${x(index)},${y(point.count)}`).join(' ');
  const area = `${line} L${x(data.length - 1)},${pad.top + innerHeight} L${x(0)},${pad.top + innerHeight} Z`;
  const ticks = [0, Math.ceil(max / 2), max];

  return (
    <div className="trend-chart">
      <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Incident reports over the last 14 days">
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#f5a524" stopOpacity="0.35" />
            <stop offset="100%" stopColor="#f5a524" stopOpacity="0" />
          </linearGradient>
        </defs>

        {ticks.map((tick) => (
          <g key={tick}>
            <line
              x1={pad.left}
              x2={width - pad.right}
              y1={y(tick)}
              y2={y(tick)}
              stroke="rgba(255,255,255,0.07)"
              strokeWidth="1"
            />
            <text x={pad.left - 8} y={y(tick) + 4} textAnchor="end" className="chart-axis-label">
              {tick}
            </text>
          </g>
        ))}

        <path d={area} fill={`url(#${gradientId})`} />
        <path d={line} fill="none" stroke="#f5a524" strokeWidth="2.4" strokeLinejoin="round" />

        {data.map((point, index) => (
          <circle key={point.day} cx={x(index)} cy={y(point.count)} r="3" fill="#0b1220" stroke="#f5a524" strokeWidth="2">
            <title>{`${point.count} report${point.count === 1 ? '' : 's'} on ${formatShortDay(point.day)}`}</title>
          </circle>
        ))}

        {[0, Math.floor((data.length - 1) / 2), data.length - 1].map((index) => (
          <text
            key={data[index]?.day || index}
            x={x(index)}
            y={height - 8}
            textAnchor={index === 0 ? 'start' : index === data.length - 1 ? 'end' : 'middle'}
            className="chart-axis-label"
          >
            {formatShortDay(data[index].day)}
          </text>
        ))}
      </svg>
    </div>
  );
}

export function HourBars({ byHour = [] }) {
  const max = Math.max(1, ...byHour);
  return (
    <div className="hour-bars" role="img" aria-label="Incidents by hour of day">
      {byHour.map((count, hour) => (
        <span key={hour} className="hour-bar" title={`${hour}:00 — ${count} incidents`}>
          <span style={{ height: `${Math.max(4, (count / max) * 100)}%` }} />
        </span>
      ))}
      <div className="hour-labels">
        <span>00:00</span>
        <span>06:00</span>
        <span>12:00</span>
        <span>18:00</span>
        <span>23:00</span>
      </div>
    </div>
  );
}
