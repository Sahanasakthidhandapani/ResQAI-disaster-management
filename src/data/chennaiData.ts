import {
  ChennaiAdminZonePolygon,
  ChennaiPortalSource,
  ChennaiWaterbodyFeature,
  FacilityInfo,
  ImportedDatasetRecord,
  PilotZoneConfig,
  RoadConditionRecord,
} from '../types/disaster';

export const CHENNAI_DEFAULT_CENTER = { lat: 13.0827, lng: 80.2707 };

export const CHENNAI_PILOT_ZONES: PilotZoneConfig[] = [
  {
    id: 'chennai_all',
    name: 'All Chennai Metro',
    wardLabel: 'Greater Chennai Corporation (GCC)',
    center: { lat: 13.025, lng: 80.225 },
    zoom: 11,
    floodRiskNotes: 'City-wide monitoring across Adyar, Cooum, Kosasthalaiyar & Buckingham Canal basins.',
  },
  {
    id: 'velachery',
    name: 'Velachery',
    wardLabel: 'Zone 13 · Adyar / Velachery Basin',
    center: { lat: 12.9756, lng: 80.2207 },
    zoom: 14,
    floodRiskNotes: 'Low-lying drainage basin bordering Velachery Lake and Pallikaranai Marshland.',
  },
  {
    id: 'saidapet',
    name: 'Saidapet',
    wardLabel: 'Zone 10 / 13 · Adyar River Crossing',
    center: { lat: 13.0213, lng: 80.2231 },
    zoom: 14,
    floodRiskNotes: 'Adyar riverbank corridor susceptible to Chembarambakkam surplus discharge.',
  },
  {
    id: 'nungambakkam',
    name: 'Nungambakkam',
    wardLabel: 'Zone 9 · Teynampet / Cooum Basin',
    center: { lat: 13.0569, lng: 80.2425 },
    zoom: 14,
    floodRiskNotes: 'Dense urban core adjacent to Cooum River & Valluvar Kottam drainage sub-basin.',
  },
  {
    id: 'meenambakkam',
    name: 'Meenambakkam',
    wardLabel: 'Zone 12 · Alandur / Airport Floodplain',
    center: { lat: 12.9875, lng: 80.1753 },
    zoom: 14,
    floodRiskNotes: 'Adyar river bend and southern arterial corridor near Chennai International Airport.',
  },
  {
    id: 'mambalam',
    name: 'Mambalam',
    wardLabel: 'Zone 10 · Kodambakkam / Mambalam Canal',
    center: { lat: 13.0382, lng: 80.2279 },
    zoom: 14,
    floodRiskNotes: 'High-density commercial & residential wards drained by Mambalam Canal.',
  },
  {
    id: 'mudichur',
    name: 'Mudichur',
    wardLabel: 'Tambaram Outer · Upper Adyar Catchment',
    center: { lat: 12.9125, lng: 80.0684 },
    zoom: 14,
    floodRiskNotes: 'Peri-urban floodplain near Varadarajapuram and Adyar upper catchment tanks.',
  },
];

export const CHENNAI_ADMIN_ZONES: ChennaiAdminZonePolygon[] = [
  {
    id: 'GCC-Z09',
    name: 'Zone 9 · Teynampet (Nungambakkam)',
    zoneCode: 'GCC-09',
    coordinates: [
      { lat: 13.071, lng: 80.225 },
      { lat: 13.071, lng: 80.268 },
      { lat: 13.042, lng: 80.268 },
      { lat: 13.042, lng: 80.225 },
    ],
  },
  {
    id: 'GCC-Z10',
    name: 'Zone 10 · Kodambakkam (Mambalam / Saidapet N)',
    zoneCode: 'GCC-10',
    coordinates: [
      { lat: 13.052, lng: 80.195 },
      { lat: 13.052, lng: 80.236 },
      { lat: 13.018, lng: 80.236 },
      { lat: 13.018, lng: 80.195 },
    ],
  },
  {
    id: 'GCC-Z12',
    name: 'Zone 12 · Alandur (Meenambakkam)',
    zoneCode: 'GCC-12',
    coordinates: [
      { lat: 13.012, lng: 80.155 },
      { lat: 13.012, lng: 80.205 },
      { lat: 12.972, lng: 80.205 },
      { lat: 12.972, lng: 80.155 },
    ],
  },
  {
    id: 'GCC-Z13',
    name: 'Zone 13 · Adyar (Velachery / Saidapet)',
    zoneCode: 'GCC-13',
    coordinates: [
      { lat: 13.025, lng: 80.206 },
      { lat: 13.025, lng: 80.275 },
      { lat: 12.962, lng: 80.275 },
      { lat: 12.962, lng: 80.206 },
    ],
  },
  {
    id: 'TBM-MUD',
    name: 'Tambaram · Mudichur Catchment',
    zoneCode: 'TBM-W',
    coordinates: [
      { lat: 12.936, lng: 80.048 },
      { lat: 12.936, lng: 80.105 },
      { lat: 12.895, lng: 80.105 },
      { lat: 12.895, lng: 80.048 },
    ],
  },
];

export const CHENNAI_WATERBODIES: ChennaiWaterbodyFeature[] = [
  {
    id: 'WB-ADYAR',
    name: 'Adyar River',
    featureType: 'river',
    geometryType: 'polyline',
    coordinates: [
      { lat: 12.918, lng: 80.062 },
      { lat: 12.948, lng: 80.112 },
      { lat: 12.988, lng: 80.169 },
      { lat: 13.015, lng: 80.218 },
      { lat: 13.019, lng: 80.246 },
      { lat: 13.013, lng: 80.276 },
    ],
    notes: 'Primary southern drainage river carrying surplus from Chembarambakkam to Adyar Estuary.',
  },
  {
    id: 'WB-COOUM',
    name: 'Cooum River',
    featureType: 'river',
    geometryType: 'polyline',
    coordinates: [
      { lat: 13.076, lng: 80.165 },
      { lat: 13.069, lng: 80.208 },
      { lat: 13.065, lng: 80.245 },
      { lat: 13.072, lng: 80.272 },
      { lat: 13.067, lng: 80.289 },
    ],
    notes: 'Central Chennai tidal river bisecting Nungambakkam, Egmore, and Chepauk.',
  },
  {
    id: 'WB-BUCKINGHAM',
    name: 'Buckingham Canal',
    featureType: 'canal',
    geometryType: 'polyline',
    coordinates: [
      { lat: 13.112, lng: 80.282 },
      { lat: 13.068, lng: 80.279 },
      { lat: 13.025, lng: 80.269 },
      { lat: 12.978, lng: 80.251 },
      { lat: 12.935, lng: 80.242 },
    ],
    notes: 'North-south coastal drainage canal paralleling OMR and east shoreline corridors.',
  },
  {
    id: 'WB-VELACHERY-LAKE',
    name: 'Velachery Lake Basin',
    featureType: 'lake_reservoir',
    geometryType: 'polygon',
    coordinates: [
      { lat: 12.9845, lng: 80.2085 },
      { lat: 12.9845, lng: 80.2195 },
      { lat: 12.9742, lng: 80.2195 },
      { lat: 12.9742, lng: 80.2085 },
    ],
    notes: 'Urban retention lake feeding into Pallikaranai floodwater channel.',
  },
  {
    id: 'WB-PALLIKARANAI',
    name: 'Pallikaranai Marshland Floodplain',
    featureType: 'marshland',
    geometryType: 'polygon',
    coordinates: [
      { lat: 12.961, lng: 80.208 },
      { lat: 12.961, lng: 80.236 },
      { lat: 12.922, lng: 80.236 },
      { lat: 12.922, lng: 80.208 },
    ],
    notes: 'Critical southern wetland buffer absorbing Velachery & Madipakkam runoff.',
  },
];

export const CHENNAI_FACILITIES: FacilityInfo[] = [
  {
    facilityId: 'CHN-HOSP-01',
    name: 'Rajiv Gandhi Government General Hospital',
    type: 'hospital',
    zoneName: 'Central Chennai',
    coordinates: { lat: 13.0814, lng: 80.2768 },
    distanceKm: 0,
    statusNote: 'Tertiary trauma & emergency center (reference location)',
    source: 'opencity_reference',
    dataStatus: 'historical',
  },
  {
    facilityId: 'CHN-HOSP-02',
    name: 'Government Hospital Saidapet / Guindy',
    type: 'hospital',
    zoneName: 'Saidapet',
    coordinates: { lat: 13.0218, lng: 80.2265 },
    distanceKm: 0,
    statusNote: 'Emergency triage & ambulance dispatch node (reference location)',
    source: 'opencity_reference',
    dataStatus: 'historical',
  },
  {
    facilityId: 'CHN-HOSP-03',
    name: 'Apollo Hospitals Greams Road (Nungambakkam)',
    type: 'hospital',
    zoneName: 'Nungambakkam',
    coordinates: { lat: 13.0631, lng: 80.2516 },
    distanceKm: 0,
    statusNote: 'Acute emergency bay near Cooum corridor (reference location)',
    source: 'opencity_reference',
    dataStatus: 'historical',
  },
  {
    facilityId: 'CHN-FIRE-01',
    name: 'Velachery Fire & Swift-Water Rescue Station',
    type: 'fire_station',
    zoneName: 'Velachery',
    coordinates: { lat: 12.9792, lng: 80.2241 },
    distanceKm: 0,
    statusNote: 'Rescue boat & pump staging capability (demo reference)',
    source: 'demo_reference',
    dataStatus: 'demo_simulated',
  },
  {
    facilityId: 'CHN-FIRE-02',
    name: 'Guindy Industrial Estate Fire & Rescue Depot',
    type: 'fire_station',
    zoneName: 'Meenambakkam',
    coordinates: { lat: 13.0085, lng: 80.2098 },
    distanceKm: 0,
    statusNote: 'Elevated arterial access for Saidapet & Airport corridor',
    source: 'demo_reference',
    dataStatus: 'demo_simulated',
  },
  {
    facilityId: 'CHN-SHELT-01',
    name: 'Velachery Corporation Relief Shelter (High Ground)',
    type: 'emergency_shelter',
    zoneName: 'Velachery',
    coordinates: { lat: 12.9815, lng: 80.2314 },
    distanceKm: 0,
    statusNote: 'Multi-story municipal school shelter (demo capacity 450)',
    source: 'demo_reference',
    dataStatus: 'demo_simulated',
  },
  {
    facilityId: 'CHN-SHELT-02',
    name: 'Mambalam West Relief Center',
    type: 'emergency_shelter',
    zoneName: 'Mambalam',
    coordinates: { lat: 13.0389, lng: 80.2218 },
    distanceKm: 0,
    statusNote: 'Community hall relief intake (demo reference)',
    source: 'demo_reference',
    dataStatus: 'demo_simulated',
  },
  {
    facilityId: 'CHN-STAGE-01',
    name: 'Tambaram Elevated Staging & Mudichur Relief Hub',
    type: 'staging_area',
    zoneName: 'Mudichur',
    coordinates: { lat: 12.9248, lng: 80.1045 },
    distanceKm: 0,
    statusNote: 'GST Road high-ground logistics staging (demo reference)',
    source: 'demo_reference',
    dataStatus: 'demo_simulated',
  },
];

export const CHENNAI_DEMO_ROAD_CONDITIONS: RoadConditionRecord[] = [
  {
    roadId: 'RD-CHN-01',
    roadName: 'Velachery Bypass · Vijayanagar Junction Approach',
    zoneName: 'Velachery',
    accessibility: 'flooded_impassable',
    severity: 'critical',
    coordinates: [
      { lat: 12.9765, lng: 80.2182 },
      { lat: 12.9752, lng: 80.2214 },
      { lat: 12.9739, lng: 80.2248 },
    ],
    reportedAt: '2026-11-30T14:05:00Z',
    source: 'ResQAI Demo UAV Survey',
    dataStatus: 'demo_simulated',
    notes: 'Demo simulation: standing water reported across carriageway; impassable to light vehicles.',
  },
  {
    roadId: 'RD-CHN-02',
    roadName: 'Maraimalai Adigal Bridge Lower Approach (Saidapet)',
    zoneName: 'Saidapet',
    accessibility: 'partially_blocked',
    severity: 'high',
    coordinates: [
      { lat: 13.0204, lng: 80.2218 },
      { lat: 13.0221, lng: 80.2242 },
    ],
    reportedAt: '2026-11-30T15:18:00Z',
    source: 'ResQAI Demo UAV Survey',
    dataStatus: 'demo_simulated',
    notes: 'Demo simulation: debris & embankment scour restricting lower service lane.',
  },
  {
    roadId: 'RD-CHN-03',
    roadName: 'Mudichur Main Road · Varadarajapuram Causeway',
    zoneName: 'Mudichur',
    accessibility: 'unknown',
    severity: 'medium',
    coordinates: [
      { lat: 12.9112, lng: 80.0652 },
      { lat: 12.9145, lng: 80.0724 },
    ],
    reportedAt: '2026-11-30T16:00:00Z',
    source: 'Unverified Field Advisory',
    dataStatus: 'demo_simulated',
    notes: 'Road accessibility UNKNOWN — awaiting live field unit or UAV patrol verification.',
  },
];

export const CHENNAI_PORTAL_CATALOG: Record<
  ChennaiPortalSource,
  { label: string; url: string; supportedFormats: string; accessNote: string }
> = {
  tn_flood_monitor: {
    label: 'Tamil Nadu Flood Monitoring System',
    url: 'https://chennaifloodmonitor.tn.gov.in/',
    supportedFormats: 'Manual CSV / GeoJSON upload',
    accessNote:
      'No open unauthenticated API verified (portal-only / intermittent external reachability). Export authorized bulletins or tables manually and upload here.',
  },
  opencity_chennai: {
    label: 'OpenCity Chennai Urban Data Portal',
    url: 'https://data.opencity.in/dataset/',
    supportedFormats: 'CSV, GeoJSON, KML (manual upload)',
    accessNote:
      'Hosts Chennai flood, waterbody, ward, road, and shelter datasets. Automated server API requests are blocked by Cloudflare challenge, so download files in your browser and upload here.',
  },
  isro_bhuvan: {
    label: 'ISRO Bhuvan Flood Early Warning / Mapping',
    url: 'https://bhuvan-app1.nrsc.gov.in/fews/',
    supportedFormats: 'KML / GeoJSON flood inundation vectors',
    accessNote:
      'Interactive web GIS viewer (HTML portal without open unauthenticated REST GeoJSON feed). Export authorized inundation layers and upload here with acquisition date.',
  },
  chennai_corporation: {
    label: 'Greater Chennai Corporation (GCC)',
    url: 'https://www.chennaicorporation.gov.in/',
    supportedFormats: 'CSV / GeoJSON municipal records',
    accessNote:
      'Municipal HTML portal without a public unauthenticated GeoJSON/CSV API. Export official GCC relief shelters, hospitals, storm drains, or road lists to CSV/GeoJSON and import manually.',
  },
  custom_upload: {
    label: 'Custom Authorized GIS / Field Upload',
    url: '',
    supportedFormats: 'CSV, GeoJSON, KML',
    accessNote: 'Upload local municipal, humanitarian, or field survey CSV, GeoJSON, or KML datasets.',
  },
};

export const INITIAL_SEEDED_DATASETS: ImportedDatasetRecord[] = [
  {
    datasetId: 'DS-HIST-OPENCITY-01',
    datasetName: 'OpenCity Chennai Historical Flood Hotspots (Reference Sample)',
    sourcePortal: 'opencity_chennai',
    sourceLabel: 'OpenCity Chennai (Historical Reference)',
    sourceUrl: 'https://data.opencity.in/dataset/',
    format: 'geojson',
    collectionDate: '2023-12-05',
    lastUpdated: '2024-01-15T00:00:00Z',
    importedAt: '2026-11-30T12:00:00Z',
    dataStatus: 'historical',
    recordCount: 4,
    features: [
      {
        featureId: 'HIST-OC-1',
        title: 'Velachery – Vijayanagar Historical Waterlogging Hotspot',
        category: 'historical_flood_hotspot',
        geometryType: 'Point',
        coordinates: { lat: 12.9762, lng: 80.2209 },
        severity: 'high',
        roadAccessibility: 'unknown',
        observedAt: '2023-12-05',
        properties: { zone: 'Velachery', datasetType: 'historical_reference' },
      },
      {
        featureId: 'HIST-OC-2',
        title: 'Saidapet – Adyar River Bank Low-Lying Cluster',
        category: 'historical_flood_hotspot',
        geometryType: 'Point',
        coordinates: { lat: 13.0205, lng: 80.2226 },
        severity: 'high',
        roadAccessibility: 'unknown',
        observedAt: '2023-12-05',
        properties: { zone: 'Saidapet', datasetType: 'historical_reference' },
      },
      {
        featureId: 'HIST-OC-3',
        title: 'Mambalam Canal – Usman Road Sub-Basin',
        category: 'historical_flood_hotspot',
        geometryType: 'Point',
        coordinates: { lat: 13.0384, lng: 80.2286 },
        severity: 'medium',
        roadAccessibility: 'unknown',
        observedAt: '2023-12-05',
        properties: { zone: 'Mambalam', datasetType: 'historical_reference' },
      },
      {
        featureId: 'HIST-OC-4',
        title: 'Mudichur – Varadarajapuram Historical Flood Zone',
        category: 'historical_flood_hotspot',
        geometryType: 'Point',
        coordinates: { lat: 12.9134, lng: 80.0695 },
        severity: 'critical',
        roadAccessibility: 'unknown',
        observedAt: '2023-12-05',
        properties: { zone: 'Mudichur', datasetType: 'historical_reference' },
      },
    ],
    notes:
      'HISTORICAL reference points only — NOT live flood conditions. Import fresh CSV/GeoJSON/KML files for current operations.',
  },
];

export function haversineKm(
  a: { lat: number; lng: number },
  b: { lat: number; lng: number }
): number {
  const R = 6371;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const sinDLat = Math.sin(dLat / 2);
  const sinDLng = Math.sin(dLng / 2);
  const h =
    sinDLat * sinDLat +
    Math.cos((a.lat * Math.PI) / 180) *
      Math.cos((b.lat * Math.PI) / 180) *
      sinDLng *
      sinDLng;
  return Number((2 * R * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h))).toFixed(2));
}

export function getNearbyChennaiFacilities(
  origin: { lat: number; lng: number } | null,
  facilities: FacilityInfo[] = CHENNAI_FACILITIES
): FacilityInfo[] {
  if (!origin) return facilities;
  return facilities
    .map((fac) => ({
      ...fac,
      distanceKm: haversineKm(origin, fac.coordinates),
    }))
    .sort((a, b) => a.distanceKm - b.distanceKm);
}
