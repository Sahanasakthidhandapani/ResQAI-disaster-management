import {
  AdvancedMarker,
  APIProvider,
  APILoadingStatus,
  ColorScheme,
  InfoWindow,
  Map as GoogleMap,
  MapMouseEvent,
  Pin,
  useApiLoadingStatus,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import {
  AlertTriangle,
  Crosshair,
  Database,
  Droplets,
  Flame,
  Hospital,
  Layers,
  LocateFixed,
  MapPin,
  Navigation,
  Route as RouteIcon,
  Search,
  Tent,
} from 'lucide-react';
import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { SectionPanel } from '../components/ui/SectionPanel';
import { SeverityLabel } from '../components/ui/SeverityLabel';
import { NoticeBanner } from '../components/ui/States';
import {
  CHENNAI_ADMIN_ZONES,
  CHENNAI_DEFAULT_CENTER,
  CHENNAI_PILOT_ZONES,
  CHENNAI_WATERBODIES,
  getNearbyChennaiFacilities,
} from '../data/chennaiData';
import {
  CoordinateSource,
  DetectionRecord,
  FacilityInfo,
  GeoCoordinate,
  ImportedDatasetRecord,
  ImportedLayerType,
  IncidentRecord,
  NavSectionId,
  RoadConditionRecord,
  RouteEstimate,
  SeverityLevel,
} from '../types/disaster';
import {
  DEFAULT_MAP_FILTERS,
  DEFAULT_MAP_LAYERS,
  filterIncidentsForMap,
  formatFreshnessLabel,
  isQuotaExceededError,
  MapFilterState,
  MapLayerVisibility,
  resolveFeatureLayerType,
} from '../utils/mapFiltering';
import { validateCoordinates } from '../utils/validation';

interface InteractiveMapViewProps {
  incidents: IncidentRecord[];
  selectedIncidentId: string;
  onSelectIncident: (id: string) => void;
  detections: DetectionRecord[];
  facilities: FacilityInfo[];
  routes: RouteEstimate[];
  roadConditions: RoadConditionRecord[];
  importedDatasets: ImportedDatasetRecord[];
  selectedPilotZoneId: string;
  onSelectPilotZone: (zoneId: string) => void;
  onManualLocationUpdate: (
    incidentId: string,
    coords: GeoCoordinate,
    source?: 'manual_pin' | 'manual_placement' | 'browser_geolocation' | 'imported_gis_dataset',
    reliabilityNote?: string
  ) => void;
  demoModeEnabled: boolean;
  onNavigate?: (section: NavSectionId) => void;
}

interface SelectedFeatureInfo {
  title: string;
  detail: string;
  coords: string;
  provenance: string;
  freshness: string;
  lastUpdated?: string;
  layerLabel?: string;
  severity?: SeverityLevel;
  roadNote?: string;
}

interface ComputedRouteSummary {
  fromLabel: string;
  toLabel: string;
  distanceKm: number;
  estimatedMinutes: number;
  path: google.maps.LatLngLiteral[];
  cautionNote: string;
}

const MAPS_API_KEY = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY ?? '').trim();

function dispatchGmpQuotaExceeded() {
  window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
}

function layerMatchesVisibility(
  layerType: ImportedLayerType,
  layers: MapLayerVisibility
): boolean {
  if (layerType === 'flood_location') return layers.importedFloodLocations;
  if (layerType === 'road') return layers.importedRoads;
  if (layerType === 'waterbody') return layers.importedWaterbodies;
  return layers.importedFacilities;
}

function getLayerDisplayName(layerType: ImportedLayerType): string {
  switch (layerType) {
    case 'flood_location':
      return 'Imported Flood Location';
    case 'road':
      return 'Imported Road Corridor';
    case 'waterbody':
      return 'Imported Waterbody / River';
    case 'emergency_facility':
      return 'Imported Emergency Facility';
  }
}

function ChennaiVectorLayers({
  layers,
  roadConditions,
  importedDatasets,
  advisoryRoutePath,
  onSelectFeature,
}: {
  layers: MapLayerVisibility;
  roadConditions: RoadConditionRecord[];
  importedDatasets: ImportedDatasetRecord[];
  advisoryRoutePath: google.maps.LatLngLiteral[] | null;
  onSelectFeature: (info: SelectedFeatureInfo) => void;
}) {
  const map = useMap();

  useEffect(() => {
    if (!map) return;

    const overlays: Array<{ setMap: (m: google.maps.Map | null) => void }> = [];

    if (layers.adminZones) {
      for (const zone of CHENNAI_ADMIN_ZONES) {
        const poly = new google.maps.Polygon({
          paths: zone.coordinates,
          strokeColor: '#64748B',
          strokeOpacity: 0.75,
          strokeWeight: 1.5,
          fillColor: '#334155',
          fillOpacity: 0.1,
          clickable: true,
          map,
        });
        poly.addListener('click', () => {
          onSelectFeature({
            title: zone.name,
            detail: `Administrative Zone ${zone.zoneCode} boundary (Chennai Basemap Reference).`,
            coords: `${zone.coordinates[0].lat.toFixed(4)}, ${zone.coordinates[0].lng.toFixed(4)}`,
            provenance: 'chennai_admin_reference',
            freshness: 'Static Basemap Reference',
          });
        });
        overlays.push(poly);
      }
    }

    if (layers.referenceWaterbodies) {
      for (const wb of CHENNAI_WATERBODIES) {
        if (wb.geometryType === 'polyline') {
          const line = new google.maps.Polyline({
            path: wb.coordinates,
            strokeColor: wb.featureType === 'canal' ? '#22D3EE' : '#0284C7',
            strokeOpacity: 0.7,
            strokeWeight: wb.featureType === 'canal' ? 2.5 : 3.5,
            clickable: true,
            map,
          });
          line.addListener('click', () => {
            onSelectFeature({
              title: wb.name,
              detail: wb.notes,
              coords: `${wb.coordinates[0].lat.toFixed(4)}, ${wb.coordinates[0].lng.toFixed(4)}`,
              provenance: 'chennai_hydrology_reference',
              freshness: 'Static Basemap Reference',
            });
          });
          overlays.push(line);
        } else {
          const poly = new google.maps.Polygon({
            paths: wb.coordinates,
            strokeColor: '#0EA5E9',
            strokeOpacity: 0.75,
            strokeWeight: 2,
            fillColor: '#0284C7',
            fillOpacity: 0.2,
            clickable: true,
            map,
          });
          poly.addListener('click', () => {
            onSelectFeature({
              title: wb.name,
              detail: wb.notes,
              coords: `${wb.coordinates[0].lat.toFixed(4)}, ${wb.coordinates[0].lng.toFixed(4)}`,
              provenance: 'chennai_hydrology_reference',
              freshness: 'Static Basemap Reference',
            });
          });
          overlays.push(poly);
        }
      }
    }

    if (layers.roadConditions) {
      for (const rc of roadConditions) {
        const strokeColor =
          rc.accessibility === 'flooded_impassable'
            ? '#EF4444'
            : rc.accessibility === 'partially_blocked'
            ? '#F97316'
            : '#F59E0B';
        const line = new google.maps.Polyline({
          path: rc.coordinates,
          strokeColor,
          strokeOpacity: 0.92,
          strokeWeight: 5,
          clickable: true,
          map,
        });
        line.addListener('click', () => {
          onSelectFeature({
            title: rc.roadName,
            detail: rc.notes,
            coords: `${rc.coordinates[0].lat.toFixed(5)}, ${rc.coordinates[0].lng.toFixed(5)}`,
            provenance: rc.source,
            freshness: formatFreshnessLabel(rc.dataStatus),
            severity: rc.severity,
            roadNote: `Road accessibility: ${rc.accessibility.toUpperCase()}`,
          });
        });
        overlays.push(line);
      }
    }

    // Distinct LineString and Polygon styling for imported Chennai datasets by layerType
    for (const ds of importedDatasets) {
      for (const feat of ds.features) {
        const layerType = resolveFeatureLayerType(feat, ds.defaultLayerType);
        if (!layerMatchesVisibility(layerType, layers)) continue;

        if (feat.geometryType === 'LineString' && Array.isArray(feat.coordinates)) {
          const strokeColor =
            layerType === 'waterbody'
              ? '#06B6D4'
              : layerType === 'road'
              ? feat.roadAccessibility === 'flooded_impassable'
                ? '#EF4444'
                : feat.roadAccessibility === 'partially_blocked'
                ? '#F97316'
                : '#F59E0B'
              : '#A855F7';

          const line = new google.maps.Polyline({
            path: feat.coordinates,
            strokeColor,
            strokeOpacity: 0.9,
            strokeWeight: layerType === 'road' ? 5 : 4,
            clickable: true,
            map,
          });
          line.addListener('click', () => {
            onSelectFeature({
              title: feat.title,
              detail: `${ds.datasetName} · Collected ${ds.collectionDate}`,
              coords: `${(feat.coordinates as GeoCoordinate[])[0].lat.toFixed(5)}, ${(
                feat.coordinates as GeoCoordinate[]
              )[0].lng.toFixed(5)}`,
              provenance: ds.sourceLabel,
              freshness: formatFreshnessLabel(ds.dataStatus),
              lastUpdated: new Date(ds.lastUpdated).toLocaleString(),
              layerLabel: getLayerDisplayName(layerType),
              severity: feat.severity,
              roadNote:
                layerType === 'road' || feat.roadAccessibility !== 'unknown'
                  ? `Road accessibility: ${(feat.roadAccessibility ?? 'unknown').toUpperCase()}`
                  : undefined,
            });
          });
          overlays.push(line);
        } else if (feat.geometryType === 'Polygon' && Array.isArray(feat.coordinates)) {
          const strokeColor =
            layerType === 'waterbody'
              ? '#0EA5E9'
              : layerType === 'emergency_facility'
              ? '#10B981'
              : '#EF4444';
          const fillColor =
            layerType === 'waterbody'
              ? '#0284C7'
              : layerType === 'emergency_facility'
              ? '#059669'
              : '#DC2626';

          const poly = new google.maps.Polygon({
            paths: feat.coordinates,
            strokeColor,
            strokeOpacity: 0.9,
            strokeWeight: 2,
            fillColor,
            fillOpacity: 0.24,
            clickable: true,
            map,
          });
          poly.addListener('click', () => {
            onSelectFeature({
              title: feat.title,
              detail: `${ds.datasetName} · Collected ${ds.collectionDate}`,
              coords: `${(feat.coordinates as GeoCoordinate[])[0].lat.toFixed(5)}, ${(
                feat.coordinates as GeoCoordinate[]
              )[0].lng.toFixed(5)}`,
              provenance: ds.sourceLabel,
              freshness: formatFreshnessLabel(ds.dataStatus),
              lastUpdated: new Date(ds.lastUpdated).toLocaleString(),
              layerLabel: getLayerDisplayName(layerType),
              severity: feat.severity,
            });
          });
          overlays.push(poly);
        }
      }
    }

    if (advisoryRoutePath && advisoryRoutePath.length >= 2) {
      const routePolyline = new google.maps.Polyline({
        path: advisoryRoutePath,
        geodesic: true,
        strokeColor: '#38BDF8',
        strokeOpacity: 0.95,
        strokeWeight: 4.5,
        icons: [
          {
            icon: { path: 'M 0,-1 0,1', strokeOpacity: 1, scale: 3 },
            offset: '0',
            repeat: '16px',
          },
        ],
        map,
      });
      overlays.push(routePolyline);
    }

    return () => {
      for (const ov of overlays) {
        ov.setMap(null);
      }
    };
  }, [map, layers, roadConditions, importedDatasets, advisoryRoutePath, onSelectFeature]);

  return null;
}

function ChennaiPlacesSearch({
  onPlaceSelected,
}: {
  onPlaceSelected: (placeInfo: { name: string; address: string; lat: number; lng: number }) => void;
}) {
  const map = useMap();
  const placesLib = useMapsLibrary('places');
  const [query, setQuery] = useState('');
  const [suggestions, setSuggestions] = useState<google.maps.places.AutocompleteSuggestion[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const sessionTokenRef = useRef<google.maps.places.AutocompleteSessionToken | null>(null);

  useEffect(() => {
    if (!placesLib || !query.trim()) {
      setSuggestions([]);
      return;
    }

    let cancelled = false;
    const timer = setTimeout(async () => {
      setSearching(true);
      setSearchError(null);
      try {
        if (!sessionTokenRef.current) {
          sessionTokenRef.current = new placesLib.AutocompleteSessionToken();
        }
        const res = await placesLib.AutocompleteSuggestion.fetchAutocompleteSuggestions({
          input: query.trim(),
          includedRegionCodes: ['in'],
          locationBias: {
            center: CHENNAI_DEFAULT_CENTER,
            radius: 35000,
          },
          sessionToken: sessionTokenRef.current,
        });
        if (!cancelled) {
          setSuggestions(res.suggestions.slice(0, 5));
        }
      } catch (err) {
        if (isQuotaExceededError(err)) {
          dispatchGmpQuotaExceeded();
        }
        if (!cancelled) {
          setSearchError('Places lookup temporarily unavailable.');
          setSuggestions([]);
        }
      } finally {
        if (!cancelled) setSearching(false);
      }
    }, 280);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [placesLib, query]);

  const handleSelectSuggestion = async (
    suggestion: google.maps.places.AutocompleteSuggestion
  ) => {
    if (!suggestion.placePrediction) return;
    try {
      const place = suggestion.placePrediction.toPlace();
      await place.fetchFields({
        fields: ['displayName', 'formattedAddress', 'location', 'viewport'],
      });
      if (place.location) {
        const lat = place.location.lat();
        const lng = place.location.lng();
        if (map) {
          if (place.viewport) {
            map.fitBounds(place.viewport);
          } else {
            map.panTo({ lat, lng });
            map.setZoom(15);
          }
        }
        onPlaceSelected({
          name: place.displayName ?? query,
          address: place.formattedAddress ?? 'Chennai, Tamil Nadu',
          lat,
          lng,
        });
      }
      sessionTokenRef.current = null;
      setSuggestions([]);
      setQuery('');
    } catch (err) {
      if (isQuotaExceededError(err)) {
        dispatchGmpQuotaExceeded();
      }
      setSearchError('Could not resolve selected location coordinates.');
    }
  };

  return (
    <div className="relative">
      <div className="relative">
        <Search
          className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
          aria-hidden="true"
        />
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search Chennai location (Velachery, Saidapet, GH...)"
          aria-label="Search Chennai locations"
          className="w-full bg-[#090E1A] border border-slate-700 rounded-lg pl-8 pr-3 py-1.5 text-xs text-slate-100 placeholder:text-slate-500"
        />
      </div>
      {searching && (
        <p className="text-[11px] text-slate-400 mt-1">Searching Chennai places...</p>
      )}
      {searchError && <p className="text-[11px] text-amber-300 mt-1">{searchError}</p>}
      {suggestions.length > 0 && (
        <ul className="absolute z-30 left-0 right-0 mt-1 rounded-lg bg-[#0F172A] border border-slate-700 shadow-xl divide-y divide-slate-800 max-h-56 overflow-y-auto">
          {suggestions.map((s, idx) => (
            <li key={idx}>
              <button
                type="button"
                onClick={() => void handleSelectSuggestion(s)}
                className="w-full text-left px-3 py-2 text-xs text-slate-200 hover:bg-slate-800 transition-colors"
              >
                {s.placePrediction?.text.text}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function ChennaiMapInner({
  incidents,
  activeIncident,
  onSelectIncident,
  detections,
  facilities,
  roadConditions,
  importedDatasets,
  layers,
  pinPlacementMode,
  setPinPlacementMode,
  selectedPilotZoneId,
  customCenter,
  mapTypeId,
  selectedFeature,
  setSelectedFeature,
  advisoryRoute,
  onComputeRouteReady,
  onManualLocationUpdate,
}: {
  incidents: IncidentRecord[];
  activeIncident: IncidentRecord | undefined;
  onSelectIncident: (id: string) => void;
  detections: DetectionRecord[];
  facilities: FacilityInfo[];
  roadConditions: RoadConditionRecord[];
  importedDatasets: ImportedDatasetRecord[];
  layers: MapLayerVisibility;
  pinPlacementMode: boolean;
  setPinPlacementMode: (v: boolean) => void;
  selectedPilotZoneId: string;
  customCenter: { lat: number; lng: number } | null;
  mapTypeId: 'roadmap' | 'hybrid' | 'satellite' | 'terrain';
  selectedFeature: SelectedFeatureInfo | null;
  setSelectedFeature: (info: SelectedFeatureInfo | null) => void;
  advisoryRoute: ComputedRouteSummary | null;
  onComputeRouteReady: (
    computeFn: (origin: GeoCoordinate, fac: FacilityInfo) => Promise<void>
  ) => void;
  onManualLocationUpdate: (
    incidentId: string,
    coords: GeoCoordinate,
    source?: 'manual_pin' | 'manual_placement' | 'browser_geolocation' | 'imported_gis_dataset',
    reliabilityNote?: string
  ) => void;
}) {
  const map = useMap();
  const routesLib = useMapsLibrary('routes');
  const apiStatus = useApiLoadingStatus();
  const [infoMarkerPos, setInfoMarkerPos] = useState<google.maps.LatLngLiteral | null>(null);

  useEffect(() => {
    if (apiStatus === APILoadingStatus.AUTH_FAILURE || apiStatus === APILoadingStatus.FAILED) {
      dispatchGmpQuotaExceeded();
    }
  }, [apiStatus]);

  useEffect(() => {
    if (!map) return;
    if (customCenter) {
      map.panTo(customCenter);
      map.setZoom(14);
      return;
    }
    const zone =
      CHENNAI_PILOT_ZONES.find((z) => z.id === selectedPilotZoneId) ??
      CHENNAI_PILOT_ZONES[0];
    map.panTo(zone.center);
    map.setZoom(zone.zoom);
  }, [map, selectedPilotZoneId, customCenter]);

  // Auto-pan to first imported feature if no customCenter and zone is all Chennai and an import just loaded
  const lastCenteredDatasetRef = useRef<string>('');
  useEffect(() => {
    if (!map || importedDatasets.length === 0) return;
    const latest = importedDatasets[0];
    if (latest.datasetId === lastCenteredDatasetRef.current) return;
    const firstFeat = latest.features[0];
    if (!firstFeat) return;
    const coord = Array.isArray(firstFeat.coordinates)
      ? firstFeat.coordinates[0]
      : firstFeat.coordinates;
    if (coord && selectedPilotZoneId === 'chennai_all' && !customCenter) {
      lastCenteredDatasetRef.current = latest.datasetId;
      map.panTo(coord);
      map.setZoom(12);
    }
  }, [map, importedDatasets, selectedPilotZoneId, customCenter]);

  const computeAdvisoryRoute = useCallback(
    async (origin: GeoCoordinate, targetFacility: FacilityInfo) => {
      if (!routesLib) {
        throw new Error('Google Maps Routes library is still loading.');
      }
      try {
        const res = await routesLib.Route.computeRoutes({
          origin: { lat: origin.lat, lng: origin.lng },
          destination: {
            lat: targetFacility.coordinates.lat,
            lng: targetFacility.coordinates.lng,
          },
          travelMode: routesLib.TravelMode.DRIVING,
          fields: ['distanceMeters', 'durationMillis', 'path', 'viewport'],
        });

        const first = res.routes?.[0];
        if (!first || !first.path || first.path.length === 0) {
          throw new Error('No road route returned between origin and facility.');
        }

        const path: google.maps.LatLngLiteral[] = first.path.map((pt) => ({
          lat: pt.lat,
          lng: pt.lng,
        }));
        const distanceKm = Number(((first.distanceMeters ?? 0) / 1000).toFixed(2));
        const estimatedMinutes = Math.max(
          1,
          Math.round((first.durationMillis ?? 0) / 60000)
        );

        if (map && first.viewport) {
          map.fitBounds(first.viewport);
        }

        setSelectedFeature({
          title: `Advisory Route to ${targetFacility.name}`,
          detail: `${distanceKm} km · est. ${estimatedMinutes} min via Google Routes API.`,
          coords: `${targetFacility.coordinates.lat.toFixed(5)}, ${targetFacility.coordinates.lng.toFixed(5)}`,
          provenance: 'google_routes_api',
          freshness: 'Live Routing Geometry',
          roadNote:
            'Road accessibility: UNKNOWN — routing service does NOT verify flood safety or road passability.',
        });

        window.dispatchEvent(
          new CustomEvent<ComputedRouteSummary>('resqai-route-computed', {
            detail: {
              fromLabel: activeIncident?.incidentName ?? 'Selected Origin',
              toLabel: targetFacility.name,
              distanceKm,
              estimatedMinutes,
              path,
              cautionNote:
                'Road accessibility: UNKNOWN — routing service does NOT verify flood passability.',
            },
          })
        );
      } catch (err) {
        if (isQuotaExceededError(err)) {
          dispatchGmpQuotaExceeded();
        }
        throw err;
      }
    },
    [routesLib, map, activeIncident, setSelectedFeature]
  );

  useEffect(() => {
    onComputeRouteReady(computeAdvisoryRoute);
  }, [computeAdvisoryRoute, onComputeRouteReady]);

  const handleMapClick = (ev: MapMouseEvent) => {
    if (!pinPlacementMode || !activeIncident || !ev.detail.latLng) return;
    const coords: GeoCoordinate = {
      lat: Number(ev.detail.latLng.lat.toFixed(6)),
      lng: Number(ev.detail.latLng.lng.toFixed(6)),
    };
    onManualLocationUpdate(
      activeIncident.incidentId,
      coords,
      'manual_pin',
      'Manually placed by operator on Chennai map — NOT GPS-verified.'
    );
    setPinPlacementMode(false);
    setInfoMarkerPos(coords);
    setSelectedFeature({
      title: `${activeIncident.incidentName} (Manual Pin)`,
      detail: 'Operator manually pinned incident location on Chennai map (NOT GPS-verified).',
      coords: `${coords.lat.toFixed(5)}, ${coords.lng.toFixed(5)}`,
      provenance: 'manual_pin (not GPS-verified)',
      freshness: 'Manual Operator Placement',
      severity: activeIncident.severity,
    });
  };

  const activeDetections = useMemo(
    () =>
      detections.filter(
        (d) => d.incidentId === activeIncident?.incidentId && d.coordinates !== null
      ),
    [detections, activeIncident]
  );

  const importedPointFeatures = useMemo(() => {
    return importedDatasets.flatMap((ds) =>
      ds.features
        .filter((f) => f.geometryType === 'Point' && !Array.isArray(f.coordinates))
        .map((f) => ({
          ...f,
          resolvedLayer: resolveFeatureLayerType(f, ds.defaultLayerType),
          coord: f.coordinates as GeoCoordinate,
          datasetId: ds.datasetId,
          datasetName: ds.datasetName,
          sourceLabel: ds.sourceLabel,
          collectionDate: ds.collectionDate,
          lastUpdated: ds.lastUpdated,
          dataStatus: ds.dataStatus,
        }))
        .filter((item) => layerMatchesVisibility(item.resolvedLayer, layers))
    );
  }, [importedDatasets, layers]);

  return (
    <div className="space-y-3">
      <ChennaiPlacesSearch
        onPlaceSelected={(place) => {
          setInfoMarkerPos({ lat: place.lat, lng: place.lng });
          setSelectedFeature({
            title: place.name,
            detail: place.address,
            coords: `${place.lat.toFixed(5)}, ${place.lng.toFixed(5)}`,
            provenance: 'google_places_autocomplete',
            freshness: 'Places Search Result',
          });
        }}
      />

      {apiStatus === APILoadingStatus.FAILED || apiStatus === APILoadingStatus.AUTH_FAILURE ? (
        <div className="h-[500px] rounded-xl border border-amber-500/40 bg-[#070D19] flex flex-col items-center justify-center p-6 text-center space-y-2">
          <AlertTriangle className="w-7 h-7 text-amber-400" aria-hidden="true" />
          <h3 className="text-sm font-semibold text-slate-100">
            Google Maps Unavailable or Quota Reached
          </h3>
          <p className="text-xs text-slate-300 max-w-md">
            Verify `VITE_GOOGLE_MAPS_API_KEY` and quota limits in Google Cloud. Manual coordinate
            entry, incident filters, and CSV/GeoJSON exports remain available.
          </p>
        </div>
      ) : (
        <div
          className={`w-full h-[500px] rounded-xl overflow-hidden border border-slate-800 ${
            pinPlacementMode ? 'ring-2 ring-amber-500/80 cursor-crosshair' : ''
          }`}
        >
          <GoogleMap
            mapId="DEMO_MAP_ID"
            defaultCenter={CHENNAI_PILOT_ZONES[0].center}
            defaultZoom={CHENNAI_PILOT_ZONES[0].zoom}
            mapTypeId={mapTypeId}
            colorScheme={
              mapTypeId === 'roadmap' || mapTypeId === 'terrain' ? ColorScheme.DARK : undefined
            }
            gestureHandling="greedy"
            onClick={handleMapClick}
            internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
            style={{ width: '100%', height: '100%' }}
          >
            <ChennaiVectorLayers
              layers={layers}
              roadConditions={roadConditions}
              importedDatasets={importedDatasets}
              advisoryRoutePath={advisoryRoute?.path ?? null}
              onSelectFeature={(info) => {
                setSelectedFeature(info);
              }}
            />

            {/* Incidents */}
            {layers.incidents &&
              incidents.map((inc) => {
                if (!inc.location.coordinates) return null;
                const isSelected = inc.incidentId === activeIncident?.incidentId;
                const bg =
                  inc.severity === 'critical'
                    ? '#DC2626'
                    : inc.severity === 'high'
                    ? '#EA580C'
                    : inc.severity === 'medium'
                    ? '#D97706'
                    : '#0284C7';
                return (
                  <AdvancedMarker
                    key={inc.incidentId}
                    position={inc.location.coordinates}
                    title={`${inc.incidentId}: ${inc.incidentName}`}
                    onClick={() => {
                      onSelectIncident(inc.incidentId);
                      setInfoMarkerPos(inc.location.coordinates!);
                      setSelectedFeature({
                        title: `${inc.incidentId} · ${inc.incidentName}`,
                        detail: inc.summary,
                        coords: `${inc.location.coordinates!.lat.toFixed(5)}, ${inc.location.coordinates!.lng.toFixed(5)}`,
                        provenance: `${inc.location.coordinateSource}${
                          inc.location.coordinates?.accuracyMeters
                            ? ` (±${inc.location.coordinates.accuracyMeters}m)`
                            : ''
                        }`,
                        freshness: formatFreshnessLabel(inc.dataStatus),
                        severity: inc.severity,
                        roadNote: `Road accessibility: ${(inc.roadAccessibility ?? 'unknown').toUpperCase()}`,
                      });
                    }}
                  >
                    <Pin
                      background={bg}
                      borderColor={isSelected ? '#FFFFFF' : '#0F172A'}
                      glyphColor="#FFFFFF"
                      scale={isSelected ? 1.2 : 1.0}
                    />
                  </AdvancedMarker>
                );
              })}

            {/* AI Detections */}
            {layers.detections &&
              activeDetections.map((det) => {
                const bg =
                  det.objectClass === 'Person'
                    ? 'bg-red-500 border-white'
                    : det.objectClass === 'Vehicle'
                    ? 'bg-orange-500 border-white'
                    : det.objectClass === 'Road'
                    ? 'bg-amber-400 border-slate-900'
                    : 'bg-sky-400 border-slate-900';
                return (
                  <AdvancedMarker
                    key={det.detectionId}
                    position={det.coordinates!}
                    title={`${det.objectClass}: ${det.labelDetail}`}
                    onClick={() => {
                      setInfoMarkerPos(det.coordinates!);
                      setSelectedFeature({
                        title: `${det.objectClass} · ${det.detectionId}`,
                        detail: `${det.labelDetail} (Conf ${(det.confidence * 100).toFixed(0)}%)`,
                        coords: `${det.coordinates!.lat.toFixed(5)}, ${det.coordinates!.lng.toFixed(5)}`,
                        provenance: `${det.coordinateSource} (${det.georeferencingStatus ?? 'estimated_centroid'})`,
                        freshness: formatFreshnessLabel(activeIncident?.dataStatus),
                      });
                    }}
                  >
                    <div
                      className={`w-3.5 h-3.5 rounded-full border-2 shadow ${bg}`}
                      aria-label={`Detection ${det.detectionId}`}
                    />
                  </AdvancedMarker>
                );
              })}

            {/* Demo-mode / facility props (only populated from demoMode or imported facilities) */}
            {layers.facilities &&
              facilities.map((fac) => (
                <AdvancedMarker
                  key={fac.facilityId}
                  position={fac.coordinates}
                  title={fac.name}
                  onClick={() => {
                    setInfoMarkerPos(fac.coordinates);
                    setSelectedFeature({
                      title: fac.name,
                      detail: `${fac.type.replace('_', ' ')} · ${fac.distanceKm} km · ${fac.statusNote}`,
                      coords: `${fac.coordinates.lat.toFixed(5)}, ${fac.coordinates.lng.toFixed(5)}`,
                      provenance: fac.source,
                      freshness: formatFreshnessLabel(fac.dataStatus),
                    });
                  }}
                >
                  <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-950/95 border border-emerald-400 text-[10px] font-semibold text-emerald-100 shadow">
                    <Hospital className="w-3 h-3 text-emerald-300" aria-hidden="true" />
                    <span>
                      {fac.type === 'hospital'
                        ? 'Hosp'
                        : fac.type === 'fire_station'
                        ? 'Fire'
                        : 'Shelter'}
                    </span>
                  </div>
                </AdvancedMarker>
              ))}

            {/* Imported Dataset Point Markers — Styled Distinctly Per Layer */}
            {importedPointFeatures.map((pt) => {
              const lower = `${pt.category} ${pt.title}`.toLowerCase();
              return (
                <AdvancedMarker
                  key={`${pt.datasetId}-${pt.featureId}`}
                  position={pt.coord}
                  title={`${pt.title} (${getLayerDisplayName(pt.resolvedLayer)})`}
                  onClick={() => {
                    setInfoMarkerPos(pt.coord);
                    setSelectedFeature({
                      title: pt.title,
                      detail: `${pt.datasetName} · Collected ${pt.collectionDate}`,
                      coords: `${pt.coord.lat.toFixed(5)}, ${pt.coord.lng.toFixed(5)}`,
                      provenance: pt.sourceLabel,
                      freshness: formatFreshnessLabel(pt.dataStatus),
                      lastUpdated: new Date(pt.lastUpdated).toLocaleString(),
                      layerLabel: getLayerDisplayName(pt.resolvedLayer),
                      severity: pt.severity,
                      roadNote:
                        pt.resolvedLayer === 'road' || pt.roadAccessibility !== 'unknown'
                          ? `Road accessibility: ${(pt.roadAccessibility ?? 'unknown').toUpperCase()}`
                          : undefined,
                    });
                  }}
                >
                  {pt.resolvedLayer === 'emergency_facility' ? (
                    <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-teal-950/95 border border-teal-400 text-[10px] font-semibold text-teal-100 shadow">
                      {lower.includes('fire') ? (
                        <Flame className="w-3 h-3 text-orange-300" aria-hidden="true" />
                      ) : lower.includes('shelter') || lower.includes('relief') ? (
                        <Tent className="w-3 h-3 text-teal-300" aria-hidden="true" />
                      ) : (
                        <Hospital className="w-3 h-3 text-emerald-300" aria-hidden="true" />
                      )}
                      <span className="max-w-[90px] truncate">{pt.title}</span>
                    </div>
                  ) : pt.resolvedLayer === 'waterbody' ? (
                    <div className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-cyan-950/95 border-2 border-cyan-400 text-cyan-200 shadow">
                      <Droplets className="w-3.5 h-3.5" aria-hidden="true" />
                    </div>
                  ) : pt.resolvedLayer === 'road' ? (
                    <div
                      className={`w-4 h-4 rounded-sm border-2 border-white shadow ${
                        pt.roadAccessibility === 'flooded_impassable'
                          ? 'bg-red-500'
                          : pt.roadAccessibility === 'partially_blocked'
                          ? 'bg-orange-500'
                          : 'bg-amber-400'
                      }`}
                    />
                  ) : (
                    <div
                      className={`w-4 h-4 rotate-45 border-2 border-white shadow ${
                        pt.severity === 'critical'
                          ? 'bg-red-500'
                          : pt.severity === 'high'
                          ? 'bg-orange-500'
                          : 'bg-fuchsia-500'
                      }`}
                    />
                  )}
                </AdvancedMarker>
              );
            })}

            {infoMarkerPos && selectedFeature && (
              <InfoWindow
                position={infoMarkerPos}
                onCloseClick={() => setInfoMarkerPos(null)}
              >
                <div className="max-w-[250px] text-slate-900 space-y-1 text-xs">
                  <div className="font-bold">{selectedFeature.title}</div>
                  {selectedFeature.layerLabel && (
                    <div className="text-[10px] font-semibold text-sky-700">
                      {selectedFeature.layerLabel}
                    </div>
                  )}
                  <p className="text-[11px] leading-snug">{selectedFeature.detail}</p>
                  <div className="text-[10px] font-mono text-slate-700">
                    {selectedFeature.coords}
                  </div>
                  <div className="text-[10px] text-slate-600">
                    Source: {selectedFeature.provenance} · {selectedFeature.freshness}
                  </div>
                  {selectedFeature.lastUpdated && (
                    <div className="text-[10px] text-slate-500">
                      Updated: {selectedFeature.lastUpdated}
                    </div>
                  )}
                </div>
              </InfoWindow>
            )}
          </GoogleMap>
        </div>
      )}
    </div>
  );
}

export function InteractiveMapView({
  incidents,
  selectedIncidentId,
  onSelectIncident,
  detections,
  facilities,
  routes,
  roadConditions,
  importedDatasets,
  selectedPilotZoneId,
  onSelectPilotZone,
  onManualLocationUpdate,
  demoModeEnabled,
  onNavigate,
}: InteractiveMapViewProps) {
  const [pinPlacementMode, setPinPlacementMode] = useState(false);
  const [selectedFeature, setSelectedFeature] = useState<SelectedFeatureInfo | null>(null);
  const [layers, setLayers] = useState<MapLayerVisibility>({
    ...DEFAULT_MAP_LAYERS,
    referenceWaterbodies: demoModeEnabled,
  });
  const [filters, setFilters] = useState<MapFilterState>(DEFAULT_MAP_FILTERS);
  const [mapTypeId, setMapTypeId] = useState<'roadmap' | 'hybrid' | 'satellite' | 'terrain'>(
    'roadmap'
  );
  const [manualLat, setManualLat] = useState('');
  const [manualLng, setManualLng] = useState('');
  const [manualError, setManualError] = useState<string | null>(null);
  const [geoActionMsg, setGeoActionMsg] = useState<string | null>(null);
  const [isLocatingBrowser, setIsLocatingBrowser] = useState(false);
  const [customCenter, setCustomCenter] = useState<{ lat: number; lng: number } | null>(null);

  const [selectedFacilityId, setSelectedFacilityId] = useState<string>('');
  const [advisoryRoute, setAdvisoryRoute] = useState<ComputedRouteSummary | null>(null);
  const [routeError, setRouteError] = useState<string | null>(null);
  const [computingRoute, setComputingRoute] = useState(false);
  const computeRouteFnRef = useRef<
    ((origin: GeoCoordinate, fac: FacilityInfo) => Promise<void>) | null
  >(null);

  useEffect(() => {
    const handler = (e: Event) => {
      const custom = e as CustomEvent<ComputedRouteSummary>;
      if (custom.detail) {
        setAdvisoryRoute(custom.detail);
      }
    };
    window.addEventListener('resqai-route-computed', handler);
    return () => window.removeEventListener('resqai-route-computed', handler);
  }, []);

  const filteredIncidents = useMemo(
    () => filterIncidentsForMap(incidents, filters),
    [incidents, filters]
  );

  const visibleDatasets = useMemo(() => {
    if (filters.datasetId === 'all') return importedDatasets;
    return importedDatasets.filter((ds) => ds.datasetId === filters.datasetId);
  }, [importedDatasets, filters.datasetId]);

  const activeIncident =
    filteredIncidents.find((i) => i.incidentId === selectedIncidentId) ??
    incidents.find((i) => i.incidentId === selectedIncidentId) ??
    filteredIncidents[0] ??
    incidents[0];

  const rankedFacilities = useMemo(
    () =>
      getNearbyChennaiFacilities(
        activeIncident?.location.coordinates ?? CHENNAI_DEFAULT_CENTER,
        facilities
      ),
    [activeIncident, facilities]
  );

  useEffect(() => {
    if (!selectedFacilityId && rankedFacilities[0]) {
      setSelectedFacilityId(rankedFacilities[0].facilityId);
    }
  }, [rankedFacilities, selectedFacilityId]);

  const activePilotZone =
    CHENNAI_PILOT_ZONES.find((z) => z.id === selectedPilotZoneId) ?? CHENNAI_PILOT_ZONES[0];

  const importedLocationFeatures = useMemo(
    () =>
      importedDatasets.flatMap((ds) =>
        ds.features
          .map((f) => {
            const coord = Array.isArray(f.coordinates) ? f.coordinates[0] : f.coordinates;
            if (!coord) return null;
            return {
              key: `${ds.datasetId}:${f.featureId}`,
              label: `${f.title} (${ds.sourceLabel})`,
              coord,
            };
          })
          .filter((item): item is { key: string; label: string; coord: GeoCoordinate } => item !== null)
      ),
    [importedDatasets]
  );

  const handleManualLatLngSubmit = (e: FormEvent) => {
    e.preventDefault();
    setManualError(null);
    setGeoActionMsg(null);
    if (!activeIncident) return;
    const check = validateCoordinates(manualLat, manualLng);
    if (!check.valid || !check.coordinates) {
      setManualError(check.error ?? 'Enter valid WGS84 latitude and longitude.');
      return;
    }
    onManualLocationUpdate(
      activeIncident.incidentId,
      check.coordinates,
      'manual_pin',
      'Manually entered by operator — NOT GPS-verified.'
    );
    setCustomCenter(check.coordinates);
    setSelectedFeature({
      title: `${activeIncident.incidentName} (Manual Entry)`,
      detail: 'Operator manually entered incident coordinates (NOT GPS-verified).',
      coords: `${check.coordinates.lat.toFixed(5)}, ${check.coordinates.lng.toFixed(5)}`,
      provenance: 'manual_pin (not GPS-verified)',
      freshness: 'Manual Operator Placement',
      severity: activeIncident.severity,
    });
    setManualLat('');
    setManualLng('');
  };

  const handleUseBrowserLocationOnMap = () => {
    setManualError(null);
    setGeoActionMsg(null);
    if (!activeIncident) return;
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setManualError('Browser geolocation is unavailable in this environment.');
      return;
    }
    setIsLocatingBrowser(true);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const hasAcc =
          typeof position.coords.accuracy === 'number' &&
          Number.isFinite(position.coords.accuracy) &&
          position.coords.accuracy > 0;
        const coords: GeoCoordinate = {
          lat: Number(position.coords.latitude.toFixed(6)),
          lng: Number(position.coords.longitude.toFixed(6)),
          ...(hasAcc ? { accuracyMeters: Number(position.coords.accuracy.toFixed(1)) } : {}),
        };
        onManualLocationUpdate(
          activeIncident.incidentId,
          coords,
          'browser_geolocation',
          'Updated via explicit user-permitted browser geolocation.'
        );
        setCustomCenter({ lat: coords.lat, lng: coords.lng });
        setSelectedFeature({
          title: `${activeIncident.incidentName} (Browser Geolocation)`,
          detail: 'Location shared by explicit operator browser permission.',
          coords: `${coords.lat.toFixed(5)}, ${coords.lng.toFixed(5)}`,
          provenance: hasAcc
            ? `browser_geolocation (±${coords.accuracyMeters} m)`
            : 'browser_geolocation',
          freshness: 'Opt-In Device Geolocation',
          severity: activeIncident.severity,
        });
        setGeoActionMsg(
          hasAcc
            ? `Assigned browser location (±${coords.accuracyMeters} m accuracy).`
            : 'Assigned browser location (device did not report accuracy).'
        );
        setIsLocatingBrowser(false);
      },
      (err) => {
        setIsLocatingBrowser(false);
        setManualError(
          err.code === err.PERMISSION_DENIED
            ? 'Browser geolocation permission denied. Use manual map pin or enter coordinates.'
            : 'Unable to retrieve browser location.'
        );
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    );
  };

  const handleComputeRouteClick = async () => {
    setRouteError(null);
    const origin = activeIncident?.location.coordinates ?? importedLocationFeatures[0]?.coord;
    if (!origin) {
      setRouteError('Import a Chennai dataset or analyze a georeferenced incident first.');
      return;
    }
    const fac =
      rankedFacilities.find((f) => f.facilityId === selectedFacilityId) ?? rankedFacilities[0];
    if (!fac || !computeRouteFnRef.current) {
      setRouteError('Select a target emergency facility and ensure Google Maps Routes is ready.');
      return;
    }
    setComputingRoute(true);
    try {
      await computeRouteFnRef.current(origin, fac);
    } catch (err) {
      setRouteError(
        err instanceof Error ? err.message : 'Unable to calculate advisory route.'
      );
    } finally {
      setComputingRoute(false);
    }
  };

  const toggleLayer = (key: keyof MapLayerVisibility) => {
    setLayers((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const totalImportedFeatures = visibleDatasets.reduce((sum, ds) => sum + ds.recordCount, 0);

  return (
    <div className="space-y-6">
      {!demoModeEnabled && incidents.length === 0 && importedDatasets.length === 0 ? (
        <NoticeBanner
          variant="warning"
          title="Clean Map State (No Real Chennai Datasets Imported Yet)"
          message="Demo Mode is OFF. No fictional Chennai flood markers or demo facilities are loaded. Import genuine Chennai CSV, GeoJSON, or KML datasets (flood locations, roads, waterbodies, hospitals, fire stations, shelters) or analyze imagery to populate the map."
          action={
            onNavigate && (
              <button
                type="button"
                onClick={() => onNavigate('datasets')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold whitespace-nowrap"
              >
                <Database className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Import Chennai Data</span>
              </button>
            )
          }
        />
      ) : (
        <NoticeBanner
          variant="info"
          title={
            demoModeEnabled
              ? 'Demo Mode Active · Simulated Chennai Sample Map'
              : 'ResQAI Chennai Live & Imported Data Map'
          }
          message={`Pilot Zone: ${activePilotZone.name} (${activePilotZone.wardLabel}). Showing ${totalImportedFeatures} imported GIS features across ${visibleDatasets.length} dataset(s) and ${filteredIncidents.length} incident(s). Road passability defaults to UNKNOWN.`}
        />
      )}

      {activeIncident && !activeIncident.location.coordinates && (
        <NoticeBanner
          variant="warning"
          title="Location Required"
          message={`Incident "${activeIncident.incidentName}" has no EXIF/drone GPS metadata. Use "Manual Pin Correction", "Use Browser Location", or select an imported GIS record.`}
        />
      )}

      {/* Pilot Zone & Multi-Criteria Filter Bar */}
      <SectionPanel
        title="Chennai Pilot Zones, Layers & Data Filters"
        subtitle="Switch neighborhood focus, filter imported datasets, and toggle flood, road, waterbody, and facility layers"
      >
        <div className="grid grid-cols-1 md:grid-cols-6 gap-3 mb-4">
          <div>
            <label htmlFor="pilot-zone-select" className="block text-[11px] text-slate-400 mb-1">
              Configurable Pilot Area
            </label>
            <select
              id="pilot-zone-select"
              value={selectedPilotZoneId}
              onChange={(e) => {
                setCustomCenter(null);
                onSelectPilotZone(e.target.value);
              }}
              className="w-full bg-[#090E1A] border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-100"
            >
              {CHENNAI_PILOT_ZONES.map((z) => (
                <option key={z.id} value={z.id}>
                  {z.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="filter-dataset" className="block text-[11px] text-slate-400 mb-1">
              Imported Dataset Filter
            </label>
            <select
              id="filter-dataset"
              value={filters.datasetId}
              onChange={(e) =>
                setFilters((f) => ({ ...f, datasetId: e.target.value }))
              }
              className="w-full bg-[#090E1A] border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-100"
            >
              <option value="all">All Imported Datasets ({importedDatasets.length})</option>
              {importedDatasets.map((ds) => (
                <option key={ds.datasetId} value={ds.datasetId}>
                  {ds.datasetName} ({ds.recordCount})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="filter-severity" className="block text-[11px] text-slate-400 mb-1">
              Severity Filter
            </label>
            <select
              id="filter-severity"
              value={filters.severity}
              onChange={(e) =>
                setFilters((f) => ({
                  ...f,
                  severity: e.target.value as MapFilterState['severity'],
                }))
              }
              className="w-full bg-[#090E1A] border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-100"
            >
              <option value="all">All Severities</option>
              <option value="critical">Critical</option>
              <option value="high">High</option>
              <option value="medium">Medium</option>
              <option value="low">Low</option>
            </select>
          </div>
          <div>
            <label htmlFor="filter-source" className="block text-[11px] text-slate-400 mb-1">
              Location Source
            </label>
            <select
              id="filter-source"
              value={filters.locationSource}
              onChange={(e) =>
                setFilters((f) => ({
                  ...f,
                  locationSource: e.target.value as 'all' | CoordinateSource,
                }))
              }
              className="w-full bg-[#090E1A] border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-100"
            >
              <option value="all">All Location Sources</option>
              <option value="uav_telemetry">UAV / Drone Telemetry</option>
              <option value="drone_gps">Drone GPS</option>
              <option value="exif_gps">EXIF GPS</option>
              <option value="browser_geolocation">Browser Geolocation</option>
              <option value="imported_gis_dataset">Imported GIS Data</option>
              <option value="manual_pin">Manual Pin (Not GPS-Verified)</option>
              <option value="manual_placement">Manual Placement (Not GPS-Verified)</option>
            </select>
          </div>
          <div>
            <label htmlFor="filter-date" className="block text-[11px] text-slate-400 mb-1">
              Date Window
            </label>
            <select
              id="filter-date"
              value={filters.dateRange}
              onChange={(e) =>
                setFilters((f) => ({
                  ...f,
                  dateRange: e.target.value as MapFilterState['dateRange'],
                }))
              }
              className="w-full bg-[#090E1A] border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-100"
            >
              <option value="all">All Dates</option>
              <option value="today">Last 24 Hours</option>
              <option value="last_7_days">Last 7 Days</option>
            </select>
          </div>
          <div>
            <label htmlFor="filter-status" className="block text-[11px] text-slate-400 mb-1">
              Incident Status
            </label>
            <select
              id="filter-status"
              value={filters.status}
              onChange={(e) =>
                setFilters((f) => ({
                  ...f,
                  status: e.target.value as MapFilterState['status'],
                }))
              }
              className="w-full bg-[#090E1A] border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-100"
            >
              <option value="all">All Statuses</option>
              <option value="analyzed">Analyzed</option>
              <option value="in_progress">In Progress</option>
              <option value="dispatched">Dispatched</option>
              <option value="requires_location">Requires Location</option>
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-800">
          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-400 mr-1">
            <Layers className="w-3.5 h-3.5 text-sky-400" aria-hidden="true" />
            <span>Map Layers:</span>
          </span>
          {(
            [
              ['importedFloodLocations', 'Flood Locations (Imported)'],
              ['importedRoads', 'Roads (Imported)'],
              ['importedWaterbodies', 'Waterbodies & Rivers (Imported)'],
              ['importedFacilities', 'Hospitals / Fire / Shelters (Imported)'],
              ['incidents', 'Analyzed Incidents'],
              ['detections', 'AI Detections'],
              ['adminZones', 'GCC Zone Boundaries (Ref)'],
              ['referenceWaterbodies', 'Hydrology Basemap (Ref)'],
            ] as Array<[keyof MapLayerVisibility, string]>
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => toggleLayer(key)}
              aria-pressed={layers[key]}
              className={`px-2.5 py-1 rounded-lg border text-[11px] font-medium transition-colors ${
                layers[key]
                  ? 'bg-sky-600/20 border-sky-500/60 text-sky-200'
                  : 'bg-[#090E1A] border-slate-800 text-slate-400 hover:text-slate-200'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </SectionPanel>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        <SectionPanel
          title="Chennai Interactive Disaster Map"
          subtitle={`${totalImportedFeatures} imported GIS feature(s) · ${filteredIncidents.length} incident(s) · ${activePilotZone.floodRiskNotes}`}
          action={
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Map base style"
                value={mapTypeId}
                onChange={(e) =>
                  setMapTypeId(
                    e.target.value as 'roadmap' | 'hybrid' | 'satellite' | 'terrain'
                  )
                }
                className="bg-[#090E1A] border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-100"
              >
                <option value="roadmap">Roadmap</option>
                <option value="hybrid">Hybrid Satellite</option>
                <option value="satellite">Satellite</option>
                <option value="terrain">Terrain</option>
              </select>
              <button
                type="button"
                disabled={!activeIncident}
                onClick={() => setPinPlacementMode((prev) => !prev)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors disabled:opacity-40 ${
                  pinPlacementMode
                    ? 'bg-amber-600 text-white'
                    : 'bg-sky-600 hover:bg-sky-500 text-white'
                }`}
              >
                <Crosshair className="w-3.5 h-3.5" aria-hidden="true" />
                <span>
                  {pinPlacementMode ? 'Click Map to Pin Incident' : 'Manual Pin Correction'}
                </span>
              </button>
            </div>
          }
          className="xl:col-span-8"
        >
          {!MAPS_API_KEY ? (
            <div className="h-[500px] rounded-xl border border-amber-500/40 bg-[#070D19] flex flex-col items-center justify-center p-6 text-center space-y-2">
              <AlertTriangle className="w-7 h-7 text-amber-400" aria-hidden="true" />
              <h3 className="text-sm font-semibold text-slate-100">
                Google Maps API Key Not Loaded
              </h3>
              <p className="text-xs text-slate-300 max-w-md">
                Configure VITE_GOOGLE_MAPS_API_KEY in AI Studio Secrets and reload to render live
                Chennai Google Maps tiles, Places search, and Routes API paths.
              </p>
            </div>
          ) : (
            <APIProvider apiKey={MAPS_API_KEY} language="en" region="IN">
              <ChennaiMapInner
                incidents={filteredIncidents}
                activeIncident={activeIncident}
                onSelectIncident={onSelectIncident}
                detections={detections}
                facilities={rankedFacilities}
                roadConditions={roadConditions}
                importedDatasets={visibleDatasets}
                layers={layers}
                pinPlacementMode={pinPlacementMode}
                setPinPlacementMode={setPinPlacementMode}
                selectedPilotZoneId={selectedPilotZoneId}
                customCenter={customCenter}
                mapTypeId={mapTypeId}
                selectedFeature={selectedFeature}
                setSelectedFeature={setSelectedFeature}
                advisoryRoute={advisoryRoute}
                onComputeRouteReady={(fn) => {
                  computeRouteFnRef.current = fn;
                }}
                onManualLocationUpdate={onManualLocationUpdate}
              />
            </APIProvider>
          )}
        </SectionPanel>

        <div className="xl:col-span-4 space-y-6">
          <SectionPanel
            title="Selected Feature Inspector"
            subtitle="Coordinates, dataset source, last-updated date, and safety advisory"
          >
            {selectedFeature ? (
              <div className="space-y-2.5 text-xs">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="font-semibold text-slate-100">{selectedFeature.title}</h3>
                    {selectedFeature.layerLabel && (
                      <span className="text-[11px] font-medium text-sky-300">
                        {selectedFeature.layerLabel}
                      </span>
                    )}
                  </div>
                  {selectedFeature.severity && (
                    <SeverityLabel severity={selectedFeature.severity} />
                  )}
                </div>
                <p className="text-slate-300 leading-relaxed">{selectedFeature.detail}</p>
                {selectedFeature.roadNote && (
                  <p className="text-[11px] text-amber-300 font-medium">
                    {selectedFeature.roadNote}
                  </p>
                )}
                <div className="pt-2 border-t border-slate-800 space-y-1 text-[11px] text-slate-400 font-mono">
                  <div>Coords: {selectedFeature.coords}</div>
                  <div>Source: {selectedFeature.provenance}</div>
                  <div>Status: {selectedFeature.freshness}</div>
                  {selectedFeature.lastUpdated && (
                    <div>Last Updated: {selectedFeature.lastUpdated}</div>
                  )}
                </div>
              </div>
            ) : (
              <div className="text-xs text-slate-400 flex items-center gap-2 py-3">
                <MapPin className="w-4 h-4 text-sky-400 shrink-0" aria-hidden="true" />
                <span>
                  Select any imported Chennai flood marker, road, waterbody, facility, or incident
                  on the map to inspect provenance.
                </span>
              </div>
            )}

            {activeIncident ? (
              <>
                <div className="mt-3 p-2.5 rounded-lg bg-[#090E1A] border border-slate-800 text-[11px] space-y-1">
                  <div className="font-semibold text-slate-200">
                    Active: {activeIncident.incidentId} (
                    {activeIncident.location.georeferencingStatus ?? 'georeferenced'})
                  </div>
                  <div className="text-slate-400">
                    Source:{' '}
                    <span className="font-mono text-slate-300">
                      {activeIncident.location.coordinateSource}
                    </span>
                    {activeIncident.location.coordinates?.accuracyMeters
                      ? ` · ±${activeIncident.location.coordinates.accuracyMeters} m`
                      : ''}
                  </div>
                  <div className="text-slate-400">{activeIncident.location.reliabilityNote}</div>
                </div>

                <form
                  onSubmit={handleManualLatLngSubmit}
                  className="mt-4 pt-4 border-t border-slate-800 space-y-2.5"
                >
                  <div className="text-[11px] font-semibold text-slate-300">
                    Assign Incident Location ({activeIncident.incidentId})
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="text"
                      inputMode="decimal"
                      value={manualLat}
                      onChange={(e) => setManualLat(e.target.value)}
                      placeholder="Lat (12.9756)"
                      aria-label="Manual incident latitude"
                      className="bg-[#090E1A] border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs font-mono text-slate-100"
                    />
                    <input
                      type="text"
                      inputMode="decimal"
                      value={manualLng}
                      onChange={(e) => setManualLng(e.target.value)}
                      placeholder="Lng (80.2207)"
                      aria-label="Manual incident longitude"
                      className="bg-[#090E1A] border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs font-mono text-slate-100"
                    />
                  </div>
                  {manualError && <p className="text-[11px] text-red-300">{manualError}</p>}
                  {geoActionMsg && <p className="text-[11px] text-emerald-300">{geoActionMsg}</p>}
                  <button
                    type="submit"
                    className="w-full px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold text-slate-100"
                  >
                    Save Manual Placement (Not GPS-Verified)
                  </button>

                  <button
                    type="button"
                    onClick={handleUseBrowserLocationOnMap}
                    disabled={isLocatingBrowser}
                    className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#090E1A] hover:bg-slate-800 border border-slate-700 text-xs font-medium text-sky-300"
                  >
                    <LocateFixed className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>
                      {isLocatingBrowser
                        ? 'Requesting Browser Location...'
                        : 'Use Current Browser Location (Opt-In)'}
                    </span>
                  </button>

                  {importedLocationFeatures.length > 0 && (
                    <div>
                      <label htmlFor="map-gis-assign" className="block text-[11px] text-slate-400 mb-1">
                        Or Assign from Imported Chennai GIS Dataset
                      </label>
                      <select
                        id="map-gis-assign"
                        defaultValue=""
                        onChange={(e) => {
                          const picked = importedLocationFeatures.find(
                            (item) => item.key === e.target.value
                          );
                          if (picked) {
                            onManualLocationUpdate(
                              activeIncident.incidentId,
                              { lat: picked.coord.lat, lng: picked.coord.lng },
                              'imported_gis_dataset',
                              `Assigned from imported GIS record: ${picked.label}`
                            );
                            setCustomCenter({ lat: picked.coord.lat, lng: picked.coord.lng });
                            setGeoActionMsg(`Assigned GIS location: ${picked.label}`);
                          }
                        }}
                        className="w-full bg-[#090E1A] border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-100"
                      >
                        <option value="">Select GIS feature...</option>
                        {importedLocationFeatures.map((item) => (
                          <option key={item.key} value={item.key}>
                            {item.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </form>
              </>
            ) : (
              <p className="mt-3 text-[11px] text-slate-400">
                No analyzed incident selected yet. Upload imagery in Image &amp; Video Analysis to
                attach manual or EXIF incident coordinates.
              </p>
            )}
          </SectionPanel>

          <SectionPanel
            title="Emergency Facilities & Advisory Routing"
            subtitle="Populated from imported facility datasets (or Demo fixtures when Demo Mode is ON)"
          >
            {rankedFacilities.length === 0 ? (
              <p className="text-xs text-slate-400 leading-relaxed">
                No emergency facility dataset imported yet. Upload a CSV/GeoJSON containing Chennai
                hospitals, fire stations, or emergency shelters under the Emergency Facilities layer
                to compute advisory routes.
              </p>
            ) : (
              <div className="space-y-3">
                <div className="space-y-2">
                  <label htmlFor="route-facility-select" className="block text-[11px] text-slate-400">
                    Target Chennai Facility ({rankedFacilities.length} available)
                  </label>
                  <select
                    id="route-facility-select"
                    value={selectedFacilityId}
                    onChange={(e) => setSelectedFacilityId(e.target.value)}
                    className="w-full bg-[#090E1A] border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-100"
                  >
                    {rankedFacilities.map((f) => (
                      <option key={f.facilityId} value={f.facilityId}>
                        {f.name} ({f.distanceKm} km)
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => void handleComputeRouteClick()}
                    disabled={computingRoute || !MAPS_API_KEY}
                    className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white text-xs font-semibold"
                  >
                    <RouteIcon className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>
                      {computingRoute ? 'Computing Google Route...' : 'Compute Advisory Route'}
                    </span>
                  </button>
                  {routeError && <p className="text-[11px] text-red-300">{routeError}</p>}
                </div>

                {advisoryRoute && (
                  <div className="p-3 rounded-lg bg-sky-950/30 border border-sky-500/40 space-y-1.5 text-xs">
                    <div className="flex items-center justify-between font-semibold text-slate-100">
                      <span className="truncate">{advisoryRoute.toLabel}</span>
                      <span className="font-mono text-sky-300 whitespace-nowrap">
                        {advisoryRoute.distanceKm} km · {advisoryRoute.estimatedMinutes} min
                      </span>
                    </div>
                    <p className="text-[11px] text-amber-300 flex items-start gap-1.5">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                      <span>{advisoryRoute.cautionNote}</span>
                    </p>
                  </div>
                )}

                {routes.map((route) => (
                  <div
                    key={route.routeId}
                    className="p-3 rounded-lg bg-[#090E1A] border border-slate-800 space-y-1.5 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2 font-semibold text-slate-100">
                      <span className="flex items-center gap-1.5 truncate">
                        <Navigation className="w-3.5 h-3.5 text-sky-400 shrink-0" aria-hidden="true" />
                        <span className="truncate">
                          {route.fromLabel} → {route.toLabel}
                        </span>
                      </span>
                      <span className="font-mono tabular-nums text-sky-300 whitespace-nowrap">
                        {route.distanceKm} km · {route.estimatedMinutes} min
                      </span>
                    </div>
                    <p className="text-[11px] text-amber-300 flex items-start gap-1.5">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                      <span>{route.cautionNote}</span>
                    </p>
                  </div>
                ))}
              </div>
            )}
          </SectionPanel>
        </div>
      </div>
    </div>
  );
}
