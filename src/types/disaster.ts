export type DisasterType = 'urban_flood' | 'earthquake' | 'cyclone' | 'landslide';

export type SeverityLevel = 'critical' | 'high' | 'medium' | 'low';

export type ApprovalStatus = 'pending_review' | 'approved' | 'dispatched' | 'held';

export type CoordinateSource =
  | 'drone_gps'
  | 'exif_gps'
  | 'uav_telemetry'
  | 'browser_geolocation'
  | 'imported_gis_dataset'
  | 'manual_placement'
  | 'manual_pin'
  | 'incident_centroid_estimate'
  | 'unavailable';

export type GeoreferencingStatus =
  | 'georeferenced'
  | 'estimated_centroid'
  | 'manual'
  | 'ungeoreferenced';

export type DataFreshnessStatus =
  | 'live'
  | 'historical'
  | 'imported'
  | 'demo_simulated';

export type RoadAccessibilityStatus =
  | 'unknown'
  | 'passable_unverified'
  | 'partially_blocked'
  | 'flooded_impassable';

export type ObjectClass = 'Person' | 'Vehicle' | 'Building' | 'Road' | 'Debris' | 'Boat';

export type AgentName =
  | 'VisionAgent'
  | 'DamageAssessmentAgent'
  | 'GeospatialIntelligenceAgent'
  | 'PriorityAssessmentAgent'
  | 'EmergencyResponsePlanningAgent';

export type AgentExecutionStatus = 'completed' | 'running' | 'pending' | 'failed' | 'demo_sample';

export type DataOrigin = 'demo_sample' | 'real_ai' | 'manual_entry';

export type NavSectionId =
  | 'dashboard'
  | 'analysis'
  | 'agents'
  | 'map'
  | 'datasets'
  | 'recommendations'
  | 'temporal'
  | 'exports';

export interface BoundingBox {
  /** Normalized 0..1 coordinates relative to image width/height */
  xMin: number;
  yMin: number;
  xMax: number;
  yMax: number;
}

export interface GeoCoordinate {
  lat: number;
  lng: number;
  /** Present ONLY when genuine sensor/EXIF/telemetry accuracy metadata exists. */
  accuracyMeters?: number;
}

export interface IncidentLocation {
  label: string;
  district: string;
  pilotZoneId?: string;
  coordinates: GeoCoordinate | null;
  coordinateSource: CoordinateSource;
  georeferencingStatus?: GeoreferencingStatus;
  reliabilityNote: string;
}

export interface IncidentRecord {
  incidentId: string;
  incidentName: string;
  disasterType: DisasterType;
  location: IncidentLocation;
  createdAt: string;
  captureTime: string;
  status: 'analyzed' | 'in_progress' | 'dispatched' | 'requires_location';
  severity: SeverityLevel;
  dataOrigin: DataOrigin;
  dataStatus?: DataFreshnessStatus;
  datasetSource?: string;
  roadAccessibility?: RoadAccessibilityStatus;
  imageUrl: string;
  mediaType: 'uav_image' | 'satellite_image' | 'uav_video';
  blockedRoadsCount: number;
  estimatedPopulationExposed: number | null;
  summary: string;
}

export interface DetectionRecord {
  detectionId: string;
  incidentId: string;
  objectClass: ObjectClass;
  labelDetail: string;
  confidence: number;
  boundingBox: BoundingBox;
  coordinates: GeoCoordinate | null;
  coordinateSource: CoordinateSource;
  georeferencingStatus?: GeoreferencingStatus;
  timestamp: string;
  frameIndex?: number;
}

export interface DamageObservation {
  id: string;
  target: string;
  condition: string;
  severity: SeverityLevel;
  evidenceType: 'visible_evidence' | 'uncertain_inference';
  rationale: string;
}

export interface DamageAssessment {
  assessmentId: string;
  incidentId: string;
  damageLevel: SeverityLevel;
  floodExtentSummary: string;
  damagedBuildingsEstimate: number;
  blockedRoadSegments: string[];
  observations: DamageObservation[];
  evidence: string[];
  uncertainties: string[];
  confidence: number;
}

export interface PriorityScoreInputs {
  humanSafetyRisk: number;
  infrastructureDamage: number;
  accessibilityRisk: number;
  populationExposure: number;
}

export interface PriorityScoreBreakdown {
  zoneId: string;
  zoneName: string;
  inputs: PriorityScoreInputs;
  weightedContributions: PriorityScoreInputs;
  totalRiskScore: number;
  priorityRank: number;
  severity: SeverityLevel;
  justification: string;
}

export interface FacilityInfo {
  facilityId: string;
  name: string;
  type: 'hospital' | 'emergency_shelter' | 'fire_station' | 'staging_area';
  zoneName?: string;
  coordinates: GeoCoordinate;
  distanceKm: number;
  statusNote: string;
  source: 'demo_reference' | 'google_places_api' | 'opencity_reference';
  dataStatus?: DataFreshnessStatus;
}

export interface RouteEstimate {
  routeId: string;
  fromLabel: string;
  toLabel: string;
  distanceKm: number;
  estimatedMinutes: number;
  waypoints: GeoCoordinate[];
  cautionNote: string;
  roadAccessibility: RoadAccessibilityStatus;
  isVerifiedSafe: false;
}

export interface ResponseRecommendation {
  recommendationId: string;
  incidentId: string;
  priority: SeverityLevel;
  priorityRank: number;
  recommendedAction: string;
  teamType: string;
  resources: string[];
  targetZone: string;
  reason: string;
  supportingEvidence: string[];
  uncertaintyNote: string;
  approvalStatus: ApprovalStatus;
  reviewedBy?: string;
  reviewedAt?: string;
}

export interface AgentExecution {
  executionId: string;
  incidentId: string;
  agentName: AgentName;
  roleTitle: string;
  executionStatus: AgentExecutionStatus;
  durationMs: number;
  timestamp: string;
  input: Record<string, unknown>;
  output: Record<string, unknown>;
  notes: string[];
}

export interface TemporalComparisonResult {
  comparisonId: string;
  title: string;
  beforeTimestamp: string;
  afterTimestamp: string;
  beforeImageUrl: string;
  afterImageUrl: string;
  beforeCounts: Record<ObjectClass, number>;
  afterCounts: Record<ObjectClass, number>;
  visibleChanges: string[];
  newlyAffectedAreas: string[];
  uncertainties: string[];
  disclaimer: string;
  dataOrigin: DataOrigin;
}

export interface PositionalAccuracySample {
  sampleId: string;
  label: string;
  estimated: GeoCoordinate;
  groundTruth: GeoCoordinate;
  source: CoordinateSource;
}

export interface PositionalAccuracySummary {
  sampleCount: number;
  meanErrorMeters: number;
  rmseMeters: number;
  maxErrorMeters: number;
  results: Array<PositionalAccuracySample & { errorMeters: number }>;
}

export interface ProblemAlignmentItem {
  id: number;
  capability: string;
  moduleLocation: string;
  implementationStatus: 'implemented_demo_and_schema' | 'ui_ready_api_next_phase';
  verificationNotes: string;
}

export interface UploadedMediaDraft {
  file: File;
  previewUrl: string;
  mediaType: 'uav_image' | 'satellite_image' | 'uav_video';
  sanitizedFilename: string;
  disasterType: DisasterType;
  incidentName: string;
  locationLabel: string;
  latInput: string;
  lngInput: string;
  captureTime: string;
}

export interface PilotZoneConfig {
  id: string;
  name: string;
  wardLabel: string;
  center: { lat: number; lng: number };
  zoom: number;
  floodRiskNotes: string;
}

export interface ChennaiWaterbodyFeature {
  id: string;
  name: string;
  featureType: 'river' | 'canal' | 'lake_reservoir' | 'marshland';
  geometryType: 'polyline' | 'polygon';
  coordinates: Array<{ lat: number; lng: number }>;
  notes: string;
}

export interface ChennaiAdminZonePolygon {
  id: string;
  name: string;
  zoneCode: string;
  coordinates: Array<{ lat: number; lng: number }>;
}

export interface RoadConditionRecord {
  roadId: string;
  roadName: string;
  zoneName: string;
  accessibility: RoadAccessibilityStatus;
  severity: SeverityLevel;
  coordinates: Array<{ lat: number; lng: number }>;
  reportedAt: string;
  source: string;
  dataStatus: DataFreshnessStatus;
  notes: string;
}

export type ChennaiPortalSource =
  | 'tn_flood_monitor'
  | 'opencity_chennai'
  | 'isro_bhuvan'
  | 'chennai_corporation'
  | 'custom_upload';

export type ImportedLayerType =
  | 'flood_location'
  | 'road'
  | 'waterbody'
  | 'emergency_facility';

export type DataViewMode = 'real_imported' | 'demo_mode';

export interface CsvColumnMapping {
  latColumn: string;
  lngColumn: string;
  titleColumn?: string;
  categoryColumn?: string;
  severityColumn?: string;
  roadAccessibilityColumn?: string;
  dateColumn?: string;
}

export interface DatasetValidationSummary {
  totalRecords: number;
  validCount: number;
  invalidCount: number;
  outsideChennaiCount: number;
  errors: Array<{ row: number; reason: string }>;
}

export interface ImportedFloodFeature {
  featureId: string;
  title: string;
  category: string;
  layerType?: ImportedLayerType;
  geometryType: 'Point' | 'LineString' | 'Polygon';
  coordinates: GeoCoordinate | GeoCoordinate[];
  severity?: SeverityLevel;
  roadAccessibility?: RoadAccessibilityStatus;
  observedAt?: string;
  properties: Record<string, string | number | boolean | null>;
}

export interface ImportedDatasetRecord {
  datasetId: string;
  datasetName: string;
  sourcePortal: ChennaiPortalSource;
  sourceLabel: string;
  sourceUrl: string;
  format: 'csv' | 'geojson' | 'kml';
  defaultLayerType?: ImportedLayerType | 'auto';
  collectionDate: string;
  lastUpdated: string;
  importedAt: string;
  dataStatus: DataFreshnessStatus;
  recordCount: number;
  validationSummary?: DatasetValidationSummary;
  features: ImportedFloodFeature[];
  notes: string;
}

export type LocationProviderMethodId =
  | 'drone_exif_gps'
  | 'manual_location'
  | 'imported_gis_data'
  | 'browser_geolocation'
  | 'external_fleet_tracker';

export interface LocationProviderCapability {
  id: LocationProviderMethodId;
  name: string;
  enabled: boolean;
  requiresPermission?: boolean;
  statusMessage: string;
  supportedSources: CoordinateSource[];
}
