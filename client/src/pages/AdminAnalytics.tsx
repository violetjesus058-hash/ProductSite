import { useEffect, useMemo, useState, type ReactNode } from "react";
import { ArrowDownToLine, ArrowLeft, ArrowUpRight, BarChart3, Eye, EyeOff, RefreshCw } from "lucide-react";
import { Link } from "wouter";
import { normalizePlatformName, platformSourcesFor } from "@/lib/platformSources.mjs";

type Row = { name?: string | null; id?: string | null; count: number; user_count?: number; no_result_count?: number; selection_count?: number; auto_select_count?: number; click_count?: number };
type PlatformClickRow = { product_id: string; product_name?: string | null; style_label?: string | null; price?: number | null; currency?: string | null; platform?: string | null; image?: string | null; click_count: number; last_clicked_at: string };
type MarqueePlatformRow = { name: string; open_count: number; open_users: number; site_count: number; sheet_count: number; choice_count: number; site_share: number; last_seen: string };
type Summary = {
  days: number;
  range: string;
  periodLabel: string;
  totals: { total_events: number; unique_visitors: number; unique_sessions: number; detail_visitors?: number; click_visitors?: number };
  events: Row[]; products: Row[]; platforms: Row[]; spreadsheetPlatforms: Row[]; marqueePlatforms?: MarqueePlatformRow[]; platformClicks: PlatformClickRow[]; platformClickTotal: number; platformClickPage: number; platformClickPageSize: number; categories: Row[]; daily: Array<{ date?: string; name?: string; count: number }>;
  sources: Row[]; sourceUsers: Row[]; media: Row[]; campaigns: Row[]; devices: Row[]; languages: Row[]; paths: Row[]; searches: Row[]; conversions: Row[];
  recentTotal: number;
  page: number;
  pageSize: number;
  searchTotal: number;
  searchPage: number;
  searchPageSize: number;
  recent: Array<{ id: number; event_name: string; occurred_at: string; path: string | null; product_id: string | null; category: string | null; platform: string | null; device: string | null; language: string | null; utm_source: string | null; utm_campaign: string | null; query: string | null; list_type: string | null; position: number | null }>;
};
type ReferrerHostRow = { kind: "direct" | "internal" | "external"; host: string; event_count: number; visitor_count: number; session_count: number; first_seen: string; last_seen: string };
type ReferrerFullRow = { kind: "direct" | "internal" | "external"; host: string; full: string; full_canonical: string; event_count: number; visitor_count: number; session_count: number; first_seen: string; last_seen: string };
type ReferrerMatrixGroup = { path: string; entries: Array<{ kind: "direct" | "internal" | "external"; host: string; event_count: number; visitor_count: number }> };
type ReferrerSummary = {
  period: { days: number; range: string; periodLabel: string; since: string; until: string };
  totals: { external: number; internal: number; direct: number; summary: number };
  hosts: ReferrerHostRow[];
  full: ReferrerFullRow[];
  matrix: ReferrerMatrixGroup[];
};
const KIND_LABEL: Record<ReferrerHostRow["kind"], string> = { direct: "直接访问", internal: "站内前一跳", external: "外部来源" };
const KIND_BADGE: Record<ReferrerHostRow["kind"], string> = { direct: "analytics-kind-direct", internal: "analytics-kind-internal", external: "analytics-kind-external" };

const workerUrl = String(import.meta.env.VITE_CLOUDFLARE_WORKER_URL || "").replace(/\/$/, "");
const KEY_NAME = "productsite-admin-key";
const eventNames: Record<string, string> = { session_start: "会话开始", category_view: "查看分类", product_list_view: "查看商品列表", product_impression: "商品曝光", product_click: "点击商品", product_preview: "商品预览", product_detail_view: "商品详情", search: "搜索", search_no_result: "无结果搜索", sort_use: "使用排序", affiliate_click: "平台入口点击", outbound_click: "外部链接点击", favorite_add: "加入收藏", favorite_remove: "取消收藏", dislike: "不喜欢", request_product_open: "打开申请表单", request_product_submit: "提交申请", discord_feedback_click: "Discord 反馈", spreadsheet_platform_select: "Spreadsheet 主动选平台", spreadsheet_platform_auto_select: "Spreadsheet 默认选平台", catalog_entry_chooser_view: "入口弹窗曝光", catalog_entry_choice: "入口弹窗选择", platform_choice_open: "侧栏平台弹窗打开", platform_choice_select: "侧栏平台弹窗选择", kakobuy_status_banner_view: "Kakobuy 修复条幅曝光", kakobuy_status_banner_click: "Kakobuy 修复条幅点击", kakobuy_status_banner_dismiss: "Kakobuy 修复条幅关闭" };
const label = (value?: string | null) => value ? (eventNames[value] || value) : "未标注";
const periodOptions: Array<[string, string]> = [["today", "今天"], ["yesterday", "昨天"], ["week", "本周"], ["7", "过去 7 天"], ["14", "过去 14 天"], ["month", "本月"], ["30", "过去 30 天"], ["all", "所有时间"], ["custom", "自定义日期"]];
const number = (value: unknown) => Number(value || 0).toLocaleString();
function formatDate(value: string) { return new Date(value).toLocaleString("zh-CN", { dateStyle: "short", timeStyle: "short" }); }
function formatPrice(value: number | null | undefined, currency = "USD") { return value == null || !Number.isFinite(Number(value)) ? "—" : `${Number(value).toFixed(2)} ${currency}`; }

// 商品 id 形如 kb-<sourceProductId>-style-...，据此还原用户当时点击的平台外链。
// linkTargets 来自 catalog-data/link-targets.json，把旧商品 id 映射到批量替换后的最新 id。
function platformLinkFor(row: PlatformClickRow, linkTargets: Record<string, string>) {
  const productId = String(row.product_id || "");
  const sourceProductId = productId.match(/^kb-(\d+)-/)?.[1] || (/^\d+$/.test(productId) ? productId : "");
  if (!sourceProductId) return "";
  const sources = platformSourcesFor({ id: productId, sourceProductId, linkTargetId: linkTargets[sourceProductId] }, { withInviteCodes: true });
  const platform = normalizePlatformName(row.platform || "");
  if (!platform) return "";
  return sources.find((source) => normalizePlatformName(source.name) === platform)?.url || "";
}

function Ranking({ title, description, rows, labelKey = "name", empty = "当前周期暂无数据", periodLabel = "当前周期", periodValue = "30", onPeriodChange, rowAction }: { title: string; description?: string; rows: Row[]; labelKey?: "name" | "id"; empty?: string; periodLabel?: string; periodValue?: string; onPeriodChange?: (value: string) => void; rowAction?: (row: Row) => ReactNode }) {
  const max = Math.max(1, ...rows.map((row) => Number(row.count || 0)));
  return <section className="analytics-section"><div className="analytics-section-title"><div><h2>{title}</h2>{description && <p className="analytics-section-description">{description}</p>}</div><span><select className="analytics-card-period" value={periodValue} onChange={(event) => onPeriodChange?.(event.target.value)} aria-label={`${title}统计周期`}>{periodOptions.map(([value, text]) => <option key={value} value={value}>{text}</option>)}</select> · 前 10 名</span></div>{rows.length ? <div className="analytics-ranking">{rows.slice(0, 10).map((row, index) => <div className="analytics-rank" key={`${row[labelKey] || "unknown"}-${index}`}><div className="analytics-rank-label"><strong>{index + 1}. {label(String(row[labelKey] || "未标注"))}</strong><span className="analytics-rank-count">{number(row.count)}</span>{rowAction?.(row)}</div><div className="analytics-bar"><i style={{ width: `${Math.max(4, (Number(row.count || 0) / max) * 100)}%` }} /></div></div>)}</div> : <p className="analytics-muted">{empty}</p>}</section>;
}

function PlatformClickList({ rows, total, page, pageSize, periodLabel, loading, linkTargets, onPageChange, onPageSizeChange }: { rows: PlatformClickRow[]; total: number; page: number; pageSize: number; periodLabel: string; loading: boolean; linkTargets: Record<string, string>; onPageChange: (page: number) => void; onPageSizeChange: (size: number) => void }) {
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const start = total ? (page - 1) * pageSize + 1 : 0;
  const end = total ? Math.min(page * pageSize, total) : 0;
  return <section className="analytics-section analytics-platform-clicks"><div className="analytics-section-title"><div><h2>平台跳转商品点击</h2><p className="analytics-section-description">按商品 Style 和平台统计用户实际点击的外链入口；价格和图片来自点击发生时的商品快照。点击不代表第三方平台已经下单。</p></div><span>{total ? `${start}-${end} / 共 ${number(total)} 条` : `${periodLabel} · 暂无点击`}</span></div><div className="analytics-pagination-toolbar"><label>每页显示<select value={pageSize} onChange={(event) => onPageSizeChange(Number(event.target.value))}><option value={10}>10 条</option><option value={25}>25 条</option><option value={50}>50 条</option><option value={100}>100 条</option></select></label><span>第 {page} / {pageCount} 页</span><button type="button" onClick={() => onPageChange(page - 1)} disabled={loading || page <= 1}>上一页</button><button type="button" onClick={() => onPageChange(page + 1)} disabled={loading || page >= pageCount}>下一页</button></div><div className="analytics-table-wrap"><table className="analytics-table analytics-platform-click-table"><thead><tr><th>商品</th><th>价格</th><th>平台</th><th>点击数量</th><th>最后点击</th></tr></thead><tbody>{rows.length ? rows.map((row, index) => { const productLink = platformLinkFor(row, linkTargets); return <tr key={`${row.product_id}-${row.platform || "unknown"}-${index}`}><td><div className="analytics-product-cell">{row.image ? <img src={row.image} alt="" loading="lazy" /> : <span className="analytics-product-placeholder" aria-hidden="true" />}<div>{productLink ? <a className="analytics-product-link" href={productLink} target="_blank" rel="noreferrer" title={`在 ${row.platform || "平台"} 打开该商品`}><strong>{row.product_name || row.product_id}</strong><ArrowUpRight size={11} aria-hidden="true" /></a> : <strong>{row.product_name || row.product_id}</strong>}<small>{row.style_label || row.product_id}</small></div></div></td><td>{formatPrice(row.price, row.currency || "USD")}</td><td><strong>{row.platform || "未标注"}</strong></td><td><strong>{number(row.click_count)}</strong></td><td>{formatDate(row.last_clicked_at)}</td></tr>; }) : <tr><td colSpan={5}>当前周期暂无平台商品点击。新点击会在用户实际点击平台按钮后开始统计。</td></tr>}</tbody></table></div></section>;
}

function SpreadsheetPlatformRanking({ rows, periodLabel }: { rows: Row[]; periodLabel: string }) {
  const max = Math.max(1, ...rows.map((row) => Number(row.click_count || row.selection_count || row.count || 0)));
  return <section className="analytics-section"><div className="analytics-section-title"><div><h2>Spreadsheet 平台选择</h2><p className="analytics-section-description">区分用户主动筛选、系统默认优先平台和最终外链点击；点击只代表站内行为，不代表第三方平台下单。</p></div><span>{periodLabel} · 前 10 名</span></div>{rows.length ? <div className="analytics-ranking">{rows.slice(0, 10).map((row, index) => <div className="analytics-rank" key={`${row.name || "unknown"}-${index}`}><div className="analytics-rank-label"><strong>{index + 1}. {row.name || "未标注"}</strong><span>筛选 {number(row.selection_count)} · 默认 {number(row.auto_select_count)} · 点击 {number(row.click_count)}</span></div><div className="analytics-bar"><i style={{ width: `${Math.max(4, (Number(row.click_count || row.selection_count || row.count || 0) / max) * 100)}%` }} /></div></div>)}</div> : <p className="analytics-muted">当前周期暂无 Spreadsheet 平台行为。</p>}</section>;
}

function MarqueePlatformTracking({ rows, periodLabel }: { rows: MarqueePlatformRow[]; periodLabel: string }) {
  const totalOpens = rows.reduce((sum, row) => sum + Number(row.open_count || 0), 0);
  const totalSite = rows.reduce((sum, row) => sum + Number(row.site_count || 0), 0);
  const totalSheet = rows.reduce((sum, row) => sum + Number(row.sheet_count || 0), 0);
  const totalChoices = totalSite + totalSheet;
  const siteShare = totalChoices ? (totalSite / totalChoices) * 100 : 0;
  const choiceRate = totalOpens ? (totalChoices / totalOpens) * 100 : 0;
  const maxOpen = Math.max(1, ...rows.map((row) => Number(row.open_count || 0)));
  return <>
    <section className="analytics-section analytics-marquee-clicks">
      <div className="analytics-section-title"><div><h2>两侧平台跑马灯点击</h2><p className="analytics-section-description">统计用户点击首页与 Spreadsheet 两侧平台图标的次数，按平台排序；点击后才会打开平台弹窗，不代表已进入平台或下单。</p></div><span>{periodLabel} · 前 10 名</span></div>
      <div className="analytics-marquee-kpis">
        <div><span>弹窗打开</span><strong>{number(totalOpens)}</strong><small>两侧跑马灯点击</small></div>
        <div><span>涉及平台</span><strong>{number(rows.filter((row) => Number(row.open_count || 0) > 0).length)}</strong><small>当前周期有打开记录</small></div>
        <div><span>打开后选择</span><strong>{number(totalChoices)}</strong><small>选择率 {choiceRate.toFixed(1)}%</small></div>
      </div>
      {rows.length ? <div className="analytics-ranking">{rows.slice(0, 10).map((row, index) => <div className="analytics-rank" key={`${row.name}-${index}`}><div className="analytics-rank-label"><strong>{index + 1}. {row.name || "未标注"}</strong><span>{number(row.open_count)} 次 · {number(row.open_users)} 位访客</span></div><div className="analytics-bar"><i style={{ width: `${Math.max(4, (Number(row.open_count || 0) / maxOpen) * 100)}%` }} /></div></div>)}</div> : <p className="analytics-muted">当前周期暂无两侧平台点击。用户点击两侧平台图标后开始统计。</p>}
    </section>
    <section className="analytics-section analytics-marquee-choices">
      <div className="analytics-section-title"><div><h2>平台弹窗去向</h2><p className="analytics-section-description">点击平台后，用户选择浏览本站商品目录（Browse in our catalog）还是打开谷歌表格（Open Google Sheet）；只统计弹窗内的选择，不代表平台内下单。</p></div><span>{periodLabel} · 本网站 {totalChoices ? siteShare.toFixed(1) : "0.0"}%</span></div>
      <div className="analytics-marquee-kpis">
        <div><span>本网站</span><strong>{number(totalSite)}</strong><small>进入本站商品目录</small></div>
        <div><span>谷歌表格</span><strong>{number(totalSheet)}</strong><small>新标签打开 Google Sheet</small></div>
        <div><span>本网站占比</span><strong>{siteShare.toFixed(1)}%</strong><small>按有效选择计算</small></div>
      </div>
      <div className="analytics-table-wrap"><table className="analytics-table analytics-marquee-table"><thead><tr><th>平台</th><th>打开弹窗</th><th>本网站</th><th>谷歌表格</th><th>本网站占比</th><th>最近点击</th></tr></thead><tbody>
        {rows.length ? rows.map((row) => {
          const share = row.choice_count ? Number(row.site_share || 0) * 100 : 0;
          return <tr key={row.name}><td><strong>{row.name || "未标注"}</strong><small>{number(row.open_users)} 位访客打开</small></td><td>{number(row.open_count)}</td><td>{number(row.site_count)}</td><td>{number(row.sheet_count)}</td><td><div className="analytics-choice-cell"><div className="analytics-choice-bar" title={`本网站 ${share.toFixed(1)}% · 谷歌表格 ${(100 - share).toFixed(1)}%`}><i className="is-site" style={{ width: `${share}%` }} /><i className="is-sheet" style={{ width: `${100 - share}%` }} /></div><span>{row.choice_count ? `${share.toFixed(1)}%` : "—"}</span></div></td><td>{row.last_seen ? formatDate(row.last_seen) : "—"}</td></tr>;
        }) : <tr><td colSpan={6}>当前周期暂无平台弹窗数据。</td></tr>}
      </tbody></table></div>
    </section>
  </>;
}

export default function AdminAnalytics() {
  const [key, setKey] = useState(() => localStorage.getItem(KEY_NAME) || "");
  const [showKey, setShowKey] = useState(false);
  const [days, setDays] = useState("30");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [eventPage, setEventPage] = useState(1);
  const [eventPageSize, setEventPageSize] = useState(50);
  const [searchPage, setSearchPage] = useState(1);
  const [searchPageSize, setSearchPageSize] = useState(25);
  const [platformClickPage, setPlatformClickPage] = useState(1);
  const [platformClickPageSize, setPlatformClickPageSize] = useState(25);
  const periodLabels: Record<string, string> = { today: "今天", yesterday: "昨天", week: "本周", "7": "过去 7 天", "14": "过去 14 天", month: "本月", "30": "过去 30 天", all: "所有时间", custom: "自定义日期" };
  const [summary, setSummary] = useState<Summary | null>(null);
  const [linkTargets, setLinkTargets] = useState<Record<string, string>>({});
  const [referrers, setReferrers] = useState<ReferrerSummary | null>(null);
  const [referrerTab, setReferrerTab] = useState<"host" | "full" | "matrix">("host");
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");
  const load = async (nextPage = eventPage, nextPageSize = eventPageSize, nextSearchPage = searchPage, nextSearchPageSize = searchPageSize, nextPlatformClickPage = platformClickPage, nextPlatformClickPageSize = platformClickPageSize) => {
    if (!workerUrl) { setMessage("未配置 Worker 地址，请检查网站环境变量。"); return; }
    if (!key.trim()) { setMessage("请输入 Worker 管理员密钥。"); return; }
    if (days === "custom" && (!startDate || !endDate)) { setMessage("自定义日期需要同时选择开始日期和结束日期。"); return; }
    if (days === "custom" && startDate > endDate) { setMessage("开始日期不能晚于结束日期。"); return; }
    setLoading(true); setMessage(""); localStorage.setItem(KEY_NAME, key.trim());
    const customParams = days === "custom" ? `&startDate=${encodeURIComponent(startDate)}&endDate=${encodeURIComponent(endDate)}` : "";
    const summaryFetch = fetch(`${workerUrl}/api/admin/analytics/summary?range=${encodeURIComponent(days)}${customParams}&page=${nextPage}&pageSize=${nextPageSize}&searchPage=${nextSearchPage}&searchPageSize=${nextSearchPageSize}&platformClickPage=${nextPlatformClickPage}&platformClickPageSize=${nextPlatformClickPageSize}`, { headers: { "x-admin-api-key": key.trim() } });
    const referrersFetch = fetch(`${workerUrl}/api/admin/analytics/referrers?range=${encodeURIComponent(days)}${customParams}`, { headers: { "x-admin-api-key": key.trim() } });
    try {
      const response = await summaryFetch;
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        if (response.status === 401) throw new Error("管理员密钥不正确，请确认 Worker 中的 ADMIN_API_KEY 已更新。");
        if (response.status === 404) throw new Error("Worker 尚未部署分析接口，请先重新部署 Worker。");
        if (response.status >= 500) throw new Error(payload.error || "Worker 或 D1 暂不可用，请确认已执行 analytics_events 数据库迁移。");
        throw new Error(payload.error || "分析数据加载失败。");
      }
      setSummary(payload as Summary);
      setEventPage(nextPage);
      setEventPageSize(nextPageSize);
      setSearchPage(nextSearchPage);
      setSearchPageSize(nextSearchPageSize);
      setPlatformClickPage(nextPlatformClickPage);
      setPlatformClickPageSize(nextPlatformClickPageSize);
    } catch (error) { setMessage(error instanceof TypeError ? "无法连接 Worker，请检查地址、CORS 和网络。" : error instanceof Error ? error.message : "分析数据加载失败。"); }
    try {
      const response = await referrersFetch;
      if (response.ok) setReferrers((await response.json()) as ReferrerSummary);
      else setReferrers(null);
    } catch { setReferrers(null); }
    finally { setLoading(false); }
  };
  useEffect(() => { if (key && workerUrl) void load(); }, []);
  // 管理后台的商品跳转链接统一使用批量替换后的最新 id。
  useEffect(() => {
    const base = import.meta.env.BASE_URL.replace(/\/$/, "");
    fetch(`${base}/catalog-data/link-targets.json`)
      .then((response) => (response.ok ? response.json() : {}))
      .then((data) => setLinkTargets(data && typeof data === "object" ? data as Record<string, string> : {}))
      .catch(() => setLinkTargets({}));
  }, []);
  const peak = useMemo(() => Math.max(1, ...(summary?.daily || []).map((row) => Number(row.count || 0))), [summary]);
  const clickRate = summary ? ((Number(summary.totals.click_visitors || 0) / Math.max(1, Number(summary.totals.detail_visitors || 0))) * 100).toFixed(1) : "0.0";
  const recentTotal = Number(summary?.recentTotal || 0);
  const recentPageCount = Math.max(1, Math.ceil(recentTotal / eventPageSize));
  const recentStart = recentTotal ? (eventPage - 1) * eventPageSize + 1 : 0;
  const recentEnd = recentTotal ? Math.min(eventPage * eventPageSize, recentTotal) : 0;
  const searchTotal = Number(summary?.searchTotal || 0);
  const searchPageCount = Math.max(1, Math.ceil(searchTotal / searchPageSize));
  const searchStart = searchTotal ? (searchPage - 1) * searchPageSize + 1 : 0;
  const searchEnd = searchTotal ? Math.min(searchPage * searchPageSize, searchTotal) : 0;
  const platformClickTotal = Number(summary?.platformClickTotal || 0);
  const currentPeriodLabel = summary?.periodLabel || periodLabels[days] || "当前周期";
  const changePeriod = (value: string) => { setDays(value); setEventPage(1); setSearchPage(1); setPlatformClickPage(1); void load(1, eventPageSize, 1, searchPageSize, 1, platformClickPageSize); };
  const reloadPlatformClicks = (pageNumber: number, pageSize = platformClickPageSize) => void load(eventPage, eventPageSize, searchPage, searchPageSize, pageNumber, pageSize);
  return <div className="analytics-page"><header className="analytics-header"><Link href="/" className="admin-back"><ArrowLeft size={15} /> 返回商品目录</Link><div><span className="request-eyebrow">PRODUCTSITE 私有分析</span><h1>用户行为与商品表现</h1><p>匿名第一方事件数据，存储于 Cloudflare Worker 与 D1；不显示姓名、邮箱或原始 IP。</p></div></header><main className="analytics-main">
    <section className="analytics-control"><label>管理员密钥<div className="analytics-key-field"><input type={showKey ? "text" : "password"} value={key} onChange={(event) => setKey(event.target.value)} placeholder="输入 ADMIN_API_KEY" autoComplete="off" /><button type="button" className="analytics-key-toggle" onClick={() => setShowKey((visible) => !visible)} aria-label={showKey ? "隐藏管理员密钥" : "显示管理员密钥"} title={showKey ? "隐藏密钥" : "显示密钥"}>{showKey ? <EyeOff size={15} /> : <Eye size={15} />}</button></div></label><label>统计周期<select value={days} onChange={(event) => { setDays(event.target.value); setEventPage(1); }}><option value="today">今天</option><option value="yesterday">昨天</option><option value="week">本周（周一至今天）</option><option value="7">过去 7 天</option><option value="14">过去 14 天</option><option value="month">本月</option><option value="30">过去 30 天</option><option value="all">所有时间</option><option value="custom">自定义日期</option></select></label>{days === "custom" && <><label>开始日期<input type="date" value={startDate} onChange={(event) => setStartDate(event.target.value)} /></label><label>结束日期<input type="date" value={endDate} onChange={(event) => setEndDate(event.target.value)} /></label></>}<button onClick={() => void load(1)} disabled={loading}><RefreshCw size={14} className={loading ? "analytics-spin" : ""} /> {loading ? "加载中…" : "刷新数据"}</button></section>
    {message && <p className="analytics-message">{message}</p>}
    {summary && <><section className="analytics-guide" aria-labelledby="analytics-guide-title"><div className="analytics-guide-heading"><span className="analytics-guide-kicker">HOW TO READ</span><h2 id="analytics-guide-title">先看懂这条用户链路</h2><p>推广链接带用户进站，用户在站内浏览商品，最后点击某个平台的购买链接。这里统计的是站内行为，<strong>不代表用户已经在第三方平台下单</strong>。</p></div><div className="analytics-guide-steps"><div><strong>1. 从哪里来</strong><span>链接里的 <code>utm_source</code> 标记来源渠道。</span></div><div><strong>2. 来了多少人</strong><span>按匿名访客去重；同一浏览器未清除站点数据时，在当前周期通常算 1 人。</span></div><div><strong>3. 看了什么</strong><span>记录商品、分类、搜索和详情页等站内行为。</span></div><div><strong>4. 点了哪里</strong><span>记录用户点击的购买平台入口，不统计平台内订单。</span></div></div></section><section className="analytics-kpis"><div><span>事件总量</span><strong>{number(summary.totals.total_events)}</strong><small>{summary.periodLabel || periodLabels[summary.range] || `最近 ${summary.days} 天`}</small></div><div><span>匿名访客</span><strong>{number(summary.totals.unique_visitors)}</strong><small>去重 anonymous ID</small></div><div><span>访问会话</span><strong>{number(summary.totals.unique_sessions)}</strong><small>去重 session ID</small></div><div><span>详情到外链点击率</span><strong>{clickRate}%</strong><small>{number(summary.totals.click_visitors)} 位点击访客 / {number(summary.totals.detail_visitors)} 位详情访客</small></div></section>
      <section className="analytics-section analytics-daily"><div className="analytics-section-title"><h2>每日事件趋势</h2><span><BarChart3 size={14} /> 按天统计</span></div><div className="analytics-daily-chart">{summary.daily.length ? summary.daily.map((row) => <div className="analytics-day" key={String(row.date || row.name)}><div className="analytics-day-bar" style={{ height: `${Math.max(4, (Number(row.count || 0) / peak) * 100)}%` }} title={`${row.date || row.name}: ${number(row.count)}`} /><small>{String(row.date || row.name || "").slice(5)}</small></div>) : <p className="analytics-muted">当前周期暂无趋势数据。</p>}</div></section>
      <div className="analytics-grid"><Ranking periodValue={days} onPeriodChange={changePeriod} periodLabel={currentPeriodLabel} title="行为事件" rows={summary.events} /><Ranking periodValue={days} onPeriodChange={changePeriod} periodLabel={currentPeriodLabel} title="热门商品" description="商品被浏览、点击、收藏等事件提到的次数；不是下单人数，也不是购买金额。" rows={summary.products} labelKey="id" rowAction={(row) => row.id ? <Link href={`/product/${encodeURIComponent(row.id)}`} className="analytics-rank-link" aria-label={`查看商品 ${row.id}`} title="查看商品详情">查看商品 <ArrowUpRight size={12} /></Link> : null} /><Ranking periodValue={days} onPeriodChange={changePeriod} periodLabel={currentPeriodLabel} title="平台入口（点击次数）" description="用户在商品详情页点了哪个平台的购买链接；只算点击，不代表已经下单。" rows={summary.platforms} /><PlatformClickList rows={summary.platformClicks} total={platformClickTotal} page={summary.platformClickPage || platformClickPage} pageSize={summary.platformClickPageSize || platformClickPageSize} periodLabel={currentPeriodLabel} loading={loading} linkTargets={linkTargets} onPageChange={(pageNumber) => reloadPlatformClicks(pageNumber)} onPageSizeChange={(size) => { setPlatformClickPageSize(size); reloadPlatformClicks(1, size); }} /><SpreadsheetPlatformRanking rows={summary.spreadsheetPlatforms} periodLabel={currentPeriodLabel} /><Ranking periodValue={days} onPeriodChange={changePeriod} periodLabel={currentPeriodLabel} title="商品分类" rows={summary.categories} /><Ranking periodValue={days} onPeriodChange={changePeriod} periodLabel={currentPeriodLabel} title="来源渠道（行为次数）" description="带着某个 utm_source 链接进站后产生的行为记录数；同一人多次操作会重复计算，不是人数。" rows={summary.sources} /><section className="analytics-section"><div className="analytics-section-title"><div><h2>渠道用户数（去重访客）</h2><p className="analytics-section-description">从某个渠道进来的匿名访客数；同一浏览器在当前周期内通常只算 1 人，无法识别真实姓名。</p></div><span>{currentPeriodLabel} · 匿名访客去重</span></div>{summary.sourceUsers.length ? <div className="analytics-ranking">{summary.sourceUsers.slice(0, 10).map((row, index) => <div className="analytics-rank" key={`${row.name || "direct"}-${index}`}><div className="analytics-rank-label"><strong>{index + 1}. {row.name === "direct" ? "直接访问" : row.name || "未标注"}</strong><span>{number(row.user_count)} 人</span></div><div className="analytics-bar"><i style={{ width: `${Math.max(4, (Number(row.user_count || 0) / Math.max(1, ...summary.sourceUsers.map((item) => Number(item.user_count || 0)))) * 100)}%` }} /></div></div>)}</div> : <p className="analytics-muted">当前周期暂无渠道用户数据。</p>}</section><Ranking periodValue={days} onPeriodChange={changePeriod} periodLabel={currentPeriodLabel} title="推广媒介" rows={summary.media} /><Ranking periodValue={days} onPeriodChange={changePeriod} periodLabel={currentPeriodLabel} title="推广活动" rows={summary.campaigns} /><Ranking periodValue={days} onPeriodChange={changePeriod} periodLabel={currentPeriodLabel} title="访问设备" rows={summary.devices} /><Ranking periodValue={days} onPeriodChange={changePeriod} periodLabel={currentPeriodLabel} title="语言环境" rows={summary.languages} /><Ranking periodValue={days} onPeriodChange={changePeriod} periodLabel={currentPeriodLabel} title="访问页面" rows={summary.paths} /></div>
      <MarqueePlatformTracking rows={summary.marqueePlatforms || []} periodLabel={currentPeriodLabel} />
      <section className="analytics-section analytics-referrers">
        <div className="analytics-section-title">
          <div>
            <h2>用户进入来源</h2>
            <p className="analytics-section-description">按 <code>document.referrer</code> 记录用户从哪里跳到本站：外部链接、站内前一跳或直接访问（无 referrer）。来源域名聚合用于看渠道，完整 URL 用于追踪具体推广链接。</p>
          </div>
          <span>
            {referrers ? `${referrers.period.periodLabel} · 外部 ${number(referrers.totals.external)} · 站内 ${number(referrers.totals.internal)} · 直接 ${number(referrers.totals.direct)}` : currentPeriodLabel}
            <button type="button" className="analytics-export-button" onClick={async () => { if (!referrers) return; const customParams = days === "custom" ? `&startDate=${encodeURIComponent(startDate)}&endDate=${encodeURIComponent(endDate)}` : ""; const response = await fetch(`${workerUrl}/api/admin/analytics/referrers.csv?range=${encodeURIComponent(days)}${customParams}&scope=all`, { headers: { "x-admin-api-key": key.trim() } }); if (!response.ok) return; const blob = await response.blob(); const url = URL.createObjectURL(blob); const a = document.createElement("a"); a.href = url; a.download = `productsite-referrers-${days}.csv`; document.body.appendChild(a); a.click(); document.body.removeChild(a); URL.revokeObjectURL(url); }} disabled={!referrers}><ArrowDownToLine size={13} /> 导出 CSV</button>
          </span>
        </div>
        <div className="analytics-tab-bar">
          <button type="button" className={referrerTab === "host" ? "is-active" : ""} onClick={() => setReferrerTab("host")}>来源域名</button>
          <button type="button" className={referrerTab === "full" ? "is-active" : ""} onClick={() => setReferrerTab("full")}>完整来源 URL</button>
          <button type="button" className={referrerTab === "matrix" ? "is-active" : ""} onClick={() => setReferrerTab("matrix")}>入口页面 × 来源</button>
        </div>
        {referrers ? (
          referrerTab === "host" ? (
            <div className="analytics-table-wrap"><table className="analytics-table analytics-referrer-table"><thead><tr><th>类型</th><th>来源域名</th><th>事件次数</th><th>独立访客</th><th>独立会话</th><th>首次出现</th><th>最近出现</th></tr></thead><tbody>
              {referrers.hosts.length ? referrers.hosts.map((row, index) => <tr key={`${row.kind}-${row.host}-${index}`}><td><span className={`analytics-kind-badge ${KIND_BADGE[row.kind]}`}>{KIND_LABEL[row.kind]}</span></td><td><strong>{row.host}</strong></td><td>{number(row.event_count)}</td><td>{number(row.visitor_count)}</td><td>{number(row.session_count)}</td><td>{formatDate(row.first_seen)}</td><td>{formatDate(row.last_seen)}</td></tr>) : <tr><td colSpan={7}>当前周期暂无来源数据。</td></tr>}
            </tbody></table></div>
          ) : referrerTab === "full" ? (
            <div className="analytics-table-wrap"><table className="analytics-table analytics-referrer-table"><thead><tr><th>类型</th><th>来源域名</th><th>完整来源 URL</th><th>去参数 URL</th><th>事件次数</th><th>独立访客</th><th>首次出现</th><th>最近出现</th></tr></thead><tbody>
              {referrers.full.length ? referrers.full.map((row, index) => <tr key={`${row.kind}-${row.host}-${row.full}-${index}`}><td><span className={`analytics-kind-badge ${KIND_BADGE[row.kind]}`}>{KIND_LABEL[row.kind]}</span></td><td>{row.host}</td><td><code>{row.full}</code></td><td><code>{row.full_canonical}</code></td><td>{number(row.event_count)}</td><td>{number(row.visitor_count)}</td><td>{formatDate(row.first_seen)}</td><td>{formatDate(row.last_seen)}</td></tr>) : <tr><td colSpan={8}>当前周期暂无来源数据。</td></tr>}
            </tbody></table></div>
          ) : (
            <div className="analytics-table-wrap"><table className="analytics-table analytics-referrer-table"><thead><tr><th>入口页面</th><th>来源分布（事件次数 / 独立访客）</th></tr></thead><tbody>
              {referrers.matrix.length ? referrers.matrix.map((group, groupIndex) => <tr key={`${group.path}-${groupIndex}`}><td><strong>{group.path}</strong></td><td>{group.entries.map((entry, entryIndex) => <span key={`${entry.host}-${entryIndex}`} className="analytics-matrix-chip"><span className={`analytics-kind-badge ${KIND_BADGE[entry.kind]}`}>{KIND_LABEL[entry.kind]}</span><strong>{entry.host}</strong><small>{number(entry.event_count)} 次 · {number(entry.visitor_count)} 访客</small></span>)}</td></tr>) : <tr><td colSpan={2}>当前周期暂无矩阵数据。</td></tr>}
            </tbody></table></div>
          )
        ) : <p className="analytics-muted">来源数据加载失败，请重新刷新或确认 Worker 版本。</p>}
      </section>
      <section className="analytics-section"><div className="analytics-section-title"><h2>关键行为与转化</h2><span>真实事件计数</span></div><div className="analytics-conversion-grid">{summary.conversions.length ? summary.conversions.map((row) => <div key={row.name}><span>{label(row.name)}</span><strong>{number(row.count)}</strong></div>) : <p className="analytics-muted">暂无转化事件。</p>}</div></section>
      <section className="analytics-section"><div className="analytics-section-title"><div><h2>搜索词表现</h2><p className="analytics-section-description">只统计真实搜索事件；无结果次数来自同一关键词的无结果搜索，不会把浏览列表混入搜索次数。</p></div><span>{searchTotal ? `${searchStart}-${searchEnd} / 共 ${number(searchTotal)} 个关键词` : "当前周期暂无搜索数据"}</span></div><div className="analytics-pagination-toolbar"><label>每页显示<select value={searchPageSize} onChange={(event) => void load(eventPage, eventPageSize, 1, Number(event.target.value))}><option value={10}>10 个</option><option value={25}>25 个</option><option value={50}>50 个</option><option value={100}>100 个</option></select></label><span>第 {searchPage} / {searchPageCount} 页</span><button type="button" onClick={() => void load(eventPage, eventPageSize, searchPage - 1)} disabled={loading || searchPage <= 1}>上一页</button><label className="analytics-page-jump">跳转到<input type="number" min={1} max={searchPageCount} value={searchPage} onChange={(event) => setSearchPage(Math.min(searchPageCount, Math.max(1, Number(event.target.value) || 1)))} onKeyDown={(event) => { if (event.key === "Enter") void load(eventPage, eventPageSize, searchPage); }} />页</label><button type="button" onClick={() => void load(eventPage, eventPageSize, searchPage + 1)} disabled={loading || searchPage >= searchPageCount}>下一页</button></div><div className="analytics-table-wrap"><table className="analytics-table"><thead><tr><th>搜索词</th><th>搜索次数</th><th>无结果次数</th><th>无结果占比</th></tr></thead><tbody>{summary.searches.length ? summary.searches.map((row, index) => <tr key={`${row.name}-${index}`}><td><strong>{row.name || "—"}</strong></td><td>{number(row.count)}</td><td>{number(row.no_result_count)}</td><td>{((Number(row.no_result_count || 0) / Math.max(1, Number(row.count || 0))) * 100).toFixed(1)}%</td></tr>) : <tr><td colSpan={4}>当前周期暂无搜索数据。</td></tr>}</tbody></table></div></section>
      <section className="analytics-section"><div className="analytics-section-title"><h2>最近事件明细</h2><span>{recentTotal ? `${recentStart}-${recentEnd} / 共 ${number(recentTotal)} 条` : "当前周期暂无记录"}</span></div><div className="analytics-pagination-toolbar"><label>每页显示<select value={eventPageSize} onChange={(event) => void load(1, Number(event.target.value))}><option value={10}>10 条</option><option value={50}>50 条</option><option value={100}>100 条</option><option value={500}>500 条</option></select></label><span>第 {eventPage} / {recentPageCount} 页</span><button type="button" onClick={() => void load(eventPage - 1)} disabled={loading || eventPage <= 1}>上一页</button><label className="analytics-page-jump">跳转到<input type="number" min={1} max={recentPageCount} value={eventPage} onChange={(event) => setEventPage(Math.min(recentPageCount, Math.max(1, Number(event.target.value) || 1)))} onKeyDown={(event) => { if (event.key === "Enter") void load(eventPage); }} />页</label><button type="button" onClick={() => void load(eventPage + 1)} disabled={loading || eventPage >= recentPageCount}>下一页</button></div><div className="analytics-table-wrap"><table className="analytics-table"><thead><tr><th>事件</th><th>时间</th><th>商品 / 分类</th><th>平台</th><th>设备 / 语言</th><th>来源 / 搜索词</th></tr></thead><tbody>{summary.recent.length ? summary.recent.map((row) => <tr key={row.id}><td><strong>{label(row.event_name)}</strong><small>{row.event_name}<br />{row.path || "—"}</small></td><td>{formatDate(row.occurred_at)}</td><td>{row.product_id || "—"}<small>{row.category || "未分类"}</small></td><td>{row.platform || "—"}</td><td>{row.device || "—"}<small>{row.language || "—"}</small></td><td>{row.utm_source || row.utm_campaign || "直接访问"}<small>{row.query || "—"}</small></td></tr>) : <tr><td colSpan={6}>当前周期暂无事件记录。</td></tr>}</tbody></table></div></section>
    </>}
  </main></div>;
}
