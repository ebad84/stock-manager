"""
Product link auto-extractor for Iranian electronics stores:
  - Lion Electronic (lionelectronic.ir)
  - ECA eShop (eshop.eca.ir)
  - CafeRobot (thecaferobot.com)
  - Generic WooCommerce / PrestaShop / OpenCart / JSON-LD / OpenGraph stores

Supports direct HTTP fetch via `requests` + `BeautifulSoup4` and optional
Playwright headless browser fallback (`PLAYWRIGHT_FALLBACK=1`) for pages
protected by ArvanCloud JS redirects.
"""

from __future__ import annotations

import json
import os
import re
from typing import Any, Dict, List, Optional
from urllib.parse import unquote, urljoin, urlparse

from jalali_utils import to_english_digits
from security import validate_external_url

try:
    from bs4 import BeautifulSoup  # type: ignore
except ImportError:  # pragma: no cover - allows stdlib-only unit test environments
    BeautifulSoup = None  # type: ignore

KNOWN_VENDORS = [
    (re.compile(r"lionelectronic\.ir$", re.I), "لیون الکترونیک"),
    (re.compile(r"thecaferobot\.com$", re.I), "کافه ربات"),
    (re.compile(r"(?:^|\.)eca\.ir$", re.I), "فروشگاه ECA"),
    (re.compile(r"daneshjookit\.com$", re.I), "دانشجوکیت"),
    (re.compile(r"aftabrayaneh\.com$", re.I), "آفتاب رایانه"),
    (re.compile(r"electroniccafe\.ir$", re.I), "الکترونیک کافه"),
    (re.compile(r"mechatronic\.ir$", re.I), "مکاترونیک"),
    (re.compile(r"digikala\.com$", re.I), "دیجی‌کالا"),
    (re.compile(r"roboeq\.ir$", re.I), "روبویک"),
]

_KNOWN_SPEC_KEY_RE = re.compile(
    r"^(part number|backlighting|touch panel|display mode|fluid type|packaging|"
    r"background color|features|modules size|resolution|manufacturer|voltage|"
    r"current|interface|package|operating temperature|dimensions|weight|"
    r"category|brand|model|series|core|flash|ram|clock)$",
    re.I,
)

_GENERIC_PDF_LABEL_RE = re.compile(
    r"^(download|دانلود|دیتاشیت|datasheet|pdf|مشاهده|دریافت|فایل)$",
    re.I,
)

_BROWSER_HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
        "(KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"
    ),
    "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    "Accept-Language": "fa-IR,fa;q=0.9,en;q=0.8",
}


def is_bot_challenge_html(html: str) -> bool:
    sample = html[:4500].lower()
    return (
        "checking your browser before accessing" in sample
        or "transferring to the website" in sample
        or "/cdn-cgi/assets/css/static-pages" in sample
        or "bowman.arcaptcha.ir" in sample
        or ("arcaptcha" in sample and len(html) < 20000)
        or ("arvancloud" in sample and "security" in sample and len(html) < 20000)
        or (("cf-browser-verification" in sample or "just a moment" in sample) and len(html) < 15000)
    )


def _strip_tags_fallback(raw: str) -> str:
    text = re.sub(r"<script[\s\S]*?</script>", " ", raw, flags=re.I)
    text = re.sub(r"<style[\s\S]*?</style>", " ", text, flags=re.I)
    text = re.sub(r"<br\s*/?>", "\n", text, flags=re.I)
    text = re.sub(r"</(?:p|div|li|tr|h[1-6])>", "\n", text, flags=re.I)
    text = re.sub(r"<[^>]+>", " ", text)
    text = re.sub(r"[ \t]+", " ", text)
    text = re.sub(r"\n[ \t]+", "\n", text)
    text = re.sub(r"\n{3,}", "\n\n", text)
    return text.strip()


def _parse_numeric_price(raw: str) -> Optional[int]:
    cleaned = re.sub(r"[,٬\s]", "", to_english_digits(raw))
    m = re.search(r"(\d+(?:\.\d+)?)", cleaned)
    if not m:
        return None
    val = float(m.group(1))
    return round(val) if val > 0 else None


def _resolve_safe_url(candidate: str, base_url: str) -> Optional[str]:
    if not candidate:
        return None
    c = candidate.strip()
    if c.startswith("data:") or c.startswith("javascript:"):
        return None
    resolved = urljoin(base_url, c)
    ok, norm, _ = validate_external_url(resolved, resolve_dns=False)
    return norm if ok else None


def _detect_vendor(hostname: str, og_site_name: str = "") -> str:
    clean_host = re.sub(r"^www\.", "", hostname.lower())
    for pattern, name in KNOWN_VENDORS:
        if pattern.search(clean_host):
            return name
    if og_site_name and len(og_site_name) <= 60:
        return og_site_name
    return clean_host


def _extract_meta_regex(html: str, attr_name: str, key: str) -> str:
    esc = re.escape(key)
    p1 = re.compile(rf'<meta[^>]+{attr_name}=["\']{esc}["\'][^>]+content=["\']([^"\']+)["\']', re.I)
    p2 = re.compile(rf'<meta[^>]+content=["\']([^"\']+)["\'][^>]+{attr_name}=["\']{esc}["\']', re.I)
    m = p1.search(html) or p2.search(html)
    return m.group(1).strip() if m else ""


def _extract_json_ld_products(html: str, soup: Any = None) -> List[Dict[str, Any]]:
    blocks: List[str] = []
    if soup is not None:
        for script in soup.find_all("script", attrs={"type": re.compile(r"application/ld\+json", re.I)}):
            if script.string:
                blocks.append(script.string)
    else:
        for m in re.finditer(
            r'<script[^>]+type=["\']application/ld\+json["\'][^>]*>([\s\S]*?)</script>',
            html,
            flags=re.I,
        ):
            blocks.append(m.group(1))

    out: List[Dict[str, Any]] = []
    for raw in blocks:
        try:
            parsed = json.loads(raw.strip())
        except Exception:
            continue
        queue = list(parsed) if isinstance(parsed, list) else [parsed]
        while queue:
            node = queue.pop(0)
            if not isinstance(node, dict):
                continue
            t = node.get("@type")
            if t == "Product" or (isinstance(t, list) and "Product" in t):
                out.append(node)
            if isinstance(node.get("@graph"), list):
                queue.extend(node["@graph"])
    return out


def _extract_pdf_links(html: str, base_url: str, soup: Any = None) -> List[Dict[str, str]]:
    seen = set()
    results: List[Dict[str, str]] = []
    anchors: List[tuple[str, str]] = []

    if soup is not None:
        for a in soup.find_all("a", href=True):
            href = str(a["href"])
            if re.search(r"\.pdf(?:\?.*)?$", href, re.I):
                anchors.append((href, a.get_text(" ", strip=True)))
    else:
        for m in re.finditer(
            r'<a[^>]+href=["\']([^"\']+\.pdf(?:\?[^"\']*)?)["\'][^>]*>([\s\S]*?)</a>',
            html,
            flags=re.I,
        ):
            anchors.append((m.group(1), _strip_tags_fallback(m.group(2))))

    for href, anchor_text in anchors:
        resolved = _resolve_safe_url(href, base_url)
        if not resolved or resolved in seen:
            continue
        seen.add(resolved)
        clean_text = anchor_text[:80].strip()
        filename = unquote(resolved.split("/")[-1].split("?")[0] or "datasheet.pdf")
        is_generic = bool(_GENERIC_PDF_LABEL_RE.match(clean_text))
        title = clean_text if (len(clean_text) >= 3 and not is_generic) else f"دیتاشیت {filename}"
        results.append({"title": title, "url": resolved})
        if len(results) >= 6:
            break

    return results


def _extract_table_specs(html: str, soup: Any = None) -> List[Dict[str, str]]:
    specs: List[Dict[str, str]] = []
    seen = set()

    pairs: List[tuple[str, str]] = []
    if soup is not None:
        for tr in soup.find_all("tr"):
            cells = [c.get_text(" ", strip=True) for c in tr.find_all(["th", "td"], recursive=False)]
            if len(cells) == 2 and cells[0] and cells[1]:
                pairs.append((cells[0], cells[1]))
        if len(pairs) < 6:
            for dt in soup.find_all("dt"):
                dd = dt.find_next_sibling("dd")
                if dd:
                    pairs.append((dt.get_text(" ", strip=True), dd.get_text(" ", strip=True)))
    else:
        for tr_m in re.finditer(r"<tr[^>]*>([\s\S]*?)</tr>", html, flags=re.I):
            cells = [
                _strip_tags_fallback(c.group(1)).replace("\n", " ").strip()
                for c in re.finditer(r"<(?:td|th)[^>]*>([\s\S]*?)</(?:td|th)>", tr_m.group(1), flags=re.I)
            ]
            if len(cells) == 2 and cells[0] and cells[1]:
                pairs.append((cells[0], cells[1]))

    for c0, c1 in pairs:
        k = re.sub(r"[:：]\s*$", "", c0).strip()
        v = c1.strip()
        # Lion Electronic renders spec tables as [value, English key] in RTL markup
        if _KNOWN_SPEC_KEY_RE.match(v.split(" - ")[0].strip()) and not _KNOWN_SPEC_KEY_RE.match(
            k.split(" - ")[0].strip()
        ):
            k, v = re.sub(r"[:：]\s*$", "", v).strip(), k
        if (
            2 <= len(k) <= 50
            and 1 <= len(v) <= 140
            and not re.search(r"(تعداد|قیمت|سبد خرید|افزودن)", k)
            and k not in seen
        ):
            seen.add(k)
            specs.append({"key": k, "value": v})
        if len(specs) >= 14:
            break

    return specs


def parse_product_html(html: str, source_url: str) -> Dict[str, Any]:
    """Parse raw product page HTML into normalized Persian inventory metadata."""
    parsed_url = urlparse(source_url)
    host = (parsed_url.hostname or "").lower()

    soup = BeautifulSoup(html, "html.parser") if BeautifulSoup is not None else None

    def get_meta(attr: str, key: str) -> str:
        if soup is not None:
            tag = soup.find("meta", attrs={attr: re.compile(f"^{re.escape(key)}$", re.I)})
            if tag and tag.get("content"):
                return str(tag["content"]).strip()
            return ""
        return _extract_meta_regex(html, attr, key)

    vendor = _detect_vendor(host, get_meta("property", "og:site_name"))

    if is_bot_challenge_html(html):
        return {
            "sourceUrl": source_url,
            "name": "",
            "description": "",
            "vendor": vendor,
            "unitPrice": None,
            "currencyNote": "",
            "imageUrl": None,
            "datasheets": [],
            "specs": [],
            "blockedByChallenge": True,
            "warning": (
                "این فروشگاه دارای محافظت امنیتی مرورگر (ArvanCloud / کپچا) است و از درخواست مستقیم "
                "قابل خواندن نبود. در صورت فعال‌سازی PLAYWRIGHT_FALLBACK=1 یا وارد کردن دستی اطلاعات، می‌توانید ادامه دهید."
            ),
        }

    ld_products = _extract_json_ld_products(html, soup)
    ld = ld_products[0] if ld_products else {}

    # 1) Product Name
    h1 = ""
    if soup is not None:
        h1_tag = soup.find("h1")
        if h1_tag:
            h1 = h1_tag.get_text(" ", strip=True)
    else:
        m_h1 = re.search(r"<h1[^>]*>([\s\S]*?)</h1>", html, flags=re.I)
        if m_h1:
            h1 = _strip_tags_fallback(m_h1.group(1)).replace("\n", " ").strip()

    og_title = get_meta("property", "og:title")
    doc_title = ""
    if soup is not None and soup.title:
        doc_title = soup.title.get_text(" ", strip=True)
    else:
        m_t = re.search(r"<title[^>]*>([\s\S]*?)</title>", html, flags=re.I)
        if m_t:
            doc_title = _strip_tags_fallback(m_t.group(1))

    name = ""
    if isinstance(ld.get("name"), str) and ld["name"].strip():
        name = ld["name"].strip()
    elif 2 <= len(h1) <= 180:
        name = h1
    elif og_title and "فروشگاه قطعات الکترونیک" not in og_title:
        name = og_title
    elif doc_title:
        name = re.split(r"[|–—-]", doc_title)[0].strip() or doc_title

    # 2) Price (auto-convert Rial / IRR -> Toman)
    unit_price: Optional[int] = None
    currency_note = ""

    # Priority A: JSON-LD offers
    offers = ld.get("offers")
    if offers:
        offer = offers[0] if isinstance(offers, list) else offers
        if isinstance(offer, dict) and offer.get("price") is not None:
            raw_p = _parse_numeric_price(str(offer["price"]))
            curr = str(offer.get("priceCurrency") or "").upper()
            if raw_p:
                if curr in ("IRR", "RIAL"):
                    unit_price = round(raw_p / 10)
                    currency_note = "تبدیل خودکار از ریال به تومان"
                else:
                    unit_price = raw_p
                    currency_note = "تومان" if curr == "IRT" else ""

    # Priority B: Meta tags (PrestaShop / ECA)
    if unit_price is None:
        meta_amount = get_meta("property", "product:price:amount") or get_meta("itemprop", "price")
        meta_curr = (
            get_meta("property", "product:price:currency") or get_meta("itemprop", "priceCurrency")
        ).upper()
        if meta_amount:
            raw_p = _parse_numeric_price(meta_amount)
            if raw_p:
                if meta_curr in ("IRR", "RIAL"):
                    unit_price = round(raw_p / 10)
                    currency_note = "تبدیل خودکار از ریال به تومان"
                else:
                    unit_price = raw_p
                    currency_note = "تومان"

    # Priority C: Lion Electronic .price-row
    if unit_price is None and "lionelectronic.ir" in host:
        block = ""
        if soup is not None:
            el = soup.find(class_="price-row")
            block = el.get_text(" ", strip=True) if el else ""
        else:
            m_pr = re.search(r'class=["\']price-row["\'][\s\S]{0,1800}', html, flags=re.I)
            block = _strip_tags_fallback(m_pr.group(0)) if m_pr else ""
        m_rial = re.search(r"([\d,٬۰-۹]+)\s*ریال", block)
        m_toman = re.search(r"([\d,٬۰-۹]+)\s*تومان", block)
        if m_rial:
            p = _parse_numeric_price(m_rial.group(1))
            if p:
                unit_price = round(p / 10)
                currency_note = "تبدیل خودکار از ریال (لیون الکترونیک) به تومان"
        elif m_toman:
            p = _parse_numeric_price(m_toman.group(1))
            if p:
                unit_price = p
                currency_note = "تومان"

    # Priority D: General price container scan
    if unit_price is None:
        for m_pc in re.finditer(
            r'class=["\'][^"\']*(?:current-price|product-price|price-value|price)[^"\']*["\'][^>]*>([\s\S]{0,300})</(?:span|div|p|strong|b)>',
            html,
            flags=re.I,
        ):
            txt = _strip_tags_fallback(m_pc.group(1))
            m_t = re.search(r"([\d,٬۰-۹]{3,})\s*تومان", txt)
            m_r = re.search(r"([\d,٬۰-۹]{4,})\s*ریال", txt)
            if m_t:
                p = _parse_numeric_price(m_t.group(1))
                if p:
                    unit_price = p
                    currency_note = "تومان"
                    break
            if m_r:
                p = _parse_numeric_price(m_r.group(1))
                if p:
                    unit_price = round(p / 10)
                    currency_note = "تبدیل خودکار از ریال به تومان"
                    break

    # 3) Main Image URL
    raw_img: Optional[str] = None
    ld_img = ld.get("image")
    if isinstance(ld_img, str):
        raw_img = ld_img
    elif isinstance(ld_img, list) and ld_img and isinstance(ld_img[0], str):
        raw_img = ld_img[0]
    elif isinstance(ld_img, dict) and isinstance(ld_img.get("url"), str):
        raw_img = ld_img["url"]

    if not raw_img:
        raw_img = get_meta("property", "og:image") or get_meta("name", "twitter:image") or None

    image_url = _resolve_safe_url(raw_img, source_url) if raw_img else None

    # 4) Specs & Description
    specs = _extract_table_specs(html, soup)

    desc_candidates: List[str] = []
    if soup is not None:
        for sel in (
            {"id": "description"},
            {"id": "tab-description"},
            {"class_": re.compile(r"product-description|woocommerce-product-details__short-description", re.I)},
        ):
            el = soup.find("div", **sel)
            if el:
                txt = el.get_text("\n", strip=True)[:900]
                if len(txt) >= 15:
                    desc_candidates.append(txt)
                    break
    else:
        m_db = re.search(
            r'<div[^>]+(?:id=["\'](?:description|tab-description)["\']|class=["\'][^"\']*(?:product-description|woocommerce-product-details__short-description)[^"\']*["\'])[^>]*>([\s\S]{20,2400}?)</div>',
            html,
            flags=re.I,
        )
        if m_db:
            txt = _strip_tags_fallback(m_db.group(1))[:900]
            if len(txt) >= 15:
                desc_candidates.append(txt)

    if isinstance(ld.get("description"), str) and ld["description"].strip():
        desc_candidates.append(_strip_tags_fallback(ld["description"]))

    meta_desc = get_meta("name", "description") or get_meta("property", "og:description")
    if meta_desc and meta_desc != name:
        desc_candidates.append(meta_desc)

    primary_desc = next((d for d in desc_candidates if len(d) >= 15), desc_candidates[0] if desc_candidates else "")
    if len(primary_desc) > 900:
        primary_desc = primary_desc[:897].rstrip() + "…"

    desc_parts: List[str] = []
    if primary_desc:
        desc_parts.append(primary_desc)
    if specs:
        spec_lines = [f"• {s['key']}: {s['value']}" for s in specs[:10]]
        desc_parts.append("مشخصات فنی:\n" + "\n".join(spec_lines))
    description = "\n\n".join(desc_parts).strip()

    # 5) PDF Datasheets
    datasheets = _extract_pdf_links(html, source_url, soup)

    return {
        "sourceUrl": source_url,
        "name": name[:180],
        "description": description,
        "vendor": vendor,
        "unitPrice": unit_price,
        "currencyNote": currency_note,
        "imageUrl": image_url,
        "datasheets": datasheets,
        "specs": specs,
    }


def fetch_product_html(url: str, timeout: int = 14) -> str:
    """Fetch product page HTML using requests, with optional Playwright fallback."""
    import requests  # imported lazily so pure parser tests work without external deps

    resp = requests.get(url, headers=_BROWSER_HEADERS, timeout=timeout, allow_redirects=True)
    resp.raise_for_status()
    html = resp.text[:1_500_000]

    # Optional Playwright fallback for ArvanCloud JS challenge pages (e.g. eshop.eca.ir)
    if is_bot_challenge_html(html) and os.environ.get("PLAYWRIGHT_FALLBACK", "").lower() in ("1", "true", "yes"):
        try:
            from playwright.sync_api import sync_playwright  # type: ignore

            with sync_playwright() as p:
                browser = p.chromium.launch(headless=True)
                try:
                    page = browser.new_page(locale="fa-IR")
                    page.goto(url, wait_until="domcontentloaded", timeout=20000)
                    page.wait_for_timeout(3500)
                    html = page.content()[:1_500_000]
                finally:
                    browser.close()
        except Exception:
            pass

    return html
