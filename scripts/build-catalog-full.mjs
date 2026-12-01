#!/usr/bin/env node
/**
 * 全站目录构建：以 catalog-new CSV 为唯一数据源，重建 client/public/catalog-data。
 *
 * 产物：
 *   catalog-index.json        表格页索引（13,844 行，含 fragrance）
 *   pages-60/{n}.json         首页分页（排除 fragrance，Product 形状）
 *   source-index.json         sourceProductId → 页码，供详情页懒加载同款
 *   products/{sid}.json       商品详情聚合（/product1/:id 直接读取）
 *   meta.json                 分类 / 快捷分类 / 平台清单
 *   kakobuy-catalog.csv       对外 CSV 下载
 *
 * 用法：node scripts/build-catalog-full.mjs [a.csv b.csv c.csv]
 * 默认读取仓库内 data/catalog-new.csv、-2、-3。
 */
import fs from "node:fs/promises";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseCsvRows, readCatalogNewDatasets } from "./lib/catalog-new-dataset.mjs";
import { applyStyleImages } from "./lib/style-image-overlay.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const outputRoot = path.join(root, "client/public/catalog-data");
const siteUrl = "https://productsite-8wf.pages.dev";
const placeholder = "/catalog-detail-stilllife.webp";
const unavailableCategories = new Set(["fragrance"]);
const PAGE_SIZE = 60;

// 人工核验的品牌覆盖：{ "sourceProductId": "Brand" }，优先级高于 CSV 里的 brand 列。
function loadBrandOverrides() {
  const file = path.join(root, "data/brand-overrides.json");
  if (!existsSync(file)) return new Map();
  try {
    const raw = JSON.parse(readFileSync(file, "utf8"));
    const map = new Map();
    for (const [sid, brand] of Object.entries(raw || {})) {
      const key = String(sid).trim();
      const value = String(brand || "").trim();
      if (key && value && !key.startsWith("_")) map.set(key, value);
    }
    return map;
  } catch (error) {
    throw new Error(`data/brand-overrides.json 解析失败：${error.message}`);
  }
}

const brandOverrides = loadBrandOverrides();

const UNBRANDED = "Unbranded";

function normalizeBrandToken(value) {
  const text = String(value || "").trim();
  if (!text) return "";
  // 「子路潮品」是货源/店铺词，按需求统一归入无品牌。
  if (text === "子路潮品" || /^(无|无品牌|none|unknown|n\/a)$/i.test(text)) return UNBRANDED;
  return text;
}

// 品牌 CSV 使用当前 catalog-data 的商品 id，可直接匹配；多品牌按 / 或 ; 拆分。
function loadBrandMap(file, targetIds) {
  if (!existsSync(file)) {
    console.warn(`品牌数据      : 未找到 ${file}，跳过品牌字段`);
    return null;
  }
  const table = parseCsvRows(readFileSync(file, "utf8").replace(/^\ufeff/, ""));
  if (!table.length) return null;
  const header = table.shift().map((value) => value.trim());
  const map = new Map();
  let matchedRows = 0;
  for (const values of table) {
    const row = {};
    header.forEach((key, index) => { row[key] = String(values[index] ?? "").trim(); });
    const ids = [row["商品ID"], ...String(row["关联商品ID"] || "").split(/[;|]/).map((value) => value.trim())].filter(Boolean);
    const targets = new Set(ids.filter((id) => targetIds.has(id)));
    if (!targets.size) continue;
    matchedRows += 1;
    const tokens = [];
    for (const value of String(row["品牌"] || "").split(/[;/]/)) {
      const token = normalizeBrandToken(value);
      if (token && !tokens.includes(token)) tokens.push(token);
    }
    for (const target of targets) {
      if (!map.has(target)) map.set(target, []);
      const brands = map.get(target);
      for (const token of tokens) if (!brands.includes(token)) brands.push(token);
    }
  }
  console.log(`品牌数据      : ${matchedRows}/${table.length} 行匹配，覆盖 ${map.size} 个商品`);
  return map;
}

const categoryLabels = {
  clothing: "Clothing",
  shoe: "Shoes",
  pants: "Pants",
  bags: "Bags",
  watches: "Watches",
  ACC: "Accessories",
  lego: "Lego",
  fragrance: "Fragrance",
};

// 与主站 meta 的平台清单一致（35 个）
const PLATFORM_NAMES = [
  "Oopbuy", "Kakobuy", "Superbuy", "RizzitGO", "ZentBuy", "LoloBuy", "PikoBuy",
  "BoonBuy", "LoongBuy", "HubbuyCN", "Joyagoo", "EastMallBuy", "Okeyhaul", "PonyBuy",
  "CSSBuy", "AnovaBuy", "MyCNBox", "iTaoBuy", "Didpop", "BBDBuy", "CnShopper", "ESGOBuy",
  "Litbuy", "GTbuy", "Hipobuy", "Fansbuy", "LoveGoBuy", "Hoobuy", "UsFans", "OrientDig",
  "Sugargoo", "BBDBuyEU", "VigorBuy", "Fishgoo", "UUFans",
];

const splitList = (value) => String(value || "").split(/[|;]/).map((entry) => entry.trim()).filter(Boolean);

const CATEGORY_MAP = {
  clothing: "clothing", clothes: "clothing", tops: "clothing", top: "clothing",
  pants: "pants", pant: "pants", trousers: "pants",
  shoe: "shoe", shoes: "shoe", sneakers: "shoe",
  bags: "bags", bag: "bags",
  watches: "watches", watch: "watches",
  acc: "ACC", accessories: "ACC", accessory: "ACC",
  lego: "lego", blocks: "lego", buildingblocks: "lego", brick: "lego", bricks: "lego",
  fragrance: "fragrance",
};

function normalizeCategory(value) {
  const key = String(value || "").trim().toLowerCase();
  return CATEGORY_MAP[key] || key;
}

function jsonWrite(filePath, value) {
  return fs.writeFile(filePath, JSON.stringify(value));
}

function toSummary(record) {
  const images = splitList(record.images);
  const sizes = splitList(record.sizes);
  return {
    id: String(record.id || "").trim(),
    sourceProductId: String(record.sourceProductId || "").trim(),
    name: String(record.catalogName || record.name || "").trim(),
    styleKey: String(record.styleKey || "").trim(),
    styleLabel: String(record.styleLabel || "").trim(),
    thumbnail: images[0] || "",
    category: normalizeCategory(record.category),
    subCategory: String(record.subCategory || "").trim(),
    price: Number(record.price) || 0,
    currency: String(record.currency || "USD").trim() || "USD",
    sizeCount: sizes.length,
    platformCount: PLATFORM_NAMES.length,
    primaryPlatform: "Oopbuy",
    platformKeys: PLATFORM_NAMES,
    hasStyleImage: images.length > 1,
    priceCheckedAt: String(record.priceCheckedAt || record.collectedAt || "").trim(),
    linkTargetId: record.linkTargetId && String(record.linkTargetId).trim() !== String(record.sourceProductId || record.id || "").trim()
      ? String(record.linkTargetId).trim()
      : undefined,
  };
}

function toProduct(record) {
  const images = splitList(record.images);
  return {
    id: String(record.id || "").trim(),
    sourceProductId: String(record.sourceProductId || "").trim(),
    name: String(record.name || "").trim(),
    catalogName: String(record.catalogName || record.name || "").trim(),
    category: normalizeCategory(record.category),
    subCategory: String(record.subCategory || "").trim(),
    styleKey: String(record.styleKey || "").trim(),
    styleLabel: String(record.styleLabel || "").trim(),
    reviewStatus: String(record.reviewStatus || "unreviewed").trim() || "unreviewed",
    reviewNote: String(record.reviewNote || "").trim(),
    brand: brandOverrides.get(String(record.sourceProductId || record.id).trim()) || String(record.brand || "Unbranded").trim() || "Unbranded",
    price: Number(record.price) || 0,
    referencePrice: Number(record.referencePrice) || null,
    currency: String(record.currency || "USD").trim() || "USD",
    description: String(record.description || "").trim(),
    sizes: splitList(record.sizes),
    colors: splitList(record.colors),
    stock: String(record.stock || "In stock").trim() || "In stock",
    shop: String(record.shop || "").trim(),
    shopUrl: String(record.shopUrl || "").trim(),
    url: String(record.url || "").trim().replace(/^https:\/\/www\.kakobuy\.com\//i, "https://kakobuy.com/"),
    images,
    tags: splitList(record.tags),
    collectedAt: String(record.collectedAt || "").trim(),
    priceCheckedAt: String(record.priceCheckedAt || record.collectedAt || "").trim(),
    sourceSkuIds: splitList(record.sourceSkuIds),
    linkTargetId: record.linkTargetId && String(record.linkTargetId).trim() !== String(record.sourceProductId || record.id || "").trim()
      ? String(record.linkTargetId).trim()
      : undefined,
  };
}

const sourceKeyOf = (row) => String(row.sourceProductId || row.id || "");

// 低价配件（手机壳 / 袜子 / 耳机）不参与均价计算，但仍正常出现在低价档。
const budgetAccessoryPattern = /phone case|phone cover|earphone|headphone|airpod|earbud|sock/i;

function seededShuffle(items, seed) {
  let state = seed;
  const random = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
  const result = [...items];
  for (let index = result.length - 1; index > 0; index -= 1) {
    const target = Math.floor(random() * (index + 1));
    [result[index], result[target]] = [result[target], result[index]];
  }
  return result;
}

// 默认排序：按商品取最低价代表款，用“排除低价配件后的均价”动态切四档，
// 再按 核心 → 峰值 → 高位 → 低价 的波浪循环输出，避免极端价格成对出现。
// 其余 style 行按商品顺序轮询穿插；首页卡片与表格前几页完全同序。
function curatedOrder(rows) {
  const groups = new Map();
  for (const row of rows) {
    const key = sourceKeyOf(row);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  }
  const products = [...groups.entries()].map(([key, group]) => {
    const sorted = [...group].sort((a, b) => (Number(a.price) || 0) - (Number(b.price) || 0) || String(a.id).localeCompare(String(b.id)));
    return { key, representative: sorted[0], rest: sorted.slice(1) };
  });
  // 同图不同 listing 视为同一商品：首图相同则只保留一条代表参与排序，其余整组挪到尾部轮询。
  const canonical = new Map();
  const duplicates = [];
  for (const product of products) {
    const imageKey = splitList(product.representative.images)[0].trim().toLowerCase();
    if (!imageKey) {
      canonical.set(`src:${product.key}`, product);
      continue;
    }
    if (!canonical.has(`img:${imageKey}`)) canonical.set(`img:${imageKey}`, product);
    else duplicates.push(product);
  }
  const canonicalProducts = [...canonical.values()];

  const eligiblePrices = canonicalProducts
    .filter((item) => !budgetAccessoryPattern.test(String(item.representative.name || "")))
    .map((item) => Number(item.representative.price) || 0);
  const average = eligiblePrices.length ? eligiblePrices.reduce((sum, price) => sum + price, 0) / eligiblePrices.length : 0;
  const thresholds = average > 0 ? [average * 0.8, average, average * 1.3] : [0, 0, 0];
  const bandFor = (product) => {
    if (!(average > 0)) return 1;
    const price = Number(product.representative.price) || 0;
    if (price < thresholds[0]) return 0;
    if (price < thresholds[1]) return 1;
    if (price < thresholds[2]) return 2;
    return 3;
  };

  const bandQueues = [[], [], [], []];
  for (const product of canonicalProducts) bandQueues[bandFor(product)].push(product);
  bandQueues.forEach((queue, index) => { bandQueues[index] = seededShuffle(queue, 101 + index); });

  const wave = [1, 3, 2, 0]; // 核心 → 峰值 → 高位 → 低价
  const waveProducts = [];
  let cursor = 0;
  let previousBand = -1;
  while (waveProducts.length < canonicalProducts.length) {
    let slot = -1;
    for (let step = 0; step < wave.length * 2; step += 1) {
      const candidate = (cursor + step) % wave.length;
      const band = wave[candidate];
      if (!bandQueues[band].length || band === previousBand) continue;
      slot = candidate;
      break;
    }
    if (slot === -1) {
      for (let step = 0; step < wave.length; step += 1) {
        const candidate = (cursor + step) % wave.length;
        if (bandQueues[wave[candidate]].length) {
          slot = candidate;
          break;
        }
      }
    }
    if (slot === -1) break;
    const band = wave[slot];
    waveProducts.push(bandQueues[band].shift());
    previousBand = band;
    cursor = (slot + 1) % wave.length;
  }

  // 同一商品的多个 style 交叉分配到各页（锯齿交错），避免连续出现同一商品的多个款式。
  const ordered = waveProducts.map((item) => item.representative);
  const queues = waveProducts.map((item) => item.rest);
  for (const duplicate of duplicates) queues.push([duplicate.representative, ...duplicate.rest]);
  let pending = queues.some((queue) => queue.length > 0);
  while (pending) {
    pending = false;
    for (const queue of queues) {
      const row = queue.shift();
      if (row) ordered.push(row);
      if (queue.length) pending = true;
    }
  }
  return ordered;
}

async function writeCatalogCsv(rows, platformSourcesFor) {
  const header = ["category", "product_name", "style_name", "sizes", "price_usd", "agents_count", "first_agent", "product_link", "image_url", "style_id", "refreshed"];
  const absoluteUrl = (value) => (String(value || "").startsWith("/") ? `${siteUrl}${value}` : String(value || ""));
  const escapeField = (value) => {
    const text = String(value ?? "");
    return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  const records = rows.map((row) => {
    const sources = platformSourcesFor({ sourceProductId: row.sourceProductId, url: row.url }) || [];
    return {
      category: categoryLabels[normalizeCategory(row.category)] || row.category,
      product_name: row.name,
      style_name: row.styleLabel,
      sizes: splitList(row.sizes).join(", "),
      price_usd: Number.isFinite(Number(row.price)) ? Number(row.price).toFixed(2) : "",
      agents_count: sources.length,
      first_agent: sources[0]?.name || "Oopbuy",
      product_link: /kakobuy\.com/i.test(row.url || "")
        ? row.url.replace(/^https:\/\/www\.kakobuy\.com\//i, "https://kakobuy.com/")
        : `https://kakobuy.com/item/details?url=${encodeURIComponent(`https://weidian.com/item.html?itemID=${row.sourceProductId}`)}&affcode=vxxss`,
      image_url: absoluteUrl(splitList(row.images)[0] || placeholder),
      style_id: row.id,
      refreshed: String(row.priceCheckedAt || "").slice(0, 10),
    };
  });
  records.sort((left, right) => left.category.localeCompare(right.category) || left.product_name.localeCompare(right.product_name) || left.style_id.localeCompare(right.style_id));

  const errors = [];
  const seen = new Set();
  records.forEach((record, index) => {
    if (!record.style_id) errors.push(`第 ${index + 2} 行 style_id 为空`);
    else if (seen.has(record.style_id)) errors.push(`style_id 重复：${record.style_id}`);
    seen.add(record.style_id);
    for (const key of ["category", "product_name", "price_usd", "agents_count", "first_agent", "product_link", "image_url", "style_id", "refreshed"]) {
      if (!String(record[key] ?? "").trim()) errors.push(`${record.style_id || index}: ${key} 为空`);
    }
    const price = Number(record.price_usd);
    if (!(price >= 1.07 && price <= 192.65)) errors.push(`${record.style_id}: price_usd 越界 ${record.price_usd}`);
    const agents = Number(record.agents_count);
    if (!Number.isInteger(agents) || agents < 1 || agents > 35) errors.push(`${record.style_id}: agents_count 越界 ${record.agents_count}`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(record.refreshed)) errors.push(`${record.style_id}: refreshed 非 YYYY-MM-DD`);
    if (!/^https:\/\//.test(record.product_link)) errors.push(`${record.style_id}: product_link 非 https`);
    if (!/^https:\/\//.test(record.image_url)) errors.push(`${record.style_id}: image_url 非 https`);
  });
  if (errors.length) throw new Error(`kakobuy-catalog.csv 校验失败：\n${errors.slice(0, 20).join("\n")}`);

  const body = [header, ...records.map((record) => header.map((key) => record[key]))]
    .map((cells) => cells.map(escapeField).join(","))
    .join("\r\n");
  const content = `\ufeff${body}\r\n`;
  await fs.writeFile(path.join(root, "client/public/kakobuy-catalog.csv"), content, "utf8");
  console.log(`  CSV           : ${records.length} 行, ${(Buffer.byteLength(content) / 1024 / 1024).toFixed(2)}MB`);
}

async function main() {
  const csvArgs = process.argv.slice(2).filter((value) => /\.csv$/i.test(value));
  const defaultCsvs = ["catalog-new.csv", "catalog-new-2.csv", "catalog-new-3.csv", "catalog-new-4.csv"]
    .map((name) => path.join(root, "data", name))
    .filter((file) => existsSync(file));
  const csvPaths = (csvArgs.length ? csvArgs.map((value) => path.resolve(value)) : defaultCsvs);
  if (!csvPaths.length) throw new Error("找不到 CSV：请把 catalog-new*.csv 放在 data/ 下，或用参数指定");

  const { rows: allRecords, stats } = readCatalogNewDatasets(csvPaths);
  applyStyleImages(allRecords);
  console.log(`CSV 行数      : ${allRecords.length}（${csvPaths.length} 批，商品 ${new Set(allRecords.map((row) => row.sourceProductId)).size} 个）`);

  const pageRows = allRecords.filter((row) => !unavailableCategories.has(normalizeCategory(row.category)));
  const orderedPageRows = curatedOrder(pageRows);
  const hiddenRows = allRecords.filter((row) => unavailableCategories.has(normalizeCategory(row.category)));
  // 表格索引与首页分页使用同一份锯齿顺序；fragrance 行追加在末尾，前端过滤后仍与首页同序。
  const summaries = [...orderedPageRows, ...hiddenRows].map(toSummary).filter((item) => item.id && item.name);
  // /spreadsheet 品牌筛选：与 /spreadsheet1 共用同一份人工核验品牌数据。
  const brandMap = loadBrandMap(path.join(root, "data/brand-audit.csv"), new Set(summaries.map((item) => item.sourceProductId)));
  let brandList;
  if (brandMap) {
    for (const item of summaries) {
      const override = brandOverrides.get(item.sourceProductId);
      const brands = override ? [override] : brandMap.get(item.sourceProductId) || [];
      item.brand = brands[0] || UNBRANDED;
      item.brands = brands.length ? brands : [UNBRANDED];
    }
    const brandCounts = new Map();
    const seenProducts = new Set();
    for (const item of summaries) {
      if (seenProducts.has(item.sourceProductId)) continue;
      seenProducts.add(item.sourceProductId);
      for (const brand of item.brands) brandCounts.set(brand, (brandCounts.get(brand) || 0) + 1);
    }
    brandList = [...brandCounts.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([key, count]) => ({ key, label: key, count }));
    console.log(`品牌清单      : ${brandList.length} 个（${brandList.slice(0, 5).map((item) => `${item.label} ${item.count}`).join(", ")}…）`);
  }
  const products = orderedPageRows.map(toProduct);

  await fs.rm(outputRoot, { recursive: true, force: true });
  await fs.mkdir(outputRoot, { recursive: true });

  // 1. 表格索引
  await jsonWrite(path.join(outputRoot, "catalog-index.json"), summaries);

  // 1a. 轻量替换映射：管理后台等页面据此把旧商品 id 换成最新链接 id。
  const linkTargets = {};
  for (const row of summaries) {
    if (row.linkTargetId) linkTargets[row.sourceProductId] = row.linkTargetId;
  }
  await jsonWrite(path.join(outputRoot, "link-targets.json"), linkTargets);

  // 1b. /spreadsheet 与主站共用同一份已替换链接的索引数据；/spreadsheet1 继续读取 catalog-data-1。
  const homeRoot = path.join(root, "client/public/catalog-data-home");
  await fs.rm(homeRoot, { recursive: true, force: true });
  await fs.mkdir(homeRoot, { recursive: true });
  await jsonWrite(path.join(homeRoot, "catalog-index.json"), summaries);
  console.log(`主站全平台替换: ${new Set(summaries.filter((row) => row.linkTargetId).map((row) => row.sourceProductId)).size} 个商品`);

  // 2. 首页分页（顺序与表格索引一致）
  const ordered = products;
  const styleCountBySource = new Map();
  for (const row of allRecords) {
    const key = String(row.sourceProductId || row.id);
    styleCountBySource.set(key, (styleCountBySource.get(key) || 0) + 1);
  }
  // LEGO 行带上套装总款式数，前端据此决定拆卡还是合并成一张卡（不受已加载页数影响）。
  const withStyleCount = (row) => normalizeCategory(row.category) === "lego"
    ? { ...row, styleCount: styleCountBySource.get(String(row.sourceProductId || row.id)) || 1 }
    : row;
  const totalPages = Math.max(1, Math.ceil(ordered.length / PAGE_SIZE));
  const pagesDir = path.join(outputRoot, `pages-${PAGE_SIZE}`);
  await fs.mkdir(pagesDir, { recursive: true });
  for (let page = 1; page <= totalPages; page += 1) {
    await jsonWrite(path.join(pagesDir, `${page}.json`), {
      page,
      pageSize: PAGE_SIZE,
      total: ordered.length,
      totalPages,
      items: ordered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE).map(withStyleCount),
    });
  }

  // 3. source → pages 映射
  const sourceIndex = {};
  for (let page = 1; page <= totalPages; page += 1) {
    const slice = ordered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
    const seenInPage = new Set();
    for (const product of slice) {
      const sid = product.sourceProductId || product.id;
      if (!sid || seenInPage.has(sid)) continue;
      seenInPage.add(sid);
      if (!sourceIndex[sid]) sourceIndex[sid] = [];
      sourceIndex[sid].push(page);
    }
  }
  await jsonWrite(path.join(outputRoot, "source-index.json"), sourceIndex);

  // 4. 商品详情聚合（/product1/:id）
  const detailGroups = new Map();
  for (const row of allRecords) {
    const sid = row.sourceProductId || row.id;
    if (!sid) continue;
    if (!detailGroups.has(sid)) detailGroups.set(sid, []);
    detailGroups.get(sid).push(row);
  }
  const productsDir = path.join(outputRoot, "products");
  await fs.mkdir(productsDir, { recursive: true });
  for (const [sid, groupRows] of [...detailGroups.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    const first = groupRows[0];
    const gallery = [];
    const styles = groupRows.map((row) => {
      const images = splitList(row.images);
      for (const image of images) if (!gallery.includes(image)) gallery.push(image);
      return {
        id: row.id,
        styleKey: row.styleKey,
        styleLabel: row.styleLabel,
        price: Number(row.price) || 0,
        currency: row.currency || "USD",
        sizes: splitList(row.sizes),
        colors: splitList(row.colors),
        stock: row.stock,
        images,
        description: row.description,
      };
    });
    await jsonWrite(path.join(productsDir, `${sid}.json`), {
      sourceProductId: sid,
      name: first.name,
      catalogName: first.catalogName,
      brand: brandOverrides.get(sid) || first.brand,
      category: first.category,
      subCategory: first.subCategory,
      shopUrl: first.shopUrl,
      productUrl: first.url,
      refreshed: String(first.priceCheckedAt || "").slice(0, 10),
      linkTargetId: first.linkTargetId && String(first.linkTargetId).trim() !== String(sid).trim()
        ? String(first.linkTargetId).trim()
        : undefined,
      gallery,
      styles,
    });
  }

  // 5. meta（平台、分类、快捷分类）
  const platformMap = new Map();
  for (const row of summaries) for (const key of row.platformKeys) platformMap.set(key.toLowerCase(), { key, label: key });
  const categoryKeys = Object.keys(categoryLabels).filter((key) => summaries.some((row) => row.category === key));
  const quickDefs = [
    { key: "shoe", label: "Shoes" },
    { key: "long-sleeve", label: "Long sleeve" },
    { key: "pants", label: "Pants" },
    { key: "clothing", label: "Clothing" },
    { key: "ACC", label: "Accessories" },
    { key: "bags", label: "Bags" },
    { key: "watches", label: "Watches" },
    { key: "lego", label: "Lego" },
    { key: "fragrance", label: "Fragrance" },
  ];
  const quickCategories = quickDefs.map((definition) => {
    const row = definition.key === "long-sleeve"
      ? summaries.find((item) => /long\s*sleeve/i.test(item.subCategory || item.name || ""))
      : summaries.find((item) => item.category === definition.key);
    return { key: definition.key, label: definition.label, thumbnail: row?.thumbnail || placeholder };
  });
  await jsonWrite(path.join(outputRoot, "meta.json"), {
    total: products.length,
    generatedAt: new Date().toISOString(),
    pageSizes: [20, 50],
    categories: categoryKeys.filter((key) => !unavailableCategories.has(key)).map((key) => ({ key, label: categoryLabels[key] })),
    quickCategories,
    platforms: [...platformMap.values()].sort((a, b) => a.label.localeCompare(b.label)),
    ...(brandList ? { brands: brandList } : {}),
  });
  // 主站首页索引复用同一份 meta（品牌清单与 /spreadsheet 保持一致，否则首页不渲染 Brands 卡片）
  await jsonWrite(path.join(homeRoot, "meta.json"), {
    total: products.length,
    generatedAt: new Date().toISOString(),
    pageSizes: [20, 50],
    categories: categoryKeys.filter((key) => !unavailableCategories.has(key)).map((key) => ({ key, label: categoryLabels[key] })),
    quickCategories,
    platforms: [...platformMap.values()].sort((a, b) => a.label.localeCompare(b.label)),
    ...(brandList ? { brands: brandList } : {}),
  });

  // 6. 对外 CSV
  const { platformSourcesFor } = await import(pathToFileURL(path.join(root, "client/src/lib/platformSources.mjs")).href);
  await writeCatalogCsv(pageRows, platformSourcesFor);

  console.log(`首页分页      : ${totalPages} 页 / ${products.length} 行（排除 fragrance ${allRecords.length - pageRows.length} 行）`);
  console.log(`商品详情      : ${detailGroups.size} 个 JSON`);
  console.log(`表格索引      : ${summaries.length} 行`);
  console.log(`生成目录      : ${path.relative(root, outputRoot)}`);
  console.log(`对齐统计      : new link 重定向 ${stats.rekeyedProducts} 个商品，链尾去重 ${stats.dedupedRows} 行，跨批重复 ${stats.crossFileDuplicates} 行`);
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
