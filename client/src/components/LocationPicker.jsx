import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { KANO_CENTER } from './MapView.jsx';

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
      zoom: lat !== null ? 15 : 12,
      scrollWheelZoom: false,
    });

    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution:
        '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    }).addTo(map);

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
      markerRef.current = L.circleMarker(position, {
        radius: 11,
        color: '#0b1220',
        weight: 3,
        fillColor: '#f5a524',
        fillOpacity: 1,
      }).addTo(mapRef.current);
    } else {
      markerRef.current.setLatLng(position);
    }
    mapRef.current.setView(position, Math.max(mapRef.current.getZoom(), 14));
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
