import { nearestArea } from './areas.js';

/** Coordinates generalised to roughly 100 metres for the public map. */
export function generaliseCoordinate(value) {
  return Math.round(Number(value) * 1000) / 1000;
}

export function formatCategory(row) {
  return {
    id: row.category_id,
    name: row.category_name ?? row.name,
    slug: row.category_slug ?? row.slug,
    color: row.category_color ?? row.color,
    sensitive: Boolean(row.is_sensitive),
    active: row.is_active === undefined ? true : Boolean(row.is_active),
    description: row.description ?? null,
  };
}

/** Incident as published to the public map: no identity, media or description. */
export function toPublicIncident(row) {
  const lat = generaliseCoordinate(row.latitude);
  const lng = generaliseCoordinate(row.longitude);
  return {
    id: row.incident_id,
    trackingCode: row.tracking_code,
    title: row.title,
    category: {
      id: row.category_id,
      name: row.category_name,
      slug: row.category_slug,
      color: row.category_color,
    },
    status: row.status,
    latitude: lat,
    longitude: lng,
    area: nearestArea(lat, lng),
    occurredAt: row.occurred_at,
    createdAt: row.created_at,
  };
}

/** Incident as shown to administrators: exact location, reporter, evidence. */
export function toAdminIncident(row, media = []) {
  return {
    id: row.incident_id,
    trackingCode: row.tracking_code,
    title: row.title,
    description: row.description,
    category: {
      id: row.category_id,
      name: row.category_name,
      slug: row.category_slug,
      color: row.category_color,
      sensitive: Boolean(row.is_sensitive),
    },
    status: row.status,
    latitude: Number(row.latitude),
    longitude: Number(row.longitude),
    area: nearestArea(Number(row.latitude), Number(row.longitude)),
    occurredAt: row.occurred_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    verifiedAt: row.verified_at,
    rejectionReason: row.rejection_reason,
    isAnonymous: Boolean(row.is_anonymous),
    reporter: row.user_id
      ? { id: row.user_id, fullName: row.reporter_name, email: row.reporter_email, phone: row.reporter_phone }
      : null,
    verifiedBy: row.verified_by_name || null,
    media: media.map((file) => ({
      id: file.media_id,
      name: file.original_name,
      mimeType: file.mime_type,
      size: file.size_bytes,
      url: `/api/admin/media/${file.media_id}`,
    })),
  };
}

export const PUBLIC_STATUSES = ['verified', 'investigating', 'resolved'];
