import { useEffect, useState } from 'react';
import { getToken } from '../lib/api.js';

/** Evidence is served from an authenticated endpoint, so fetch it as a blob. */
export default function AuthedMedia({ media }) {
  const [url, setUrl] = useState(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    let objectUrl = null;

    fetch(media.url, { headers: { Authorization: `Bearer ${getToken()}` } })
      .then((response) => {
        if (!response.ok) throw new Error('Unable to load file');
        return response.blob();
      })
      .then((blob) => {
        objectUrl = URL.createObjectURL(blob);
        if (active) setUrl(objectUrl);
      })
      .catch(() => {
        if (active) setFailed(true);
      });

    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [media.id, media.url]);

  if (failed) return <div className="media-placeholder">Preview unavailable</div>;
  if (!url) return <div className="media-placeholder">Loading…</div>;

  if (media.mimeType?.startsWith('video/')) {
    return <video className="evidence-video" src={url} controls preload="metadata" />;
  }

  return (
    <a href={url} target="_blank" rel="noreferrer" className="evidence-image" title={media.name}>
      <img src={url} alt={media.name} />
    </a>
  );
}
