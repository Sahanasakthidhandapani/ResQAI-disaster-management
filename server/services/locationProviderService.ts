import {
  CoordinateSource,
  GeoCoordinate,
  LocationProviderCapability,
} from '../../src/types/disaster';

export interface ResolvedExternalLocation {
  providerId: string;
  coordinates: GeoCoordinate;
  source: CoordinateSource;
  timestamp: string;
  label: string;
}

/**
 * Modular adapter contract so external fleet/GPS tracking integrations
 * (e.g., Navixy or other AVL providers) can be enabled in the future
 * without altering core agents or incident pipelines.
 */
export interface ExternalLocationProviderAdapter {
  readonly providerId: string;
  readonly displayName: string;
  isEnabled(): boolean;
  fetchLocations(): Promise<ResolvedExternalLocation[]>;
}

/**
 * Disabled placeholder adapter for future external tracker integrations.
 * Performs zero network calls, requires zero environment variables,
 * and never triggers background polling.
 */
export class DisabledExternalTrackerAdapter implements ExternalLocationProviderAdapter {
  readonly providerId = 'external_fleet_tracker';
  readonly displayName = 'External Fleet Tracker Adapter (Navixy Disabled)';

  isEnabled(): boolean {
    return false;
  }

  async fetchLocations(): Promise<ResolvedExternalLocation[]> {
    return [];
  }
}

export class LocationProviderRegistry {
  constructor(
    private readonly externalAdapters: ExternalLocationProviderAdapter[] = [
      new DisabledExternalTrackerAdapter(),
    ]
  ) {}

  hasEnabledExternalTracker(): boolean {
    return this.externalAdapters.some((adapter) => adapter.isEnabled());
  }

  getCapabilities(): LocationProviderCapability[] {
    const externalEnabled = this.hasEnabledExternalTracker();
    return [
      {
        id: 'drone_exif_gps',
        name: 'Drone / Image EXIF GPS',
        enabled: true,
        statusMessage:
          'Extracts latitude, longitude, and genuine GPSHPositioningError from uploaded image EXIF headers when present.',
        supportedSources: ['exif_gps', 'drone_gps', 'uav_telemetry'],
      },
      {
        id: 'manual_location',
        name: 'Manual Chennai Map Pin & Coordinate Entry',
        enabled: true,
        statusMessage:
          'Operators can drop a pin on the Chennai map or enter WGS84 coordinates manually. Explicitly marked manual and NOT GPS-verified.',
        supportedSources: ['manual_pin', 'manual_placement'],
      },
      {
        id: 'imported_gis_data',
        name: 'Imported Chennai GIS Data (CSV / GeoJSON / KML)',
        enabled: true,
        statusMessage:
          'Resolves incident or flood hazard coordinates from imported Chennai GeoJSON, CSV, and KML datasets.',
        supportedSources: ['imported_gis_dataset'],
      },
      {
        id: 'browser_geolocation',
        name: 'Optional Browser Geolocation',
        enabled: true,
        requiresPermission: true,
        statusMessage:
          'Captures current device coordinates and browser-reported accuracy only when the user explicitly clicks to share location.',
        supportedSources: ['browser_geolocation'],
      },
      {
        id: 'external_fleet_tracker',
        name: 'External Fleet Tracker (Navixy Integration)',
        enabled: externalEnabled,
        statusMessage: externalEnabled
          ? 'External fleet tracker integration active.'
          : 'Disabled. Modular location provider interface preserved for future integration; zero external tracker API calls or credentials required.',
        supportedSources: [],
      },
    ];
  }
}

export const defaultLocationProviderRegistry = new LocationProviderRegistry();
