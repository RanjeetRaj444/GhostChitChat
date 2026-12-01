import { useState, useEffect } from "react";
import { useAuth } from "../contexts/AuthContext";

const previewCache = new Map();

function LinkPreviewCard({ url }) {
  const { api } = useAuth();
  const [preview, setPreview] = useState(previewCache.get(url) || null);
  const [failed, setFailed] = useState(previewCache.get(url) === null && previewCache.has(url));

  useEffect(() => {
    if (!url || previewCache.has(url)) return;
    let cancelled = false;

    api
      .post("/link-preview", { url })
      .then((res) => {
        if (cancelled) return;
        previewCache.set(url, res.data);
        setPreview(res.data);
      })
      .catch(() => {
        if (cancelled) return;
        previewCache.set(url, null);
        setFailed(true);
      });

    return () => {
      cancelled = true;
    };
  }, [url]);

  if (failed || !preview || (!preview.title && !preview.image)) return null;

  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      className="block mt-1.5 rounded-xl overflow-hidden border border-black/10 dark:border-white/10 bg-black/5 dark:bg-white/5 hover:bg-black/10 dark:hover:bg-white/10 transition-colors max-w-xs"
      onClick={(e) => e.stopPropagation()}
    >
      {preview.image && (
        <img
          src={preview.image}
          alt=""
          className="w-full h-32 object-cover"
          onError={(e) => (e.target.style.display = "none")}
        />
      )}
      <div className="p-2.5">
        <p className="text-[10px] uppercase tracking-wide opacity-60 font-bold truncate">
          {preview.siteName}
        </p>
        {preview.title && (
          <p className="text-xs font-bold mt-0.5 line-clamp-2">{preview.title}</p>
        )}
        {preview.description && (
          <p className="text-[11px] opacity-70 mt-0.5 line-clamp-2">
            {preview.description}
          </p>
        )}
      </div>
    </a>
  );
}

export default LinkPreviewCard;
