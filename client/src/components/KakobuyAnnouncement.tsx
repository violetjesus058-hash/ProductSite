import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ArrowRight } from "lucide-react";
import { useLocation } from "wouter";
import { trackEvent, trackOnce } from "@/lib/analytics";

const STORAGE_KEY = "productsite:kakobuy-announcement-dismissed-until:v1";
const DISMISS_MS = 7 * 24 * 60 * 60 * 1000;

function isVisible() {
  if (typeof window === "undefined") return false;
  try {
    return Number(window.localStorage.getItem(STORAGE_KEY) || 0) <= Date.now();
  } catch {
    return true;
  }
}

export default function KakobuyAnnouncement() {
  const [location] = useLocation();
  const [visible, setVisible] = useState(isVisible);
  const bannerRef = useRef<HTMLElement | null>(null);
  const isPublicPage = !location.startsWith("/admin") && location !== "/requests/status";
  const show = visible && isPublicPage;

  useLayoutEffect(() => {
    const root = document.documentElement;
    const body = document.body;
    if (!show) {
      body.classList.remove("has-announcement");
      root.style.removeProperty("--announcement-height");
      return;
    }
    const banner = bannerRef.current;
    if (!banner) return;
    const syncHeight = () => {
      const height = Math.ceil(banner.getBoundingClientRect().height);
      root.style.setProperty("--announcement-height", `${height}px`);
      body.classList.add("has-announcement");
    };
    syncHeight();
    const observer = new ResizeObserver(syncHeight);
    observer.observe(banner);
    return () => {
      observer.disconnect();
      body.classList.remove("has-announcement");
      root.style.removeProperty("--announcement-height");
    };
  }, [show]);

  useEffect(() => {
    if (show) trackOnce("kakobuy_status_banner_view", "kakobuy-status", { page_path: location });
  }, [show, location]);

  if (!show) return null;

  const dismiss = () => {
    try {
      window.localStorage.setItem(STORAGE_KEY, String(Date.now() + DISMISS_MS));
    } catch {
      // Storage can be unavailable in private mode; dismissal still applies to this session.
    }
    trackEvent("kakobuy_status_banner_dismiss", { page_path: location });
    setVisible(false);
  };

  return <aside className="site-announcement" ref={bannerRef} role="status" aria-live="polite" aria-label="Kakobuy service status">
    <div className="site-announcement-inner">
      <span className="site-announcement-status"><i aria-hidden="true" />RESOLVED</span>
      <p className="site-announcement-message">
        <strong>Kakobuy links are working again.</strong>
        <span>We've fixed the recent access issue, so you can shop Kakobuy products as usual.</span>
      </p>
      <div className="site-announcement-actions">
        <a className="site-announcement-cta" href="/?view=styles&platform=kakobuy" onClick={() => trackEvent("kakobuy_status_banner_click", { page_path: location })}>Shop Kakobuy finds <ArrowRight size={14} aria-hidden="true" /></a>
        <button className="site-announcement-dismiss" type="button" onClick={dismiss} aria-label="Dismiss Kakobuy announcement">Dismiss</button>
      </div>
    </div>
  </aside>;
}
