import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { KANO_CENTER } from './MapView.jsx';
import { MAP_MAX_ZOOM, MAP_TILE_ATTRIBUTION, MAP_TILE_URL } from '../lib/mapTiles.js';

export default function LocationPicker({ value, onChange, height = 300 }) {
  const holder = useRef(null);
  const mapRef = useRef(null);
  const markerRef = useRef(null);
  const changeRef = useRef(onChange);
  changeRef.current = onChange;

  const lat = typeof value?.lat === 'number' ? value.lat : null;
  const lng = typeof value?.lng === 'number' ? value.lng : null;

  useEffect(() => {
    if (!holder.current || mapRef.current) return undefined;

    const start = [lat ?? KANO_CENTER[0], lng ?? KANO_CENTER[1]];
    const map = L.map(holder.current, {
      center: start,
      zoom: lat !== null ? 16 : 14,
      scrollWheelZoom: true,
      zoomControl: true,
      maxZoom: MAP_MAX_ZOOM,
    });

    L.tileLayer(MAP_TILE_URL, {
      maxZoom: MAP_MAX_ZOOM,
      attribution: MAP_TILE_ATTRIBUTION,
    }).addTo(map);

    L.control.scale({ imperial: false }).addTo(map);
    map.on('click', (event) => {
      changeRef.current({
        lat: Number(event.latlng.lat.toFixed(6)),
        lng: Number(event.latlng.lng.toFixed(6)),
      });
    });

    mapRef.current = map;
    const observer = new ResizeObserver(() => map.invalidateSize());
    observer.observe(holder.current);

    return () => {
      observer.disconnect();
      map.remove();
      mapRef.current = null;
      markerRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!mapRef.current || lat === null || lng === null) return;
    const position = [lat, lng];
    if (!markerRef.current) {
      markerRef.current = L.marker(position, {
        draggable: true,
        title: 'Drag to adjust the incident location',
        icon: L.divIcon({
          className: 'incident-location-pin',
          html: '<span aria-hidden="true"></span>',
          iconSize: [24, 24],
          iconAnchor: [12, 12],
        }),
      }).addTo(mapRef.current);
      markerRef.current.on('dragend', (event) => {
        const { lat: markerLat, lng: markerLng } = event.target.getLatLng();
        changeRef.current({
          lat: Number(markerLat.toFixed(6)),
          lng: Number(markerLng.toFixed(6)),
        });
      });
    } else {
      markerRef.current.setLatLng(position);
    }
    mapRef.current.setView(position, Math.max(mapRef.current.getZoom(), 16));
  }, [lat, lng]);

  return (
    <div
      ref={holder}
      className="leaflet-holder picker-map"
      style={{ height }}
      role="application"
      aria-label="Map for choosing the incident location"
    />
  );
}
