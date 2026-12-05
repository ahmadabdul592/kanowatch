import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

export const KANO_CENTER = [12.0022, 8.5167];

function popupNode(incident) {
  const wrap = document.createElement('div');
  wrap.className = 'map-popup';

  const title = document.createElement('strong');
  title.textContent = incident.title;

  const meta = document.createElement('span');
  meta.textContent = `${incident.category?.name || 'Incident'}${incident.area ? ` · ${incident.area}` : ''}`;

  const status = document.createElement('em');
  status.className = `map-popup-status is-${incident.status || 'pending'}`;
  status.textContent = (incident.status || 'pending').replace(/^\w/, (char) => char.toUpperCase());

  wrap.append(title, meta, status);
  return wrap;
}

export default function MapView({
  incidents = [],
  hotspots = [],
  center = KANO_CENTER,
  zoom = 12,
  height = 480,
  onSelect = null,
  className = '',
}) {
  const holder = useRef(null);
  const mapRef = useRef(null);
  const incidentLayer = useRef(null);
  const hotspotLayer = useRef(null);
  const selectRef = useRef(onSelect);
  selectRef.current = onSelect;
  const centerKey = center.join(':');

  useEffect(() => {
    if (!holder.current || mapRef.current) return undefined;

    const map = L.map(holder.current, {
      center,
      zoom,
      scrollWheelZoom: false,
      zoomControl: true,
    });

    // OpenStreetMap standard tiles from the FOSSGIS-run tile server. The main
    // tile.openstreetmap.org service blocks requests referred by shared hosting
    // and preview domains, so this app uses the equivalent openstreetmap.de
    // service. Set VITE_TILE_URL (and VITE_TILE_ATTRIBUTION) to point at
    // another OpenStreetMap tile server, including your own.
    L.tileLayer(import.meta.env.VITE_TILE_URL || 'https://tile.openstreetmap.de/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution:
        import.meta.env.VITE_TILE_ATTRIBUTION ||
        '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    }).addTo(map);

    incidentLayer.current = L.layerGroup().addTo(map);
    hotspotLayer.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    const observer = new ResizeObserver(() => map.invalidateSize());
    observer.observe(holder.current);

    return () => {
      observer.disconnect();
      map.remove();
      mapRef.current = null;
      incidentLayer.current = null;
      hotspotLayer.current = null;
    };
  }, []);

  useEffect(() => {
    if (mapRef.current) mapRef.current.setView(center, mapRef.current.getZoom());
  }, [centerKey]);

  useEffect(() => {
    const layer = incidentLayer.current;
    if (!layer) return;
    layer.clearLayers();

    for (const incident of incidents) {
      if (typeof incident.latitude !== 'number' || typeof incident.longitude !== 'number') continue;
      const marker = L.circleMarker([incident.latitude, incident.longitude], {
        radius: 9,
        color: '#0b1220',
        weight: 2,
        fillColor: incident.category?.color || '#64748b',
        fillOpacity: 0.92,
      });

      if (selectRef.current) {
        marker.on('click', () => selectRef.current(incident));
      } else {
        marker.bindPopup(popupNode(incident), { closeButton: true, offset: [0, -2] });
      }
      marker.addTo(layer);
    }
  }, [incidents]);

  useEffect(() => {
    const layer = hotspotLayer.current;
    if (!layer) return;
    layer.clearLayers();

    for (const spot of hotspots) {
      const circle = L.circle([spot.latitude, spot.longitude], {
        radius: spot.radiusMetres || 150,
        color: '#f5a524',
        weight: 1.5,
        dashArray: '5 5',
        fillColor: '#f5a524',
        fillOpacity: 0.07,
      });
      circle.bindTooltip(
        `${spot.count} incident${spot.count === 1 ? '' : 's'}${spot.topCategory ? ` · ${spot.topCategory}` : ''}`,
        { direction: 'top' },
      );
      circle.addTo(layer);
    }
  }, [hotspots]);

  return (
    <div
      ref={holder}
      className={`leaflet-holder ${className}`.trim()}
      style={{ height }}
      role="application"
      aria-label="Interactive incident map"
    />
  );
}
