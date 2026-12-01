import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { DetectionRecord, IncidentRecord, SeverityLevel } from '../../types/disaster';

interface DashboardChartsProps {
  incidents: IncidentRecord[];
  detections: DetectionRecord[];
}

const SEVERITY_COLORS: Record<SeverityLevel, string> = {
  critical: '#EF4444',
  high: '#F97316',
  medium: '#F59E0B',
  low: '#10B981',
};

const OBJECT_COLORS: Record<string, string> = {
  Person: '#EF4444',
  Vehicle: '#F97316',
  Building: '#38BDF8',
  Road: '#F59E0B',
  Debris: '#A855F7',
  Boat: '#10B981',
};

export function SeverityDistributionChart({ incidents }: { incidents: IncidentRecord[] }) {
  const counts: Record<SeverityLevel, number> = {
    critical: 0,
    high: 0,
    medium: 0,
    low: 0,
  };
  for (const inc of incidents) {
    counts[inc.severity] += 1;
  }

  const data = (['critical', 'high', 'medium', 'low'] as SeverityLevel[]).map((sev) => ({
    name: sev.charAt(0).toUpperCase() + sev.slice(1),
    severity: sev,
    count: counts[sev],
  }));

  return (
    <div className="h-60 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 10, right: 12, left: -16, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#1E293B" vertical={false} />
          <XAxis
            dataKey="name"
            stroke="#94A3B8"
            tick={{ fill: '#CBD5E1', fontSize: 12 }}
            axisLine={{ stroke: '#334155' }}
          />
          <YAxis
            allowDecimals={false}
            stroke="#94A3B8"
            tick={{ fill: '#94A3B8', fontSize: 12 }}
            axisLine={{ stroke: '#334155' }}
          />
          <Tooltip
            cursor={{ fill: 'rgba(148, 163, 184, 0.08)' }}
            contentStyle={{
              backgroundColor: '#0F172A',
              border: '1px solid #334155',
              borderRadius: '8px',
              color: '#F1F5F9',
              fontSize: '12px',
            }}
          />
          <Bar dataKey="count" name="Incidents" radius={[6, 6, 0, 0]} maxBarSize={48}>
            {data.map((entry) => (
              <Cell key={entry.severity} fill={SEVERITY_COLORS[entry.severity]} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function DetectionCategoryChart({ detections }: { detections: DetectionRecord[] }) {
  const tally = new Map<string, number>();
  for (const det of detections) {
    tally.set(det.objectClass, (tally.get(det.objectClass) ?? 0) + 1);
  }
  const data = Array.from(tally.entries()).map(([category, count]) => ({
    category,
    count,
  }));

  return (
    <div className="h-60 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart
          data={data}
          layout="vertical"
          margin={{ top: 8, right: 16, left: 10, bottom: 0 }}
        >
          <CartesianGrid strokeDasharray="3 3" stroke="#1E293B" horizontal={false} />
          <XAxis
            type="number"
            allowDecimals={false}
            stroke="#94A3B8"
            tick={{ fill: '#94A3B8', fontSize: 12 }}
            axisLine={{ stroke: '#334155' }}
          />
          <YAxis
            dataKey="category"
            type="category"
            width={74}
            stroke="#94A3B8"
            tick={{ fill: '#CBD5E1', fontSize: 12 }}
            axisLine={{ stroke: '#334155' }}
          />
          <Tooltip
            cursor={{ fill: 'rgba(148, 163, 184, 0.08)' }}
            contentStyle={{
              backgroundColor: '#0F172A',
              border: '1px solid #334155',
              borderRadius: '8px',
              color: '#F1F5F9',
              fontSize: '12px',
            }}
          />
          <Bar dataKey="count" name="Detected Objects" radius={[0, 6, 6, 0]} maxBarSize={24}>
            {data.map((entry) => (
              <Cell
                key={entry.category}
                fill={OBJECT_COLORS[entry.category] ?? '#38BDF8'}
              />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function IncidentTimelineChart({ incidents, detections }: DashboardChartsProps) {
  const sorted = [...incidents].sort(
    (a, b) => new Date(a.captureTime).getTime() - new Date(b.captureTime).getTime()
  );

  const data = sorted.map((inc) => {
    const detCount = detections.filter((d) => d.incidentId === inc.incidentId).length;
    const timeLabel = new Date(inc.captureTime).toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
    });
    return {
      time: timeLabel,
      incidentName: inc.incidentName,
      detections: detCount,
      blockedRoads: inc.blockedRoadsCount,
    };
  });

  return (
    <div className="h-56 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 10, right: 16, left: -16, bottom: 0 }}>
          <defs>
            <linearGradient id="resqDetectionsFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor="#38BDF8" stopOpacity={0.35} />
              <stop offset="95%" stopColor="#38BDF8" stopOpacity={0.02} />
            </linearGradient>
          </defs>
          <CartesianGrid strokeDasharray="3 3" stroke="#1E293B" vertical={false} />
          <XAxis
            dataKey="time"
            stroke="#94A3B8"
            tick={{ fill: '#CBD5E1', fontSize: 12 }}
            axisLine={{ stroke: '#334155' }}
          />
          <YAxis
            allowDecimals={false}
            stroke="#94A3B8"
            tick={{ fill: '#94A3B8', fontSize: 12 }}
            axisLine={{ stroke: '#334155' }}
          />
          <Tooltip
            contentStyle={{
              backgroundColor: '#0F172A',
              border: '1px solid #334155',
              borderRadius: '8px',
              color: '#F1F5F9',
              fontSize: '12px',
            }}
          />
          <Area
            type="monotone"
            dataKey="detections"
            name="Detections"
            stroke="#38BDF8"
            strokeWidth={2}
            fill="url(#resqDetectionsFill)"
          />
          <Area
            type="monotone"
            dataKey="blockedRoads"
            name="Blocked Roads"
            stroke="#F97316"
            strokeWidth={2}
            fill="transparent"
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
