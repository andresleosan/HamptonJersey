import { useState } from "react";
import { adminMediaUrl } from "./admin-media-url.js";
import { api } from "./api.js";

// A broken preview should not force us to download every gallery on the Listings page.
// The editor already has ordered IDs. The list asks only after both reads of its cover fail.
export default function StaffPhoto(props) {
  return <Preview key={JSON.stringify([props.id, props.listingId, props.alternatives])} {...props} />;
}

function Preview({ id, listingId, alternatives, className, alt = "", openLabel }) {
  const [rest, setRest] = useState(alternatives?.filter(other => other !== id));
  const [current, setCurrent] = useState(id);
  const [full, setFull] = useState(false);
  async function onError() {
    if (!full) return setFull(true);
    let next = rest;
    if (listingId && !next) {
      try {
        const { ids } = await api(`/admin/listings/${listingId}/photo-ids`);
        next = ids.filter(other => other !== id);
      } catch { next = []; }
    }
    setCurrent(next?.[0]);
    setRest(next?.slice(1));
    setFull(false);
  }
  if (!current) return <span className={className || "thumb big"} role="img" aria-label="Photo unavailable" title="Photo unavailable" />;
  const image = <img key={current} className={className} src={adminMediaUrl(current, { thumb: !full })}
    alt={alt} loading="lazy" onError={onError} />;
  return openLabel ? <a href={adminMediaUrl(current, { web: true })} target="_blank" rel="noopener noreferrer"
    aria-label={openLabel}>{image}</a> : image;
}
