import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "wouter";
import { ArrowDownWideNarrow, ArrowLeft, ArrowRight, Check, ChevronDown, Copy, ExternalLink, LayoutGrid, Moon, Share2, SlidersHorizontal, Store, Sun, Tag, Table2, X } from "lucide-react";
import "./spreadsheet.css";
import { initializeAnalytics, trackEvent, trackOnce } from "@/lib/analytics";
import { ALL_BRANDS, filterCatalogItems, normalizeBrandValue, paginateCatalogItems, type CatalogSummary, type CatalogSort } from "@/lib/catalogSummary";
import { CATEGORY_OPTIONS, PRICE_OPTIONS, SEASON_OPTIONS, USE_OPTIONS, normalizeFacetToken, splitFacetTokens, validPriceTokens } from "@/lib/catalogFacets";
import { isLongSleeve, LONG_SLEEVE_CATEGORY } from "@/lib/catalogOrdering.mjs";
import { normalizePlatformName, platformIconFor, platformSourcesFor, type PlatformSource } from "@/lib/platformSources.mjs";
import { mergeCatalogOverrides, mergePreviewOverrides, type CatalogPreviewGroup, type CatalogProductOverride } from "@/lib/catalogOverrides";
import { displayStyleLabel } from "@/data/style-label-map";

type CatalogMeta = {
  total: number;
  generatedAt: string;
  pageSizes: number[];
  categories: Array<{ key: string; label: string }>;
  quickCategories?: Array<{ key: string; label: string; thumbnail: string }>;
  platforms: Array<{ key: string; label: string }>;
  brands?: Array<{ key: string; label: string; count: number }>;
};
type CatalogPageRow = Omit<CatalogSummary, "platformKeys"> & { platformKeys?: string[] };
type PagePayload = { page: number; pageSize: number; total: number; totalPages: number; items: CatalogPageRow[] };
type ViewState = { category: string; platform: string; brand: string; price: string; season: string; use: string; qc: string; sort: CatalogSort; page: number; limit: number };
type FacetFilterKey = "category" | "platform" | "brand" | "price" | "season" | "use" | "qc";
const SORT_ALIASES: Record<string, CatalogSort> = { popular: "curated", newest: "recent", "recently-checked": "recent", "qc-available": "curated" };
const SORT_LABELS: Record<CatalogSort, string> = { curated: "Curated", random: "Random", "price-low": "Price: Low to High", "price-high": "Price: High to Low", name: "Name", recent: "Recently checked" };
const PAGE_LIMITS = [20, 24, 50];
type QuickCategoryIntent = { category: string; token: number };
type MenuPermissionNotice = { title: string; message: string; dismissLabel: string; left: number; top: number; width: number };
type PreviewStyle = { id: string; styleKey: string; styleLabel: string; image: string; price: number; currency: string };
type ProductPreviewGroup = CatalogPreviewGroup;
type ImagePreviewItem = Pick<CatalogPageRow, "name" | "styleLabel" | "thumbnail">;

// 两侧平台跑马灯使用的平台与对应表格；顺序即展示顺序，logo 统一取自 platform-icons。
const SIDE_MARQUEE_PLATFORMS = [
  { label: "Kakobuy", url: "https://docs.google.com/spreadsheets/d/1Vs190yOAkrQ04LQb6l_Lnr_oTA0ny4CI3PJ_0B4_6zs/edit?gid=1903531254#gid=1903531254" },
  { label: "Hipobuy", url: "https://docs.google.com/spreadsheets/d/1Vs190yOAkrQ04LQb6l_Lnr_oTA0ny4CI3PJ_0B4_6zs/edit?gid=1848478451#gid=1848478451" },
  { label: "Joyagoo", url: "https://docs.google.com/spreadsheets/d/1Vs190yOAkrQ04LQb6l_Lnr_oTA0ny4CI3PJ_0B4_6zs/edit?gid=892375262#gid=892375262" },
  { label: "Oopbuy", url: "https://docs.google.com/spreadsheets/d/1Vs190yOAkrQ04LQb6l_Lnr_oTA0ny4CI3PJ_0B4_6zs/edit?gid=284704653#gid=284704653" },
  { label: "Litbuy", url: "https://docs.google.com/spreadsheets/d/1Vs190yOAkrQ04LQb6l_Lnr_oTA0ny4CI3PJ_0B4_6zs/edit?gid=1631059896#gid=1631059896" },
  { label: "GTbuy", url: "https://docs.google.com/spreadsheets/d/1Vs190yOAkrQ04LQb6l_Lnr_oTA0ny4CI3PJ_0B4_6zs/edit?gid=1729953760#gid=1729953760" },
  { label: "USFans", url: "https://docs.google.com/spreadsheets/d/1Vs190yOAkrQ04LQb6l_Lnr_oTA0ny4CI3PJ_0B4_6zs/edit?gid=2086211270#gid=2086211270" },
  { label: "Fansbuy", url: "https://docs.google.com/spreadsheets/d/1Vs190yOAkrQ04LQb6l_Lnr_oTA0ny4CI3PJ_0B4_6zs/edit?gid=766708488#gid=766708488" },
  { label: "Hoobuy", url: "https://docs.google.com/spreadsheets/d/1Vs190yOAkrQ04LQb6l_Lnr_oTA0ny4CI3PJ_0B4_6zs/edit?gid=317779445#gid=317779445" },
  { label: "Weidian", url: "https://docs.google.com/spreadsheets/d/1Vs190yOAkrQ04LQb6l_Lnr_oTA0ny4CI3PJ_0B4_6zs/edit?gid=352110059#gid=352110059" },
  { label: "OrientDig", url: "https://docs.google.com/spreadsheets/d/1Vs190yOAkrQ04LQb6l_Lnr_oTA0ny4CI3PJ_0B4_6zs/edit?gid=1338059330#gid=1338059330" },
  { label: "Sugargoo", url: "https://docs.google.com/spreadsheets/d/1Vs190yOAkrQ04LQb6l_Lnr_oTA0ny4CI3PJ_0B4_6zs/edit?gid=781505349#gid=781505349" },
  { label: "BBDBuy", url: "https://docs.google.com/spreadsheets/d/1Vs190yOAkrQ04LQb6l_Lnr_oTA0ny4CI3PJ_0B4_6zs/edit?gid=522764744#gid=522764744" },
  { label: "VigorBuy", url: "https://docs.google.com/spreadsheets/d/1Vs190yOAkrQ04LQb6l_Lnr_oTA0ny4CI3PJ_0B4_6zs/edit?gid=1941853618#gid=1941853618" },
  { label: "Fishgoo", url: "https://docs.google.com/spreadsheets/d/1Vs190yOAkrQ04LQb6l_Lnr_oTA0ny4CI3PJ_0B4_6zs/edit?gid=573316454#gid=573316454" },
];

function SidePlatformMarquee({ onChoose }: { onChoose: (platform: { label: string; url: string }) => void }) {
  const items = SIDE_MARQUEE_PLATFORMS.map((platform) => ({ ...platform, icon: platformIconFor(platform.label) })).filter((item) => item.icon);
  const groups = (rail: string, decorative: boolean) => [0, 1].map((copy) => <div className="spreadsheet-marquee-group" key={`${rail}-${copy}`} aria-hidden={decorative || copy === 1 ? true : undefined}>
    {items.map((item) => <button
      className="spreadsheet-marquee-item"
      key={`${rail}-${copy}-${item.label}`}
      type="button"
      tabIndex={decorative || copy === 1 ? -1 : 0}
      aria-label={`Open ${item.label} options`}
      title={`${item.label} options`}
      onClick={() => onChoose({ label: item.label, url: item.url })}
    ><img src={item.icon} alt="" decoding="async" /></button>)}
  </div>);
  return <div className="spreadsheet-marquee-layer">
    <div className="spreadsheet-marquee-rail is-left">
      <div className="spreadsheet-marquee-track is-up">{groups("left", false)}</div>
    </div>
    <div className="spreadsheet-marquee-rail is-right" aria-hidden="true">
      <div className="spreadsheet-marquee-track is-down">{groups("right", true)}</div>
    </div>
  </div>;
}

function PlatformChoiceModal({ platform, onClose, onBrowseCatalog }: {
  platform: { label: string; url: string };
  onClose: () => void;
  onBrowseCatalog: () => void;
}) {
  const modalRef = useRef<HTMLDivElement | null>(null);
  const closeRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") { onClose(); return; }
      if (event.key !== "Tab") return;
      const focusable = Array.from(modalRef.current?.querySelectorAll<HTMLElement>("a[href], button:not([disabled])") || []);
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = previousOverflow;
      previous?.focus();
    };
  }, []);

  const icon = platformIconFor(platform.label);
  return <div className="spreadsheet-choice-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <div className="spreadsheet-choice-modal" ref={modalRef} role="dialog" aria-modal="true" aria-labelledby="spreadsheet-choice-title" aria-describedby="spreadsheet-choice-note">
      <header className="spreadsheet-choice-header">
        <span className="spreadsheet-choice-logo">{icon ? <img src={icon} alt="" /> : <Store size={22} aria-hidden="true" />}</span>
        <div><p className="spreadsheet-eyebrow">CHOOSE HOW TO OPEN</p><h2 id="spreadsheet-choice-title">{platform.label}</h2></div>
        <button className="spreadsheet-choice-close" type="button" onClick={onClose} ref={closeRef} aria-label="Close dialog"><X size={18} aria-hidden="true" /></button>
      </header>
      <div className="spreadsheet-choice-options">
        <button className="spreadsheet-choice-card is-primary" type="button" onClick={() => { trackEvent("platform_choice_select", { platform: platform.label, choice: "catalog", source: "side_marquee" }); onBrowseCatalog(); }}>
          <span className="spreadsheet-choice-badge is-primary"><Check size={12} aria-hidden="true" /> MOST POPULAR</span>
          <span className="spreadsheet-choice-icon"><Table2 size={22} aria-hidden="true" /></span>
          <strong>Browse in our catalog</strong>
          <span className="spreadsheet-choice-copy">See the same styles with {platform.label} buying links. Your filters stay the same.</span>
          <span className="spreadsheet-choice-cta">View {platform.label} styles <ArrowRight size={15} aria-hidden="true" /></span>
        </button>
        <a className="spreadsheet-choice-card" href={platform.url} target="_blank" rel="noopener noreferrer" onClick={() => { trackEvent("platform_choice_select", { platform: platform.label, choice: "sheet", source: "side_marquee" }); window.setTimeout(onClose, 0); }}>
          <span className="spreadsheet-choice-badge">CLASSIC CHOICE</span>
          <span className="spreadsheet-choice-icon"><ExternalLink size={22} aria-hidden="true" /></span>
          <strong>Open {platform.label} spreadsheet</strong>
          <span className="spreadsheet-choice-copy">Open the {platform.label} Google Sheet in a new tab.</span>
          <span className="spreadsheet-choice-cta is-secondary">Open Google Sheet <ExternalLink size={14} aria-hidden="true" /></span>
        </a>
      </div>
      <p className="spreadsheet-choice-note" id="spreadsheet-choice-note">Your brand and category filters stay the same. The spreadsheet opens in a new tab.</p>
    </div>
  </div>;
}

function brandNamesOf(item: CatalogSummary): string[] {
  const brands = item.brands?.length ? item.brands : item.brand ? [item.brand] : [];
  return brands.filter((brand) => brand && normalizeBrandValue(brand) !== "unbranded");
}

// 小品牌页尾的「更多商品」：从其他品牌轮转取商品，保证一次出现多个品牌，且不重复同一商品。
function buildMoreProducts(items: CatalogSummary[], currentBrand: string, limit = 12): CatalogSummary[] {
  const current = normalizeBrandValue(currentBrand);
  const groups = new Map<string, CatalogSummary[]>();
  const seenProducts = new Set<string>();
  for (const item of items) {
    const productId = item.sourceProductId || item.id;
    if (seenProducts.has(productId)) continue;
    const brands = brandNamesOf(item);
    if (!brands.length) continue;
    if (brands.some((brand) => normalizeBrandValue(brand) === current)) continue;
    seenProducts.add(productId);
    const group = groups.get(brands[0]) || [];
    group.push(item);
    groups.set(brands[0], group);
  }
  const queues = [...groups.values()]
    .sort((a, b) => b.length - a.length || a[0].name.localeCompare(b[0].name))
    .map((group) => group.slice(0, 2));
  const result: CatalogSummary[] = [];
  while (result.length < limit && queues.some((queue) => queue.length)) {
    for (const queue of queues) {
      const next = queue.shift();
      if (next) result.push(next);
      if (result.length >= limit) break;
    }
  }
  return result;
}
type InlinePurchaseCardProps = {
  item: CatalogPageRow;
  group?: ProductPreviewGroup;
  selectedPlatform: string;
  agentKey: string;
  selectedStyleId: string | null;
  showAllPlatforms: boolean;
  loading: boolean;
  error: string;
  onStyleSelect: (id: string) => void;
  onTogglePlatforms: () => void;
  onImageOpen: (item: ImagePreviewItem) => void;
  onPlatformClick: (platform: PlatformSource, group: ProductPreviewGroup, style: PreviewStyle) => void;
  onRetry: () => void;
};

function PlatformPicker({ platforms, value, onChange }: { platforms: Array<{ key: string; label: string }>; value: string; onChange: (value: string) => void }) {
  const [open, setOpen] = useState(false);
  const selected = platforms.find((item) => item.key === value);
  const selectedIcon = selected ? platformIconFor(selected.label) : "";
  const choose = (nextValue: string) => { onChange(nextValue); setOpen(false); };
  return <div className={`spreadsheet-platform-picker ${open ? "is-open" : ""}`}>
    <button type="button" className="spreadsheet-platform-picker-trigger" aria-label="Platform" aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen((current) => !current)}>
      {selectedIcon ? <img src={selectedIcon} alt="" aria-hidden="true" /> : <Store className="spreadsheet-control-icon" size={21} strokeWidth={1.9} aria-hidden="true" />}
      <span className="spreadsheet-select-label"><span>Platform</span>{!value && <b>CHOOSE</b>}</span>
      <span className="spreadsheet-select-value">{selected?.label || "All platforms"}</span>
      <ChevronDown className="spreadsheet-select-chevron" size={16} aria-hidden="true" />
    </button>
    {open && <div className="spreadsheet-platform-picker-menu" role="listbox" aria-label="Choose platform">
      <button type="button" role="option" aria-selected={!value} className={!value ? "is-selected" : ""} onClick={() => choose("")}><Store size={18} aria-hidden="true" /><span>All platforms</span></button>
      {platforms.map((item) => {
        const icon = platformIconFor(item.label);
        return <button key={item.key} type="button" role="option" aria-selected={item.key === value} className={item.key === value ? "is-selected" : ""} onClick={() => choose(item.key)}>
          {icon ? <img src={icon} alt="" aria-hidden="true" /> : <span className="spreadsheet-platform-picker-fallback" aria-hidden="true">{item.label.charAt(0)}</span>}
          <span>{item.label}</span>
        </button>;
      })}
    </div>}
  </div>;
}

function InlinePurchaseCard({ item, group, selectedPlatform, agentKey, selectedStyleId, showAllPlatforms, loading, error, onStyleSelect, onTogglePlatforms, onImageOpen, onPlatformClick, onRetry }: InlinePurchaseCardProps) {
  if (!group) return <div className="spreadsheet-inline-state" role={error ? "alert" : "status"}>
    {loading ? <><span className="spreadsheet-loader" /> Loading purchase options…</> : <><span>{error || "Purchase options are unavailable."}</span><button type="button" onClick={onRetry}>Retry</button></>}
  </div>;

  const selectedStyle = group.styles.find((style) => style.id === selectedStyleId) || group.styles.find((style) => style.id === item.id) || group.styles[0];
  if (!selectedStyle) return <div className="spreadsheet-inline-state" role="status">No style options available.</div>;
  const selectedPlatformSource = selectedPlatform
    ? group.platforms.find((platform) => normalizePlatformName(platform.name) === normalizePlatformName(selectedPlatform))
    : undefined;
  // 动态置顶：先跟随用户筛选的平台，其次用数据里的 primary（与表格 Platform 列一致），再接进入渠道，最后退到第一个平台。
  const agentSource = agentKey ? group.platforms.find((platform) => !platform.disabled && platform.name.toLowerCase().includes(agentKey.toLowerCase())) : undefined;
  const primary = selectedPlatformSource || group.platforms.find((platform) => platform.primary && !platform.disabled) || agentSource || group.platforms[0];
  const orderedPlatforms = primary ? [primary, ...group.platforms.filter((platform) => platform !== primary)] : group.platforms;
  const visiblePlatforms = showAllPlatforms ? orderedPlatforms : orderedPlatforms.slice(0, 5);
  const styleImageUrl = selectedStyle.image || item.thumbnail || placeholder;
  const refreshedStyleImageUrl = `${styleImageUrl}${styleImageUrl.includes("?") ? "&" : "?"}style=${encodeURIComponent(selectedStyle.id)}`;
  const premiumBadge = primary && !primary.disabled && /kakobuy/i.test(primary.name)
    ? "🔥 BEST FOR KAKOBUY AGENT"
    : primary && !primary.disabled && /oopbuy/i.test(primary.name)
      ? "🔥 OPTIMIZED FOR OOPBUY"
      : "";
  const agentMissing = !!agentKey && group.platforms.length > 0 && !group.platforms.some((platform) => platform.name.toLowerCase().includes(agentKey.toLowerCase()));
  // 隔离路径的商品详情走 /product1（catalog-data-1），避免跳到主站数据集。
  const detailHref = catalogBasePath().endsWith("/catalog-data-1") ? `/product1/${encodeURIComponent(group.sourceProductId)}` : "";

  return <section className="spreadsheet-inline-purchase" aria-label={`Quick purchase options for ${group.name}`}>
    <div className="spreadsheet-inline-visual">
      <button className="spreadsheet-inline-main-image" type="button" onClick={() => onImageOpen({ name: group.name, styleLabel: selectedStyle.styleLabel, thumbnail: styleImageUrl })} aria-label={`View original image: ${group.name}${selectedStyle.styleLabel ? `, Style ${displayStyleLabel(selectedStyle.styleLabel)}` : ""}`}>
        <img key={`${group.sourceProductId}-${selectedStyle.id}-${styleImageUrl}`} src={refreshedStyleImageUrl} alt={`${group.name}${selectedStyle.styleLabel ? `, Style ${displayStyleLabel(selectedStyle.styleLabel)}` : ""}`} loading="lazy" decoding="async" />
        <span>Click image to enlarge</span>
      </button>
      <div className="spreadsheet-inline-style-picker">
        <div className="spreadsheet-inline-style-heading"><span>STYLE</span><small>{group.styles.length} options</small></div>
        <div className="spreadsheet-inline-style-list" role="group" aria-label="Choose a style">
          {group.styles.map((style, index) => {
            const selected = style.id === selectedStyle.id;
            const translatedLabel = displayStyleLabel(style.styleLabel);
            const label = translatedLabel ? `Style ${translatedLabel}` : `Style ${index + 1}`;
            return <button key={style.id} type="button" className={selected ? "is-selected" : ""} aria-pressed={selected} onClick={() => onStyleSelect(style.id)}>{label}</button>;
          })}
        </div>
        <div className="spreadsheet-inline-style-price" aria-live="polite">{formatMoney(selectedStyle.price, selectedStyle.currency)}</div>
      </div>
    </div>
    <div className="spreadsheet-inline-commerce">
      <div className="spreadsheet-inline-product-heading"><div><span>SELECTED STYLE</span>{detailHref ? <Link className="spreadsheet-inline-detail-link" href={detailHref} title="View full product details"><strong>{group.name}</strong></Link> : <strong>{group.name}</strong>}<small>{displayStyleLabel(selectedStyle.styleLabel) ? `Style ${displayStyleLabel(selectedStyle.styleLabel)}` : "Style not specified"}</small></div><b>{formatMoney(selectedStyle.price, selectedStyle.currency)}</b></div>
      {primary && (primary.disabled
        ? <span className="spreadsheet-inline-cta is-disabled" aria-disabled="true" title={`${primary.name}: ${primary.disabledReason || "Temporarily unavailable"}`}>{primary.name} paused · {primary.disabledReason || "Temporarily unavailable"}</span>
        : <a className="spreadsheet-inline-cta" href={primary.url} target="_blank" rel="noopener noreferrer" onClick={() => onPlatformClick(primary, group, selectedStyle)}>Order via Agent →</a>)}
      <div className="spreadsheet-inline-platform-heading"><span>BUYING PLATFORMS</span><small>{group.platforms.length} sources</small></div>
      {agentMissing && <div className="spreadsheet-inline-fallback" role="status">⚠️ {agentKey} link checking... standard agent route displayed below.</div>}
      {premiumBadge && <div className="spreadsheet-inline-premium-badge">{premiumBadge}</div>}
      <div className="spreadsheet-inline-platform-list">
        {visiblePlatforms.map((platform) => {
          const icon = platformIconFor(platform.name);
          const identity = <span className="spreadsheet-inline-platform-identity">{icon ? <img src={icon} alt="" aria-hidden="true" loading="lazy" /> : <i aria-hidden="true">{platform.name.charAt(0).toUpperCase()}</i>}<strong>{platform.name}</strong></span>;
          if (platform.disabled) return <div key={platform.name} className={`spreadsheet-inline-platform is-disabled ${platform === primary ? "is-primary" : ""}`} aria-disabled="true" title={`${platform.name}: ${platform.disabledReason || "Temporarily unavailable"}`}>{identity}<small>{platform.disabledReason || "Temporarily unavailable"}</small></div>;
          return <a key={platform.name} href={platform.url} target="_blank" rel="noopener noreferrer" className={`spreadsheet-inline-platform ${platform === primary ? "is-primary" : ""}`} onClick={() => onPlatformClick(platform, group, selectedStyle)}>
            {identity}
            <ExternalLink size={14} aria-hidden="true" />
          </a>;
        })}
      </div>
      {orderedPlatforms.length > 5 && <button type="button" className="spreadsheet-inline-more" aria-expanded={showAllPlatforms} onClick={onTogglePlatforms}>{showAllPlatforms ? "Show fewer platforms" : `Show ${orderedPlatforms.length - 5} more platforms`}<ChevronDown size={14} className={showAllPlatforms ? "is-expanded" : ""} /></button>}
    </div>
  </section>;
}

const assetRoot = import.meta.env.BASE_URL.replace(/\/$/, "");
const placeholder = `${assetRoot}/catalog-detail-stilllife.webp`;
const entryPreviewBase = `${assetRoot}/entry-previews`;
// 数据集隔离：/ 与 /spreadsheet 使用已替换链接的数据，/spreadsheet1 全量替换对比。
function catalogBasePath() {
  if (typeof window === "undefined") return `${assetRoot}/catalog-data`;
  const path = window.location.pathname.replace(import.meta.env.BASE_URL, "/");
  if (/^\/spreadsheet1\/?$/.test(path)) return `${assetRoot}/catalog-data-1`;
  if (/^\/spreadsheet\/?$/.test(path)) return `${assetRoot}/catalog-data`;
  return `${assetRoot}/catalog-data-home`;
}
const THEME_STORAGE_KEY = "rivora-spreadsheet-theme-v1";
const QUICK_CATEGORY_COOLDOWN_MS = 450;
const QUICK_CATEGORY_SETTLE_MS = 450;
const quickCategoryOptions = [
  { key: "shoe", label: "Shoes" },
  { key: LONG_SLEEVE_CATEGORY, label: "Long sleeve" },
  { key: "pants", label: "Pants" },
  { key: "clothing", label: "Clothing" },
  { key: "ACC", label: "Accessories" },
  { key: "bags", label: "Bags" },
  { key: "watches", label: "Watches" },
  { key: "lego", label: "Lego" },
];
let catalogIndexPromise: { base: string; promise: Promise<CatalogSummary[]> } | null = null;
const previewGroupPromises = new Map<string, Promise<ProductPreviewGroup>>();

function readLocalPreference(key: string) {
  try { return typeof window === "undefined" ? null : window.localStorage.getItem(key); }
  catch { return null; }
}

function saveLocalPreference(key: string, value: string) {
  try { if (typeof window !== "undefined") window.localStorage.setItem(key, value); }
  catch { /* Continue if browser storage is unavailable. */ }
}

function menuPermissionCopy(menuName: string) {
  return { title: "No permission", message: `You don't have permission to use the “${menuName}” menu in this catalog.`, dismissLabel: "Dismiss permission notice" };
}

const DEFAULT_ENTRY_AGENT = "Kakobuy";

function detectEntryAgent() {
  if (typeof window === "undefined") return DEFAULT_ENTRY_AGENT;
  const params = new URLSearchParams(window.location.search);
  const marker = [params.get("agent"), params.get("utm_source"), params.get("source"), document.referrer || ""].filter(Boolean).join(" ").toLowerCase();
  if (marker.includes("oopbuy")) return "Oopbuy";
  if (marker.includes("kakobuy")) return "Kakobuy";
  if (marker.includes("pandabuy")) return "Pandabuy";
  if (marker.includes("superbuy")) return "Superbuy";
  return DEFAULT_ENTRY_AGENT;
}

function readViewState(): ViewState {
  const params = new URLSearchParams(window.location.search);
  const sortValue = params.get("sort") || "";
  const allowedSorts: CatalogSort[] = ["curated", "random", "price-low", "price-high", "name", "recent"];
  const requestedSort = (SORT_ALIASES[sortValue] || sortValue) as CatalogSort;
  const parsedPage = Number(params.get("page") || "1");
  const parsedLimit = Number(params.get("limit") || "0");
  const requestedPlatform = normalizePlatformName(params.get("platform") || "");
  return {
    category: (params.get("category") || "").trim(),
    platform: requestedPlatform === "all" || requestedPlatform === "allplatforms" ? "" : requestedPlatform,
    brand: (params.get("brand") || "").trim(),
    price: validPriceTokens(params.get("price") || "").join(","),
    season: splitFacetTokens(params.get("season") || "").filter((token) => token === "all" || SEASON_OPTIONS.some((option) => option.value === token)).join(","),
    use: splitFacetTokens(params.get("use") || "").filter((token) => token === "all" || USE_OPTIONS.some((option) => option.value === token)).join(","),
    qc: normalizeFacetToken(params.get("qc") || "") === "available" ? "available" : "",
    sort: allowedSorts.includes(requestedSort) ? requestedSort : "curated",
    page: Number.isFinite(parsedPage) ? Math.max(1, Math.floor(parsedPage)) : 1,
    limit: PAGE_LIMITS.includes(parsedLimit) ? parsedLimit : 0,
  };
}

async function fetchJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(url, { signal, headers: { accept: "application/json" } });
  if (!response.ok) throw new Error(`Catalog request failed (${response.status}).`);
  return response.json() as Promise<T>;
}

function loadCatalogIndex(base = catalogBasePath()): Promise<CatalogSummary[]> {
  if (catalogIndexPromise?.base === base) return catalogIndexPromise.promise;
  const promise = fetchJson<CatalogSummary[]>(`${base}/catalog-index.json`).catch((error) => {
    catalogIndexPromise = null;
    throw error;
  });
  catalogIndexPromise = { base, promise };
  return promise;
}

function loadPreviewGroup(sourceProductId: string): Promise<ProductPreviewGroup> {
  const base = catalogBasePath();
  const cacheKey = `${base}|${sourceProductId}`;
  const cached = previewGroupPromises.get(cacheKey);
  if (cached) return cached;
  // 该数据集由 CSV 索引直接构造，不再读取旧的 previews/*.json 文件
  const request = loadCatalogIndex(base).then((items) => {
    const rows = items.filter((item) => item.sourceProductId === sourceProductId);
    if (!rows.length) throw new Error("Product not found in catalog.");
    const first = rows[0];
    const platforms = platformSourcesFor({ id: first.id, sourceProductId, linkTargetId: first.linkTargetId }, { withInviteCodes: true })
      .map((source: PlatformSource) => ({ name: source.name, url: source.url, primary: !!source.primary, disabled: !!source.disabled, disabledReason: source.disabledReason }));
    return {
      sourceProductId,
      linkTargetId: first.linkTargetId,
      name: first.name,
      platforms,
      styles: rows.map((row) => ({
        id: row.id,
        styleKey: row.styleKey,
        styleLabel: row.styleLabel,
        image: row.thumbnail,
        price: row.price,
        currency: row.currency,
      })),
    };
  }).catch((error) => {
    previewGroupPromises.delete(cacheKey);
    throw error;
  });
  previewGroupPromises.set(cacheKey, request);
  return request;
}

function formatMoney(amount: number, currency: string) {
  try { return new Intl.NumberFormat("en-US", { style: "currency", currency, maximumFractionDigits: 2 }).format(amount); }
  catch { return `${currency} ${amount.toFixed(2)}`; }
}

function ImageThumb({ item }: { item: CatalogPageRow }) {
  const [failed, setFailed] = useState(false);
  return <img
    className="spreadsheet-thumb"
    src={failed ? placeholder : item.thumbnail || placeholder}
    alt={`${item.name}${item.styleLabel ? `, Style ${displayStyleLabel(item.styleLabel)}` : ""}`}
    loading="lazy"
    decoding="async"
    onError={() => setFailed(true)}
  />;
}

export default function SpreadsheetCatalog1() {
  useEffect(() => { document.documentElement.lang = "en"; }, []);
  const [view, setView] = useState<ViewState>(readViewState);
  const [entryAgent] = useState(detectEntryAgent);
  const [shuffleSeed] = useState(() => {
    const seed = new Uint32Array(1);
    if (typeof window !== "undefined" && window.crypto?.getRandomValues) {
      window.crypto.getRandomValues(seed);
      return seed[0];
    }
    return Math.floor(Math.random() * 0x1_0000_0000);
  });
  const [catalogTheme, setCatalogTheme] = useState<"light" | "dark">(() => readLocalPreference(THEME_STORAGE_KEY) === "dark" ? "dark" : "light");
  const [shareOpen, setShareOpen] = useState(false);
  const [linkCopied, setLinkCopied] = useState(false);
  const [menuNotice, setMenuNotice] = useState<MenuPermissionNotice | null>(null);
  const [noticeOpen, setNoticeOpen] = useState(false);
  const [meta, setMeta] = useState<CatalogMeta | null>(null);
  const [productOverrides, setProductOverrides] = useState<CatalogProductOverride[]>([]);
  const [overridesReady, setOverridesReady] = useState(false);
  const [runtimeCatalogIndex, setRuntimeCatalogIndex] = useState<CatalogSummary[] | null>(null);
  const [runtimeCatalogReady, setRuntimeCatalogReady] = useState(false);
  const [moreSource, setMoreSource] = useState<CatalogSummary[] | null>(null);
  const [pageSize, setPageSize] = useState(50);
  const effectivePageSize = view.limit || pageSize;
  const [payload, setPayload] = useState<PagePayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [imagePreviewItem, setImagePreviewItem] = useState<ImagePreviewItem | null>(null);
  const [platformChoice, setPlatformChoice] = useState<{ label: string; url: string } | null>(null);
  const [expandedItemId, setExpandedItemId] = useState<string | null>(null);
  const [selectedStyleId, setSelectedStyleId] = useState<string | null>(null);
  const [showAllPlatforms, setShowAllPlatforms] = useState(false);
  const [previewGroups, setPreviewGroups] = useState<Record<string, ProductPreviewGroup>>({});
  const [previewLoadingSourceId, setPreviewLoadingSourceId] = useState<string | null>(null);
  const [previewErrorSourceId, setPreviewErrorSourceId] = useState<string | null>(null);
  const [quickCategoryBusy, setQuickCategoryBusy] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(true);
  const [pendingQuickCategory, setPendingQuickCategory] = useState<string | null>(null);
  const previewRequestRef = useRef(0);
  const requestNumber = useRef(0);
  const quickCategoryBusyRef = useRef(false);
  const quickCategoryIntentRef = useRef<QuickCategoryIntent | null>(null);
  const quickCategorySequenceRef = useRef(0);
  const quickCategoryLastAcceptedAtRef = useRef(0);
  const quickCategoryReleaseTimerRef = useRef<number | null>(null);
  const menuNoticeTimerRef = useRef<number | null>(null);
  const directoryLayoutRef = useRef<HTMLDivElement | null>(null);
  const pendingPaginationScrollRef = useRef(false);
  // 用户改筛选时写入一条历史记录，返回键可回到上一个筛选；首次进入与 popstate 只替换当前记录。
  const lastSyncedViewRef = useRef<ViewState | null>(null);
  const urlSyncedRef = useRef(false);
  const popNavigationRef = useRef(false);
  // /spreadsheet1 的排查入口：把源数据里的 Selection 兜底分类单独暴露出来。
  const showSelectionCategory = catalogBasePath().endsWith("/catalog-data-1");
  const quickCategoryDefinitions = useMemo(
    () => showSelectionCategory
      ? [{ key: "selection", label: "Selection" }, ...quickCategoryOptions]
      : quickCategoryOptions,
    [showSelectionCategory],
  );

  useEffect(() => { saveLocalPreference(THEME_STORAGE_KEY, catalogTheme); }, [catalogTheme]);
  useEffect(() => () => { if (menuNoticeTimerRef.current !== null) window.clearTimeout(menuNoticeTimerRef.current); }, []);

  function showMenuPermissionNotice(menuName: string, trigger: HTMLButtonElement) {
    const copy = menuPermissionCopy(menuName);
    const rect = trigger.getBoundingClientRect();
    const width = Math.min(320, window.innerWidth - 24);
    const left = Math.max(12, Math.min(rect.left, window.innerWidth - width - 12));
    const estimatedHeight = 82;
    const preferredTop = rect.bottom + 8;
    const top = preferredTop + estimatedHeight > window.innerHeight - 8 ? Math.max(8, rect.top - estimatedHeight - 8) : preferredTop;
    setMenuNotice({ ...copy, left, top, width });
    if (menuNoticeTimerRef.current !== null) window.clearTimeout(menuNoticeTimerRef.current);
    menuNoticeTimerRef.current = window.setTimeout(() => {
      setMenuNotice(null);
      menuNoticeTimerRef.current = null;
    }, 4500);
  }

  useEffect(() => {
    initializeAnalytics();
    trackOnce("table_page_view", "spreadsheet", { page_type: "table_catalog" });
    const media = window.matchMedia("(max-width: 767px)");
    const update = () => setPageSize(media.matches ? 20 : 50);
    update();
    media.addEventListener?.("change", update);
    return () => media.removeEventListener?.("change", update);
  }, []);

  useEffect(() => {
    const onPopState = () => {
      popNavigationRef.current = true;
      setView(readViewState());
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  useEffect(() => {
    const url = new URL(window.location.href);
    const managed = ["q", "view", "platform", "category", "price", "season", "use", "qc", "brand", "sort", "page", "limit"];
    const extras = [...url.searchParams.entries()].filter(([key]) => !managed.includes(key));
    const params = new URLSearchParams();
    params.set("view", "styles");
    if (view.platform) params.set("platform", normalizePlatformName(view.platform));
    if (view.category) params.set("category", view.category);
    if (view.price) params.set("price", view.price);
    if (view.season) params.set("season", view.season);
    if (view.use) params.set("use", view.use);
    if (view.qc) params.set("qc", view.qc);
    if (view.brand && (meta?.brands?.length || 0) > 0) params.set("brand", view.brand);
    if (view.sort !== "curated") params.set("sort", view.sort);
    if (view.page > 1) params.set("page", String(view.page));
    if (view.limit) params.set("limit", String(view.limit));
    for (const [key, value] of extras) params.append(key, value);
    const nextUrl = `${url.pathname}?${params.toString()}`;
    const viewChanged = lastSyncedViewRef.current !== view;
    lastSyncedViewRef.current = view;
    const pushed = viewChanged && urlSyncedRef.current && !popNavigationRef.current;
    popNavigationRef.current = false;
    urlSyncedRef.current = true;
    if (nextUrl === `${url.pathname}${url.search}`) return;
    window.history[pushed ? "pushState" : "replaceState"](window.history.state, "", nextUrl);
  }, [view, meta]);

  // 组合参数会生成大量近似页面，带筛选时使用 noindex,follow；离开该视图后恢复站点默认值。
  useEffect(() => {
    const tag = document.querySelector<HTMLMetaElement>('meta[name="robots"]');
    if (!tag) return;
    const original = tag.getAttribute("content") || "index,follow,max-image-preview:large";
    const hasFilters = !!(view.category || view.platform || view.brand || view.price || view.season || view.use || view.qc) || view.sort !== "curated";
    tag.setAttribute("content", hasFilters ? "noindex,follow" : original);
    return () => tag.setAttribute("content", original);
  }, [view]);

  useEffect(() => {
    const controller = new AbortController();
    void fetchJson<CatalogMeta>(`${catalogBasePath()}/meta.json`, controller.signal)
      .then((value) => setMeta(value))
      .catch((reason: unknown) => {
        if (controller.signal.aborted) return;
        setError(reason instanceof Error ? reason.message : "Catalog data is temporarily unavailable.");
        setLoading(false);
      });
    setProductOverrides([]);
    setOverridesReady(true);
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!meta || !overridesReady) return;
    if (!productOverrides.length) {
      setRuntimeCatalogIndex(null);
      setRuntimeCatalogReady(true);
      return;
    }
    let active = true;
    setRuntimeCatalogReady(false);
    void loadCatalogIndex()
      .then((rows) => { if (active) setRuntimeCatalogIndex(mergeCatalogOverrides(rows, productOverrides)); })
      .catch((reason: unknown) => {
        if (active) {
          console.warn("Live product updates could not be applied to the spreadsheet catalog.", reason);
          setRuntimeCatalogIndex(null);
        }
      })
      .finally(() => { if (active) setRuntimeCatalogReady(true); });
    return () => { active = false; };
  }, [meta, overridesReady, productOverrides]);

  const catalogMeta = useMemo<CatalogMeta | null>(() => {
    if (!meta || !runtimeCatalogIndex) return meta;
    const labels = new Map(meta.categories.map((category) => [category.key, category.label]));
    const knownLabels: Record<string, string> = { clothing: "Clothing", shoe: "Shoes", pants: "Pants", bags: "Bags", fragrance: "Fragrance", watches: "Watches", ACC: "Accessories", lego: "Lego" };
    const categories = [...new Set(runtimeCatalogIndex.map((item) => item.category).filter(Boolean))].map((key) => ({ key, label: labels.get(key) || knownLabels[key] || key }));
    const platformNames = [...new Set(runtimeCatalogIndex.flatMap((item) => item.platformKeys || []))].sort((a, b) => a.localeCompare(b));
    const quickCategories = quickCategoryDefinitions.map((definition) => {
      const match = runtimeCatalogIndex.find((item) => definition.key === "selection"
        ? normalizeFacetToken(item.subCategory) === "selection"
        : definition.key === LONG_SLEEVE_CATEGORY
          ? isLongSleeve(item)
          : item.category === definition.key);
      return { key: definition.key, label: definition.label, thumbnail: match?.thumbnail || meta.quickCategories?.find((item) => item.key === definition.key)?.thumbnail || placeholder };
    });
    return {
      ...meta,
      total: runtimeCatalogIndex.length,
      categories,
      quickCategories,
      platforms: platformNames.map((key) => ({ key, label: key })),
    };
  }, [meta, runtimeCatalogIndex, quickCategoryDefinitions]);

  useEffect(() => {
    if (!catalogMeta || !view.platform) return;
    const requestedPlatform = normalizePlatformName(view.platform);
    const matchedPlatform = catalogMeta.platforms.find((platform) =>
      normalizePlatformName(platform.key) === requestedPlatform || normalizePlatformName(platform.label) === requestedPlatform,
    );
    if (matchedPlatform) {
      if (view.platform !== matchedPlatform.key) setView((current) => current.platform === view.platform ? { ...current, platform: matchedPlatform.key } : current);
      return;
    }
    setView((current) => current.platform === view.platform ? { ...current, platform: "", page: 1 } : current);
  }, [catalogMeta, view.platform]);

  useEffect(() => {
    if (!catalogMeta || view.platform) return;
    const source = new URLSearchParams(window.location.search).get("utm_source") || "";
    if (!source) return;
    const matchedPlatform = catalogMeta.platforms.find(
      (platform) => normalizePlatformName(platform.key) === normalizePlatformName(source),
    );
    if (matchedPlatform) {
      setView((current) => current.platform ? current : { ...current, platform: matchedPlatform.key });
    }
  }, [catalogMeta, view.platform]);

  useEffect(() => {
    if (!catalogMeta || !overridesReady || !runtimeCatalogReady) return;
    const controller = new AbortController();
    const currentRequest = ++requestNumber.current;
    const quickIntentForRequest = quickCategoryIntentRef.current;
    const isQuickCategoryRequest = !!quickIntentForRequest && quickIntentForRequest.category === view.category;
    setLoading(true);
    setError("");
    const load = async () => {
      try {
        const index = runtimeCatalogIndex || await loadCatalogIndex();
        if (controller.signal.aborted || requestNumber.current !== currentRequest) return;
        const filtered = filterCatalogItems(index, { category: view.category, platform: view.platform, brand: (catalogMeta?.brands?.length || 0) > 0 ? view.brand : "", price: view.price, season: view.season, use: view.use, qc: view.qc, sort: view.sort, seed: shuffleSeed });
        const result = paginateCatalogItems(filtered, view.page, effectivePageSize);
        if (result.page !== view.page) setView((old) => ({ ...old, page: result.page }));
        if (requestNumber.current === currentRequest) setPayload({ ...result, totalPages: result.totalPages });
      } catch (reason) {
        if (controller.signal.aborted || requestNumber.current !== currentRequest) return;
        setError(reason instanceof Error ? reason.message : "Catalog data is temporarily unavailable.");
      } finally {
        if (!controller.signal.aborted && requestNumber.current === currentRequest) {
          setLoading(false);
          if (isQuickCategoryRequest && quickCategoryIntentRef.current === quickIntentForRequest) {
            quickCategoryReleaseTimerRef.current = window.setTimeout(() => {
              if (quickCategoryIntentRef.current !== quickIntentForRequest || requestNumber.current !== currentRequest) return;
              quickCategoryIntentRef.current = null;
              quickCategoryBusyRef.current = false;
              quickCategoryReleaseTimerRef.current = null;
              setQuickCategoryBusy(false);
              setPendingQuickCategory(null);
            }, QUICK_CATEGORY_SETTLE_MS);
          }
        }
      }
    };
    void load();
    return () => controller.abort();
  }, [catalogMeta, overridesReady, runtimeCatalogReady, runtimeCatalogIndex, effectivePageSize, view.page, view.category, view.platform, view.brand, view.price, view.season, view.use, view.qc, view.sort, shuffleSeed]);

  useEffect(() => {
    if (!imagePreviewItem) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setImagePreviewItem(null);
    };
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [imagePreviewItem]);

  const categories = catalogMeta?.categories || [];
  const quickCategories = quickCategoryDefinitions.map((item) => ({
    ...item,
    thumbnail: catalogMeta?.quickCategories?.find((category) => category.key === item.key)?.thumbnail || placeholder,
  }));
  const categoryOptions = [
    ...categories,
    ...(showSelectionCategory ? [{ key: "selection", label: "Selection" }] : []),
    ...CATEGORY_OPTIONS
      .filter((option) => !categories.some((item) => normalizeFacetToken(item.key) === option.value))
      .filter((option) => !(option.value === "accessories" && categories.some((item) => normalizeFacetToken(item.key) === "acc")))
      .filter((option) => option.value !== LONG_SLEEVE_CATEGORY)
      .map((option) => ({ key: option.value, label: option.label })),
    { key: LONG_SLEEVE_CATEGORY, label: "Long sleeve" },
  ];
  const categoryTokens = splitFacetTokens(view.category);
  const categoryTokenLabel = (token: string) => token === LONG_SLEEVE_CATEGORY
    ? "Long sleeve"
    : token === "selection"
      ? "Selection"
      : categories.find((item) => normalizeFacetToken(item.key) === token)?.label
        || CATEGORY_OPTIONS.find((option) => option.value === token)?.label
        || token;
  const selectedCategoryLabel = categoryTokens.length ? categoryTokens.map(categoryTokenLabel).join(", ") : "All categories";
  const selectedCategoryValue = categoryOptions.some((item) => item.key === view.category) ? view.category : "";
  const facetLabel = (value: string, options: Array<{ value: string; label: string }>) =>
    splitFacetTokens(value).map((token) => options.find((option) => option.value === token)?.label || token).join(", ");
  const selectedPriceLabel = view.price ? facetLabel(view.price, PRICE_OPTIONS) : "Any price";
  const selectedSeasonLabel = view.season ? facetLabel(view.season, SEASON_OPTIONS) : "Any season";
  const selectedUseLabel = view.use ? facetLabel(view.use, USE_OPTIONS) : "Any use";
  const platforms = catalogMeta?.platforms || [];
  const selectedPlatformLabel = platforms.find((item) => item.key === view.platform)?.label;
  const brandOptions = catalogMeta?.brands || [];
  const selectedBrandLabel = view.brand === ALL_BRANDS ? "All Brands" : brandOptions.find((item) => item.key === view.brand)?.label || "All brands";
  const activeFilterChips: Array<{ key: FacetFilterKey; label: string }> = [];
  if (view.platform) activeFilterChips.push({ key: "platform", label: `Platform: ${selectedPlatformLabel || view.platform}` });
  if (view.category) activeFilterChips.push({ key: "category", label: `Category: ${selectedCategoryLabel}` });
  if (view.price) activeFilterChips.push({ key: "price", label: `Price: ${selectedPriceLabel}` });
  if (view.season) activeFilterChips.push({ key: "season", label: `Season: ${selectedSeasonLabel}` });
  if (view.use) activeFilterChips.push({ key: "use", label: `Use: ${selectedUseLabel}` });
  if (view.qc) activeFilterChips.push({ key: "qc", label: "QC: Available" });
  if (view.brand) activeFilterChips.push({ key: "brand", label: `Brand: ${selectedBrandLabel}` });
  const hasActiveFilters = activeFilterChips.length > 0 || view.sort !== "curated";
  // 第一张卡固定为 All Brands（只含有品牌标记的商品），后面跟有品牌商品数前五的品牌；卡片不显示数量。
  const brandCards = brandOptions.filter((item) => item.key !== "Unbranded").sort((a, b) => b.count - a.count).slice(0, 5);
  const allBrandsActive = view.brand === ALL_BRANDS;
  // 带 platform 参数进入或在下拉框切换平台时，标题跟随切换成对应的 Spreadsheet 名称
  const catalogHeading = selectedPlatformLabel ? `RIVORA Style Catalog - ${selectedPlatformLabel} Spreadsheet` : `THE ULTIMATE ${entryAgent.toUpperCase()} SPREADSHEET (2026)`;
  const rows = payload?.items || [];
  function primaryPlatformLabelFor(item: CatalogPageRow) {
    const selectedPlatformKey = normalizePlatformName(view.platform);
    const hasSelectedPlatform = selectedPlatformKey && item.platformKeys?.some((key) => normalizePlatformName(key) === selectedPlatformKey);
    return hasSelectedPlatform ? selectedPlatformLabel || item.primaryPlatform || "Platforms" : item.primaryPlatform || "Platforms";
  }
  const countLabel = useMemo(() => {
    if (!payload) return "";
    const start = payload.total === 0 ? 0 : (payload.page - 1) * effectivePageSize + 1;
    const end = Math.min(payload.page * effectivePageSize, payload.total);
    return `${start.toLocaleString()}–${end.toLocaleString()} of ${payload.total.toLocaleString()}`;
  }, [payload, effectivePageSize]);

  function updateView(patch: Partial<ViewState>) {
    setView((old) => ({ ...old, ...patch }));
  }

  function cancelQuickCategoryIntent() {
    quickCategoryIntentRef.current = null;
    quickCategoryBusyRef.current = false;
    quickCategoryLastAcceptedAtRef.current = 0;
    if (quickCategoryReleaseTimerRef.current !== null) window.clearTimeout(quickCategoryReleaseTimerRef.current);
    quickCategoryReleaseTimerRef.current = null;
    setQuickCategoryBusy(false);
    setPendingQuickCategory(null);
  }

  function clearFilters() {
    cancelQuickCategoryIntent();
    setView((old) => ({ ...old, category: "", platform: "", brand: "", price: "", season: "", use: "", qc: "", sort: "curated", page: 1 }));
  }

  function removeFilter(key: FacetFilterKey) {
    cancelQuickCategoryIntent();
    updateView({ [key]: "", page: 1 } as Partial<ViewState>);
  }

  function setPrice(price: string) {
    cancelQuickCategoryIntent();
    updateView({ price, page: 1 });
    if (price) trackEvent("table_filter_use", { price, page_type: "table_catalog", filter_type: "price", page_number: view.page, sort: view.sort });
  }

  function setSeason(season: string) {
    cancelQuickCategoryIntent();
    updateView({ season, page: 1 });
    if (season) trackEvent("table_filter_use", { season, page_type: "table_catalog", filter_type: "season", page_number: view.page, sort: view.sort });
  }

  function setUse(use: string) {
    cancelQuickCategoryIntent();
    updateView({ use, page: 1 });
    if (use) trackEvent("table_filter_use", { use, page_type: "table_catalog", filter_type: "use", page_number: view.page, sort: view.sort });
  }

  function setCategory(category: string) {
    cancelQuickCategoryIntent();
    updateView({ category, page: 1 });
    if (category) trackEvent("table_filter_use", { category, page_type: "table_catalog" });
  }

  function setQuickCategory(category: string, triggerKey: string) {
    const now = Date.now();
    if (loading || quickCategoryBusyRef.current || now - quickCategoryLastAcceptedAtRef.current < QUICK_CATEGORY_COOLDOWN_MS) return;
    quickCategoryLastAcceptedAtRef.current = now;
    const intent = { category, token: ++quickCategorySequenceRef.current };
    quickCategoryIntentRef.current = intent;
    quickCategoryBusyRef.current = true;
    setQuickCategoryBusy(true);
    setPendingQuickCategory(triggerKey);
    updateView({ category, page: 1 });
    if (category) trackEvent("table_filter_use", { category, page_type: "table_catalog" });
  }

  function setPlatform(platform: string) {
    cancelQuickCategoryIntent();
    updateView({ platform, page: 1 });
    if (platform) {
      trackEvent("table_filter_use", { platform, page_type: "table_catalog", filter_type: "platform", previous_platform: view.platform || "all", page_number: view.page, sort: view.sort });
      trackEvent("spreadsheet_platform_select", { page_type: "spreadsheet", platform, previous_platform: view.platform || "all", page_number: view.page, category: view.category || "all", sort: view.sort, selection_mode: "explicit_filter" });
    }
  }

  function setBrand(brand: string) {
    cancelQuickCategoryIntent();
    updateView({ brand, page: 1 });
    if (brand) trackEvent("table_filter_use", { brand, page_type: "table_catalog", filter_type: "brand", previous_brand: view.brand || "all", page_number: view.page, sort: view.sort });
  }

  function setSort(sort: CatalogSort) {
    cancelQuickCategoryIntent();
    updateView({ sort, page: 1 });
    trackEvent("table_sort_use", { sort, page_type: "table_catalog" });
  }

  function setPage(page: number) {
    cancelQuickCategoryIntent();
    pendingPaginationScrollRef.current = true;
    updateView({ page });
    trackEvent("table_pagination_change", { page_number: page, page_type: "table_catalog" });
  }

  function requestPreviewGroup(item: CatalogPageRow) {
    const currentRequest = ++previewRequestRef.current;
    setPreviewLoadingSourceId(item.sourceProductId);
    setPreviewErrorSourceId(null);
    const matchingOverrides = productOverrides.filter((override) => String(override.sourceProductId || override.id || "") === item.sourceProductId);
    void loadPreviewGroup(item.sourceProductId).catch(() => null).then((baseGroup) => {
      const group = mergePreviewOverrides(baseGroup, item.sourceProductId, matchingOverrides);
      if (!group) throw new Error("Purchase preview is unavailable.");
      setPreviewGroups((current) => ({ ...current, [item.sourceProductId]: group }));
      const automaticallySelected = view.platform
        ? group.platforms.find((platform) => normalizePlatformName(platform.name) === normalizePlatformName(view.platform))
        : group.platforms.find((platform) => platform.primary) || group.platforms[0];
      if (automaticallySelected) trackOnce("spreadsheet_platform_auto_select", `${item.id}:${view.platform || "default"}`, {
        page_type: "spreadsheet",
        product_id: item.id,
        source_product_id: item.sourceProductId,
        platform: automaticallySelected.name,
        selection_mode: view.platform ? "filter_selected" : "default_primary",
        page_number: view.page,
        category: item.category,
        platform_count: group.platforms.length,
      });
      if (previewRequestRef.current === currentRequest) setPreviewLoadingSourceId(null);
    }).catch(() => {
      if (previewRequestRef.current === currentRequest) {
        setPreviewLoadingSourceId(null);
        setPreviewErrorSourceId(item.sourceProductId);
      }
    });
  }

  function toggleInlinePreview(item: CatalogPageRow) {
    previewRequestRef.current += 1;
    setPreviewLoadingSourceId(null);
    setPreviewErrorSourceId(null);
    if (expandedItemId === item.id) {
      setExpandedItemId(null);
      setSelectedStyleId(null);
      setShowAllPlatforms(false);
      return;
    }
    setExpandedItemId(item.id);
    setSelectedStyleId(item.id);
    setShowAllPlatforms(false);
    if (!previewGroups[item.sourceProductId]) requestPreviewGroup(item);
  }

  useEffect(() => {
    setExpandedItemId(null);
    setSelectedStyleId(null);
    setShowAllPlatforms(false);
    setPreviewLoadingSourceId(null);
  }, [view.category, view.platform, view.sort, view.page]);

  useEffect(() => {
    if (!pendingPaginationScrollRef.current || loading || !payload || payload.page !== view.page) return;
    pendingPaginationScrollRef.current = false;
    window.requestAnimationFrame(() => {
      const target = directoryLayoutRef.current;
      if (!target) return;
      const top = Math.max(0, target.getBoundingClientRect().top + window.scrollY - 16);
      window.scrollTo({ top, behavior: "auto" });
    });
  }, [loading, payload, view.page]);

  function trackInlinePlatformClick(platform: PlatformSource, item: CatalogPageRow, style: PreviewStyle) {
    trackEvent("affiliate_click", { page_type: "spreadsheet", surface: "spreadsheet_inline", product_id: style.id, source_product_id: item.sourceProductId, product_name: item.name.slice(0, 120), style_label: style.styleLabel || null, product_image: style.image || item.thumbnail || null, category: item.category, price: style.price, currency: style.currency, platform: platform.name, destination: platform.name, location: "table_inline_purchase", selection_mode: view.platform ? "filtered_platform" : platform.primary ? "default_primary" : "fallback_first", page_number: view.page });
  }

  function renderInlinePurchaseCard(item: CatalogPageRow) {
    return <InlinePurchaseCard
      item={item}
      group={previewGroups[item.sourceProductId]}
      selectedPlatform={view.platform}
      agentKey={entryAgent}
      selectedStyleId={selectedStyleId}
      showAllPlatforms={showAllPlatforms}
      loading={previewLoadingSourceId === item.sourceProductId}
      error={previewErrorSourceId === item.sourceProductId ? "Could not load this product’s purchase options." : ""}
      onStyleSelect={setSelectedStyleId}
      onTogglePlatforms={() => setShowAllPlatforms((visible) => !visible)}
      onImageOpen={setImagePreviewItem}
      onPlatformClick={(platform, _group, style) => trackInlinePlatformClick(platform, item, style)}
      onRetry={() => requestPreviewGroup(item)}
    />;
  }

  function rowDisplayItem(item: CatalogPageRow, expanded: boolean): CatalogPageRow {
    if (!expanded) return item;
    const selectedStyle = previewGroups[item.sourceProductId]?.styles.find((style) => style.id === selectedStyleId);
    if (!selectedStyle) return item;
    return { ...item, thumbnail: selectedStyle.image || item.thumbnail, styleLabel: selectedStyle.styleLabel, price: selectedStyle.price, currency: selectedStyle.currency };
  }

  useEffect(() => {
    if (!loading && payload?.total === 0) trackEvent("table_empty_result", { category: view.category, platform: view.platform, page_type: "table_catalog" });
  }, [loading, payload?.total, view.category, view.platform]);

  const pageCount = payload?.totalPages || (catalogMeta ? Math.max(1, Math.ceil(catalogMeta.total / effectivePageSize)) : 1);
  // 品牌结果不超过 5 页时，在列表末尾补一个跨品牌「更多商品」模块。
  const showMoreProducts = !!view.brand && view.brand !== ALL_BRANDS && pageCount <= 5 && (payload?.total || 0) > 0;
  useEffect(() => {
    if (!showMoreProducts || moreSource) return;
    let active = true;
    void loadCatalogIndex().then((items) => { if (active) setMoreSource(items); }).catch(() => { /* 模块是增强内容，加载失败不阻断列表 */ });
    return () => { active = false; };
  }, [showMoreProducts, moreSource]);
  const moreProducts = useMemo(
    () => showMoreProducts && moreSource ? buildMoreProducts(moreSource, view.brand, 12) : [],
    [showMoreProducts, moreSource, view.brand],
  );
  const shareUrl = window.location.href;
  const shareTitle = "RIVORA Style Directory";
  const shareText = "Browse styles, prices, and buying platforms in the RIVORA catalog.";
  const shareLinks = [
    { name: "WhatsApp", href: `https://wa.me/?text=${encodeURIComponent(`${shareText} ${shareUrl}`)}` },
    { name: "Facebook", href: `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(shareUrl)}` },
    { name: "X / Twitter", href: `https://twitter.com/intent/tweet?text=${encodeURIComponent(shareText)}&url=${encodeURIComponent(shareUrl)}` },
    { name: "Telegram", href: `https://t.me/share/url?url=${encodeURIComponent(shareUrl)}&text=${encodeURIComponent(shareText)}` },
    { name: "Email", href: `mailto:?subject=${encodeURIComponent(shareTitle)}&body=${encodeURIComponent(`${shareText}\n${shareUrl}`)}` },
  ];
  async function copyCatalogLink() {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setLinkCopied(true);
      window.setTimeout(() => setLinkCopied(false), 1800);
    } catch {
      window.prompt("Copy catalog link", shareUrl);
    }
  }
  async function shareCatalog() {
    try { await navigator.share?.({ title: shareTitle, text: shareText, url: shareUrl }); }
    catch { /* Dismissal is normal; keep the page in place. */ }
    setShareOpen(false);
  }
  const previewUrl = imagePreviewItem?.thumbnail || placeholder;
  const previewAlt = imagePreviewItem ? `${imagePreviewItem.name}${imagePreviewItem.styleLabel ? `, Style ${displayStyleLabel(imagePreviewItem.styleLabel)}` : ""}` : "";

  // /spreadsheet 与首页 / 全量显示两侧平台跑马灯；/spreadsheet1 仍只在 VLONE 页预览，两套数据集互不影响。
  const sideMarqueeBase = catalogBasePath();
  const showSideMarquees = sideMarqueeBase.endsWith("/catalog-data")
    || sideMarqueeBase.endsWith("/catalog-data-home")
    || (sideMarqueeBase.endsWith("/catalog-data-1") && normalizeBrandValue(view.brand) === "vlone");
  const openPlatformChoice = (platform: { label: string; url: string }) => {
    setPlatformChoice(platform);
    trackEvent("platform_choice_open", { platform: platform.label, source: "side_marquee" });
  };
  const browseWithPlatform = () => {
    if (!platformChoice) return;
    setView((current) => ({ ...current, platform: platformChoice.label, page: 1 }));
    setPlatformChoice(null);
  };
  return <main className={`spreadsheet-shell${showSideMarquees ? " has-side-marquees" : ""}`} data-theme={catalogTheme}>
    {showSideMarquees && <SidePlatformMarquee onChoose={openPlatformChoice} />}
    {showSideMarquees && platformChoice && <PlatformChoiceModal platform={platformChoice} onClose={() => setPlatformChoice(null)} onBrowseCatalog={browseWithPlatform} />}
    <header className="spreadsheet-header">
      <Link href="/" className="spreadsheet-brand" aria-label="RIVORA product catalog"><img src="/branding/rivora-icon.png" alt="" /><span>RIVORA</span></Link>
      <div className="spreadsheet-document-name"><strong>RIVORA Product Catalog</strong><small>Interactive catalog</small></div>
      <div className="browse-mode-switch spreadsheet-browse-mode-switch" aria-label="Switch browsing mode"><a href="/gallery" onClick={() => trackEvent("browse_mode_switch", { from_mode: "spreadsheet", to_mode: "product-site", source: "header" })}>Gallery</a><span className="is-active">Spreadsheet</span></div>
      <nav aria-label="Main navigation"><a href="/gallery">Product Catalog</a><a href="/spreadsheet" aria-current="page">Catalog Table</a></nav>
      <a href="/gallery" className="spreadsheet-back"><ArrowLeft size={15} /> Product Catalog</a>
      <div className="spreadsheet-share-control share-control">
        <button className="spreadsheet-share-button detail-share-button" type="button" onClick={() => setShareOpen((open) => !open)} aria-label="Share this catalog" aria-haspopup="menu" aria-expanded={shareOpen} aria-controls="spreadsheet-share-menu" title="Share this catalog"><Share2 size={16} aria-hidden="true" /><span>Share</span></button>
        {shareOpen && <div className="spreadsheet-share-menu share-menu" id="spreadsheet-share-menu" role="menu" aria-label="Share this catalog"><div className="share-menu-title">SHARE THIS CATALOG</div><button className="share-copy" type="button" role="menuitem" onClick={() => { void copyCatalogLink(); }}><span>{linkCopied ? "Link copied" : "Copy catalog link"}</span>{linkCopied ? <Check size={14} /> : <Copy size={14} />}</button>{shareLinks.map((item) => <a key={item.name} href={item.href} target={item.name === "Email" ? undefined : "_blank"} rel={item.name === "Email" ? undefined : "noopener noreferrer"} role="menuitem" onClick={() => setShareOpen(false)}>{item.name}<ExternalLink size={13} aria-hidden="true" /></a>)}{typeof navigator !== "undefined" && "share" in navigator && <button className="share-native" type="button" role="menuitem" onClick={() => { void shareCatalog(); }}>More sharing options<Share2 size={13} aria-hidden="true" /></button>}</div>}
      </div>
      <button className="spreadsheet-theme-toggle" type="button" onClick={() => setCatalogTheme((current) => current === "light" ? "dark" : "light")} aria-label={`Switch to ${catalogTheme === "light" ? "dark" : "light"} theme`} aria-pressed={catalogTheme === "dark"} title={`Switch to ${catalogTheme === "light" ? "dark" : "light"} theme`}>
        {catalogTheme === "light" ? <Moon size={16} aria-hidden="true" /> : <Sun size={16} aria-hidden="true" />}
        <span>{catalogTheme === "light" ? "Dark" : "Light"}</span>
      </button>
    </header>

    <div className="spreadsheet-sheet-menu" role="toolbar" aria-label="Spreadsheet menu bar">{["File", "Edit", "View", "Insert", "Format", "Data", "Tools", "Extensions", "Help"].map((menu) => { const copy = menuPermissionCopy(menu); return <button key={menu} type="button" aria-disabled="true" title={`${copy.title}: ${copy.message}`} onClick={(event) => showMenuPermissionNotice(menu, event.currentTarget)}>{menu}</button>; })}</div>
    {menuNotice && <div className="spreadsheet-permission-popover" role="status" aria-live="polite" style={{ left: menuNotice.left, top: menuNotice.top, width: menuNotice.width }}><strong>{menuNotice.title}</strong><span>{menuNotice.message}</span><button type="button" aria-label={menuNotice.dismissLabel} onClick={() => setMenuNotice(null)}><X size={14} aria-hidden="true" /></button></div>}

    <section className="spreadsheet-content">
      <div className="spreadsheet-title-row">
        <div><p className="spreadsheet-eyebrow"><Table2 size={16} /> PRODUCT CATALOG</p><h1>{catalogHeading}</h1><p className="spreadsheet-subtitle">Browse product styles, compare prices and find buying platforms.</p></div>
      </div>

      {brandCards.length > 0 && <div className="spreadsheet-brand-cards" role="group" aria-label="Brand filters">
        <span className="spreadsheet-brand-cards-label"><strong>Brands</strong><small>All Brands + top 5</small></span>
        <div className="spreadsheet-brand-card-list">
          <button type="button" className={`is-all-brands${allBrandsActive ? " is-active" : ""}`} aria-pressed={allBrandsActive} onClick={() => setBrand(allBrandsActive ? "" : ALL_BRANDS)}><strong>All Brands</strong></button>
          {brandCards.map((item) => {
            const active = view.brand === item.key;
            return <button key={item.key} type="button" className={active ? "is-active" : ""} aria-pressed={active} onClick={() => setBrand(active ? "" : item.key)}><strong>{item.label}</strong></button>;
          })}
        </div>
      </div>}

      <button className="spreadsheet-filters-toggle" type="button" aria-expanded={filtersOpen} aria-controls="spreadsheet-filters" onClick={() => setFiltersOpen((open) => !open)}>
        <SlidersHorizontal size={15} aria-hidden="true" />
        <span>Filters</span>
        {activeFilterChips.length > 0 && <b>{activeFilterChips.length}</b>}
        <ChevronDown className={filtersOpen ? "is-open" : ""} size={15} aria-hidden="true" />
      </button>
      <div className={`spreadsheet-filters${filtersOpen ? " is-open" : ""}`} id="spreadsheet-filters">
      <div className={`spreadsheet-toolbar ${brandOptions.length > 0 ? "has-brand" : ""}`} aria-label="Catalog filters">
        <label className="spreadsheet-select spreadsheet-control-category">
          <LayoutGrid className="spreadsheet-control-icon" size={21} strokeWidth={1.9} aria-hidden="true" />
          <span className="spreadsheet-select-label">Category</span>
          <span className="spreadsheet-select-value">{selectedCategoryLabel}</span>
          <select aria-label="Category" value={selectedCategoryValue} onChange={(event) => setCategory(event.target.value)}><option value="">All categories</option>{categoryOptions.map((item) => <option key={item.key} value={item.key}>{item.label}</option>)}{view.category && !selectedCategoryValue && <option value={view.category}>{selectedCategoryLabel}</option>}</select>
          <ChevronDown className="spreadsheet-select-chevron" size={16} aria-hidden="true" />
        </label>
        {brandOptions.length > 0 && <label className="spreadsheet-select spreadsheet-control-brand">
          <Tag className="spreadsheet-control-icon" size={21} strokeWidth={1.9} aria-hidden="true" />
          <span className="spreadsheet-select-label">Brand</span>
          <span className="spreadsheet-select-value">{selectedBrandLabel}</span>
          <select aria-label="Brand" value={view.brand} onChange={(event) => setBrand(event.target.value)}>
            <option value="">All brands</option>
            {view.brand === ALL_BRANDS && <option value={ALL_BRANDS}>All Brands</option>}
            {brandOptions.map((item) => <option key={item.key} value={item.key}>{item.label}</option>)}
          </select>
          <ChevronDown className="spreadsheet-select-chevron" size={16} aria-hidden="true" />
        </label>}
        <div className={`spreadsheet-select spreadsheet-control-platform ${view.platform ? "has-selection" : "is-priority"}`}>
          <PlatformPicker platforms={platforms} value={view.platform} onChange={setPlatform} />
        </div>
        <label className="spreadsheet-select spreadsheet-sort">
          <ArrowDownWideNarrow className="spreadsheet-control-icon" size={21} strokeWidth={1.9} aria-hidden="true" />
          <span className="spreadsheet-select-label">Sort</span>
          <span className="spreadsheet-select-value">{SORT_LABELS[view.sort]}</span>
          <select aria-label="Sort" value={view.sort} onChange={(event) => setSort(event.target.value as CatalogSort)}><option value="curated">Curated</option><option value="random">Random</option><option value="price-low">Price: Low to High</option><option value="price-high">Price: High to Low</option><option value="name">Name</option><option value="recent">Recently checked</option></select>
          <ChevronDown className="spreadsheet-select-chevron" size={16} aria-hidden="true" />
        </label>
      </div>
      <div className="spreadsheet-toolbar spreadsheet-facet-toolbar" aria-label="Price, season and use filters">
        <label className="spreadsheet-select spreadsheet-control-price">
          <Tag className="spreadsheet-control-icon" size={21} strokeWidth={1.9} aria-hidden="true" />
          <span className="spreadsheet-select-label">Price <b>USD</b></span>
          <span className="spreadsheet-select-value">{selectedPriceLabel}</span>
          <select aria-label="Price" value={view.price} onChange={(event) => setPrice(event.target.value)}>
            <option value="">Any price</option>
            {PRICE_OPTIONS.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
            {view.price && !PRICE_OPTIONS.some((item) => item.value === view.price) && <option value={view.price}>{selectedPriceLabel}</option>}
          </select>
          <ChevronDown className="spreadsheet-select-chevron" size={16} aria-hidden="true" />
        </label>
        <label className="spreadsheet-select spreadsheet-control-season">
          <Sun className="spreadsheet-control-icon" size={21} strokeWidth={1.9} aria-hidden="true" />
          <span className="spreadsheet-select-label">Season</span>
          <span className="spreadsheet-select-value">{selectedSeasonLabel}</span>
          <select aria-label="Season" value={view.season} onChange={(event) => setSeason(event.target.value)}>
            <option value="">Any season</option>
            {SEASON_OPTIONS.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
            {view.season && !SEASON_OPTIONS.some((item) => item.value === view.season) && <option value={view.season}>{selectedSeasonLabel}</option>}
          </select>
          <ChevronDown className="spreadsheet-select-chevron" size={16} aria-hidden="true" />
        </label>
        <label className="spreadsheet-select spreadsheet-control-use">
          <Store className="spreadsheet-control-icon" size={21} strokeWidth={1.9} aria-hidden="true" />
          <span className="spreadsheet-select-label">Use</span>
          <span className="spreadsheet-select-value">{selectedUseLabel}</span>
          <select aria-label="Use" value={view.use} onChange={(event) => setUse(event.target.value)}>
            <option value="">Any use</option>
            {USE_OPTIONS.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
            {view.use && !USE_OPTIONS.some((item) => item.value === view.use) && <option value={view.use}>{selectedUseLabel}</option>}
          </select>
          <ChevronDown className="spreadsheet-select-chevron" size={16} aria-hidden="true" />
        </label>
      </div>
      </div>
      {activeFilterChips.length > 0 && <div className="spreadsheet-active-filters" aria-label="Active filters">
        <span className="spreadsheet-active-filters-label">Active filters</span>
        <div className="spreadsheet-active-filters-list">
          {activeFilterChips.map((chip) => <button key={chip.key} type="button" className="spreadsheet-filter-chip" onClick={() => removeFilter(chip.key)} aria-label={`Remove filter: ${chip.label}`}>{chip.label}<X size={12} aria-hidden="true" /></button>)}
          {activeFilterChips.length > 1 && <button type="button" className="spreadsheet-filter-clear" onClick={clearFilters}>Clear all</button>}
        </div>
      </div>}
      {view.price && <p className="spreadsheet-price-note">Prices are product prices in USD and may change. Shipping, tax and service fees are not included.</p>}
      <div className={`spreadsheet-notice-bar${noticeOpen ? " is-open" : ""}`}>
        <button type="button" className="spreadsheet-notice-summary" onClick={() => setNoticeOpen((open) => !open)} aria-expanded={noticeOpen}>
          <Store size={14} aria-hidden="true" />
          <strong>{view.platform ? `${view.platform} filter active` : "Choose a platform"}</strong>
          <span>100% compatible with Kakobuy, Oopbuy, Pandabuy &amp; all major agents</span>
          <span className="spreadsheet-notice-warn">Fragrance temporarily unavailable</span>
          <ChevronDown size={14} aria-hidden="true" />
        </button>
        {noticeOpen && <div className="spreadsheet-notice-details">
          <p><strong>PLATFORM SERVICE ALERT</strong> AcBuy and Multbuy are currently unavailable while under maintenance. Recommended alternatives: Oopbuy, Sugargoo, Superbuy, or another available platform in the Platform menu.</p>
          <p><strong>Fragrance is temporarily unavailable.</strong> Please explore <Link href="/spreadsheet?view=styles&category=ACC">Accessories</Link>, <Link href="/spreadsheet?view=styles&category=watches">Watches</Link>, <Link href="/spreadsheet?view=styles&category=bags">Bags</Link>, or <Link href="/spreadsheet?view=styles&category=clothing">Clothing</Link> instead.</p>
          <p><strong>Prices and availability can change.</strong> Product prices are shown in USD; shipping, tax and service fees are not included. Stock, QC photos and external link status may change after the last check.</p>
        </div>}
      </div>

      <div className="spreadsheet-quick-categories" role="group" aria-label="Quick category filters" aria-busy={quickCategoryBusy}>
        <span className="spreadsheet-quick-category-label"><strong>Product Categories</strong><small>Click a tile to filter the catalog</small></span>
        <div className={`spreadsheet-quick-category-buttons${showSelectionCategory ? " has-selection" : ""}`}>{quickCategories.map((item) => {
          const active = view.category === item.key;
          const pending = quickCategoryBusy && pendingQuickCategory === item.key;
          return <button key={item.key} type="button" className={[active ? "is-active" : "", pending ? "is-loading" : ""].filter(Boolean).join(" ")} aria-pressed={active} aria-busy={pending} disabled={loading || quickCategoryBusy} onClick={() => setQuickCategory(active ? "" : item.key, item.key)}><img className="spreadsheet-quick-category-image" src={item.thumbnail} alt="" aria-hidden="true" loading="lazy" decoding="async" /><span className="spreadsheet-quick-category-button-label"><strong>{item.label}</strong>{pending ? <span className="spreadsheet-quick-category-spinner" aria-hidden="true" /> : <ArrowRight size={15} aria-hidden="true" />}</span></button>;
        })}</div>
      </div>

      <div className="spreadsheet-results" aria-live="polite" aria-busy={loading}><span className="spreadsheet-results-status">{loading && <span className="spreadsheet-loader spreadsheet-results-loader" aria-hidden="true" />}{loading ? quickCategoryBusy && pendingQuickCategory && view.category === pendingQuickCategory ? `Loading ${quickCategoryOptions.find((item) => item.key === pendingQuickCategory)?.label}…` : "Loading catalog…" : `${countLabel} · ${SORT_LABELS[view.sort]}`}</span>{hasActiveFilters && <button type="button" onClick={clearFilters}>Clear filters</button>}</div>

      {error ? <section className="spreadsheet-state" role="alert"><h2>Catalog data is temporarily unavailable.</h2><p>{error}</p><button type="button" onClick={() => { catalogIndexPromise = null; setError(""); setPayload(null); setMeta(null); window.location.reload(); }}>Retry</button></section>
        : loading && rows.length === 0 ? <div className="spreadsheet-state" role="status"><span className="spreadsheet-loader" /> Loading catalog…</div>
          : !loading && payload?.total === 0 ? <section className="spreadsheet-state"><h2>No matching styles found.</h2><p>Try another combination or clear the filters.</p><button type="button" onClick={clearFilters}>Clear filters</button></section>
            : <>
              <div className="spreadsheet-directory-layout" ref={directoryLayoutRef}>
              <div className="spreadsheet-directory-main">
              <div className="spreadsheet-action-hint-bar">👉 Click <b>View</b> for Agent links</div>
              <div className="spreadsheet-table-wrap">
                <table className="spreadsheet-table">
                  <thead><tr><th scope="col">Image</th><th scope="col">Product</th><th scope="col">Style</th><th scope="col">Sizes</th><th scope="col">Price</th><th scope="col">Category</th><th scope="col">Platform</th><th scope="col"><span className="sr-only">Action</span></th></tr></thead>
                  <tbody>{rows.map((item) => {
                    const expanded = expandedItemId === item.id;
                    const displayItem = rowDisplayItem(item, expanded);
                    return <Fragment key={item.id}>
                      <tr>
                        <td className="spreadsheet-image-cell"><button className="spreadsheet-thumb-button" type="button" onClick={() => setImagePreviewItem(displayItem)} aria-label={`View original image: ${displayItem.name}${displayItem.styleLabel ? `, Style ${displayStyleLabel(displayItem.styleLabel)}` : ""}`}><ImageThumb item={displayItem} /></button></td>
                        <td className="spreadsheet-product-cell"><button type="button" className="spreadsheet-product-trigger" onClick={() => toggleInlinePreview(item)} aria-label={`${expanded ? "Hide" : "View"} purchase options for ${item.name}`} aria-expanded={expanded} aria-controls={`desktop-inline-preview-${item.id}`}><strong title={item.name}>{item.name}</strong><small>{item.sourceProductId}</small>{item.brand && item.brand !== "Unbranded" && <span className="spreadsheet-brand-tag" title={(item.brands?.length ? item.brands : [item.brand]).join(" / ")}>{item.brand}</span>}</button></td>
                        <td>{displayItem.styleLabel && displayStyleLabel(displayItem.styleLabel) ? <span className="spreadsheet-style-tag">Style {displayStyleLabel(displayItem.styleLabel)}</span> : <span className="spreadsheet-muted">—</span>}</td>
                        <td>{item.sizeCount ? `${item.sizeCount} sizes` : <span className="spreadsheet-muted">Options not listed</span>}</td>
                        <td className="spreadsheet-price">{formatMoney(displayItem.price, displayItem.currency)}</td>
                        <td><span className="spreadsheet-category">{categories.find((entry) => entry.key === item.category)?.label || item.category}</span></td>
                        <td><span className="spreadsheet-platform">{primaryPlatformLabelFor(item)}</span><small className="spreadsheet-platform-count">{item.platformCount} platforms</small></td>
                        <td><button className="spreadsheet-view" type="button" onClick={() => toggleInlinePreview(item)} aria-label={`${expanded ? "Hide" : "Preview purchase options for"} ${item.name}`} aria-expanded={expanded} aria-controls={`desktop-inline-preview-${item.id}`} aria-pressed={expanded}>{expanded ? "Hide" : "View"} {expanded ? <ChevronDown size={14} className="is-expanded" /> : <ArrowRight size={14} />}</button></td>
                      </tr>
                      {expanded && <tr className="spreadsheet-expanded-row"><td className="spreadsheet-expanded-cell" colSpan={8}><div id={`desktop-inline-preview-${item.id}`}>{renderInlinePurchaseCard(item)}</div></td></tr>}
                    </Fragment>;
                  })}</tbody>
                </table>
              </div>

              <div className="spreadsheet-mobile-list">{rows.map((item) => {
                const expanded = expandedItemId === item.id;
                const displayItem = rowDisplayItem(item, expanded);
                return <article className="spreadsheet-mobile-row" key={item.id}>
                  <button className="spreadsheet-mobile-image spreadsheet-thumb-button" type="button" onClick={() => setImagePreviewItem(displayItem)} aria-label={`View original image: ${displayItem.name}${displayItem.styleLabel ? `, Style ${displayStyleLabel(displayItem.styleLabel)}` : ""}`}><ImageThumb item={displayItem} /></button>
                  <div className="spreadsheet-mobile-info"><button type="button" className="spreadsheet-product-trigger" onClick={() => toggleInlinePreview(item)} aria-label={`${expanded ? "Hide" : "View"} purchase options for ${item.name}`} aria-expanded={expanded} aria-controls={`mobile-inline-preview-${item.id}`}><strong>{item.name}</strong></button><span>{displayItem.styleLabel ? `Style ${displayItem.styleLabel}` : "Style not specified"} · {categories.find((entry) => entry.key === item.category)?.label || item.category}</span>{item.brand && item.brand !== "Unbranded" && <span className="spreadsheet-brand-tag" title={(item.brands?.length ? item.brands : [item.brand]).join(" / ")}>{item.brand}</span>}<span>{item.sizeCount ? `${item.sizeCount} sizes` : "Options not listed"} · {view.platform ? `${primaryPlatformLabelFor(item)} · ` : ""}{item.platformCount} platforms</span><strong className="spreadsheet-mobile-price">{formatMoney(displayItem.price, displayItem.currency)}</strong></div>
                  <button className="spreadsheet-mobile-view" type="button" onClick={() => toggleInlinePreview(item)} aria-label={`${expanded ? "Hide" : "Preview purchase options for"} ${item.name}`} aria-expanded={expanded} aria-controls={`mobile-inline-preview-${item.id}`} aria-pressed={expanded}>{expanded ? "Hide" : "View"} {expanded ? <ChevronDown size={14} className="is-expanded" /> : <ArrowRight size={14} />}</button>
                  {expanded && <div className="spreadsheet-mobile-expanded" id={`mobile-inline-preview-${item.id}`}>{renderInlinePurchaseCard(item)}</div>}
                </article>;
              })}</div>

              </div>

              <div className="spreadsheet-pagination"><span>Page {payload?.page || view.page} of {pageCount}</span><div><button type="button" onClick={() => setPage(Math.max(1, (payload?.page || view.page) - 1))} disabled={(payload?.page || view.page) <= 1}><ArrowLeft size={14} /> Previous</button><button type="button" onClick={() => setPage(Math.min(pageCount, (payload?.page || view.page) + 1))} disabled={(payload?.page || view.page) >= pageCount}>Next <ArrowRight size={14} /></button></div></div>
              </div>
              {showMoreProducts && moreProducts.length > 0 && <section className="spreadsheet-more" aria-labelledby="spreadsheet-more-title">
                <div className="spreadsheet-more-heading"><div><p className="spreadsheet-eyebrow">MORE PRODUCTS</p><h2 id="spreadsheet-more-title">More from other brands</h2><p>This brand has a small selection, so here are styles from multiple brands across the catalog.</p></div><span className="spreadsheet-more-count">{moreProducts.length} picks</span></div>
                <div className="spreadsheet-table-wrap">
                  <table className="spreadsheet-table">
                    <thead><tr><th scope="col">Image</th><th scope="col">Product</th><th scope="col">Style</th><th scope="col">Sizes</th><th scope="col">Price</th><th scope="col">Category</th><th scope="col">Platform</th><th scope="col"><span className="sr-only">Action</span></th></tr></thead>
                    <tbody>{moreProducts.map((item) => {
                      const expanded = expandedItemId === item.id;
                      const displayItem = rowDisplayItem(item, expanded);
                      const badgeBrand = brandNamesOf(item)[0];
                      return <Fragment key={item.id}>
                        <tr>
                          <td className="spreadsheet-image-cell"><button className="spreadsheet-thumb-button" type="button" onClick={() => setImagePreviewItem(displayItem)} aria-label={`View original image: ${displayItem.name}${displayItem.styleLabel ? `, Style ${displayStyleLabel(displayItem.styleLabel)}` : ""}`}><ImageThumb item={displayItem} /></button></td>
                          <td className="spreadsheet-product-cell"><button type="button" className="spreadsheet-product-trigger" onClick={() => toggleInlinePreview(item)} aria-label={`${expanded ? "Hide" : "View"} purchase options for ${item.name}`} aria-expanded={expanded} aria-controls={`more-desktop-inline-preview-${item.id}`}><strong title={item.name}>{item.name}</strong><small>{item.sourceProductId}</small>{badgeBrand && <span className="spreadsheet-brand-tag" title={item.brands?.join(" / ") || badgeBrand}>{badgeBrand}</span>}</button></td>
                          <td>{displayItem.styleLabel && displayStyleLabel(displayItem.styleLabel) ? <span className="spreadsheet-style-tag">Style {displayStyleLabel(displayItem.styleLabel)}</span> : <span className="spreadsheet-muted">—</span>}</td>
                          <td>{item.sizeCount ? `${item.sizeCount} sizes` : <span className="spreadsheet-muted">Options not listed</span>}</td>
                          <td className="spreadsheet-price">{formatMoney(displayItem.price, displayItem.currency)}</td>
                          <td><span className="spreadsheet-category">{categories.find((entry) => entry.key === item.category)?.label || item.category}</span></td>
                          <td><span className="spreadsheet-platform">{primaryPlatformLabelFor(item)}</span><small className="spreadsheet-platform-count">{item.platformCount} platforms</small></td>
                          <td><button className="spreadsheet-view" type="button" onClick={() => toggleInlinePreview(item)} aria-label={`${expanded ? "Hide" : "Preview purchase options for"} ${item.name}`} aria-expanded={expanded} aria-controls={`more-desktop-inline-preview-${item.id}`} aria-pressed={expanded}>{expanded ? "Hide" : "View"} {expanded ? <ChevronDown size={14} className="is-expanded" /> : <ArrowRight size={14} />}</button></td>
                        </tr>
                        {expanded && <tr className="spreadsheet-expanded-row"><td className="spreadsheet-expanded-cell" colSpan={8}><div id={`more-desktop-inline-preview-${item.id}`}>{renderInlinePurchaseCard(item)}</div></td></tr>}
                      </Fragment>;
                    })}</tbody>
                  </table>
                </div>
                <div className="spreadsheet-mobile-list">{moreProducts.map((item) => {
                  const expanded = expandedItemId === item.id;
                  const displayItem = rowDisplayItem(item, expanded);
                  const badgeBrand = brandNamesOf(item)[0];
                  return <article className="spreadsheet-mobile-row" key={item.id}>
                    <button className="spreadsheet-mobile-image spreadsheet-thumb-button" type="button" onClick={() => setImagePreviewItem(displayItem)} aria-label={`View original image: ${displayItem.name}${displayItem.styleLabel ? `, Style ${displayStyleLabel(displayItem.styleLabel)}` : ""}`}><ImageThumb item={displayItem} /></button>
                    <div className="spreadsheet-mobile-info"><button type="button" className="spreadsheet-product-trigger" onClick={() => toggleInlinePreview(item)} aria-label={`${expanded ? "Hide" : "View"} purchase options for ${item.name}`} aria-expanded={expanded} aria-controls={`more-mobile-inline-preview-${item.id}`}><strong>{item.name}</strong></button><span>{displayItem.styleLabel ? `Style ${displayItem.styleLabel}` : "Style not specified"} · {categories.find((entry) => entry.key === item.category)?.label || item.category}</span>{badgeBrand && <span className="spreadsheet-brand-tag" title={item.brands?.join(" / ") || badgeBrand}>{badgeBrand}</span>}<span>{item.sizeCount ? `${item.sizeCount} sizes` : "Options not listed"} · {view.platform ? `${primaryPlatformLabelFor(item)} · ` : ""}{item.platformCount} platforms</span><strong className="spreadsheet-mobile-price">{formatMoney(displayItem.price, displayItem.currency)}</strong></div>
                    <button className="spreadsheet-mobile-view" type="button" onClick={() => toggleInlinePreview(item)} aria-label={`${expanded ? "Hide" : "Preview purchase options for"} ${item.name}`} aria-expanded={expanded} aria-controls={`more-mobile-inline-preview-${item.id}`} aria-pressed={expanded}>{expanded ? "Hide" : "View"} {expanded ? <ChevronDown size={14} className="is-expanded" /> : <ArrowRight size={14} />}</button>
                    {expanded && <div className="spreadsheet-mobile-expanded" id={`more-mobile-inline-preview-${item.id}`}>{renderInlinePurchaseCard(item)}</div>}
                  </article>;
                })}</div>
              </section>}
            </>}
      <footer className="spreadsheet-footer"><span>RIVORA · STYLE CATALOG</span><span>{countLabel || "Browse the catalog"}</span></footer>
    </section>

    {imagePreviewItem && <div className="spreadsheet-lightbox" role="presentation" onMouseDown={() => setImagePreviewItem(null)}>
      <section className="spreadsheet-lightbox-panel" role="dialog" aria-modal="true" aria-label="Original product image" onMouseDown={(event) => event.stopPropagation()}>
        <button className="spreadsheet-lightbox-close" type="button" onClick={() => setImagePreviewItem(null)} aria-label="Close image preview"><X size={22} /></button>
        <img className="spreadsheet-lightbox-image" src={previewUrl} alt={previewAlt} onError={(event) => { event.currentTarget.src = placeholder; }} />
        <div className="spreadsheet-lightbox-caption"><span>{previewAlt}</span><a href={previewUrl} target="_blank" rel="noreferrer">Open original <ExternalLink size={15} /></a></div>
      </section>
    </div>}
  </main>;
}
