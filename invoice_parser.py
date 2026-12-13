"""
HTML invoice parser for Iranian electronics stores:
  - Lion Electronic (lionelectronic.ir)
  - CafeRobot (thecaferobot.com)
  - ECA eShop (eshop.eca.ir)
  - Generic HTML order/invoice tables

Pure stdlib implementation so unit tests run identically with or without bs4.
Returns the exact ExtractedInvoiceDTO contract expected by the React frontend.
"""

from __future__ import annotations

import html as html_lib
import re
from typing import Any, Dict, List
from urllib.parse import urljoin, urlparse

from jalali_utils import normalize_jalali_date, to_english_digits

_BIDI_RE = re.compile(r"[\u200e\u200f\u202a-\u202e\ufeff]")
_SCRIPT_RE = re.compile(r"<script[\s\S]*?</script>", re.I)
_STYLE_RE = re.compile(r"<style[\s\S]*?</style>", re.I)
_BR_RE = re.compile(r"<br\s*/?>", re.I)
_TAG_RE = re.compile(r"<[^>]+>")
_WS_RE = re.compile(r"\s+")
_CELL_RE = re.compile(r"<(?:td|th)\b[^>]*>([\s\S]*?)</(?:td|th)>", re.I)


def _strip_tags(fragment: str) -> str:
    txt = _SCRIPT_RE.sub(" ", fragment)
    txt = _STYLE_RE.sub(" ", txt)
    txt = _BR_RE.sub(" ", txt)
    txt = _TAG_RE.sub(" ", txt)
    txt = html_lib.unescape(txt)
    txt = _BIDI_RE.sub("", txt)
    return _WS_RE.sub(" ", txt).strip()


def _clean_text(raw: str) -> str:
    txt = html_lib.unescape(raw or "")
    txt = _BIDI_RE.sub("", txt)
    return _WS_RE.sub(" ", txt).strip()


def _parse_amount(raw: str) -> int:
    norm = to_english_digits(_clean_text(raw))
    norm = re.sub(r"[٬,،]", "", norm).replace("٫", ".")
    m = re.search(r"(\d+(?:\.\d+)?)", norm)
    if not m:
        return 0
    try:
        val = float(m.group(1))
        return round(val) if val >= 0 else 0
    except ValueError:
        return 0


def _parse_qty(raw: str) -> int:
    norm = re.sub(r"[٬,،]", "", to_english_digits(_clean_text(raw)))
    m = re.search(r"(\d+)", norm)
    if not m:
        return 1
    val = int(m.group(1))
    return val if val > 0 else 1


def _to_toman(amount: int, currency: str) -> int:
    if amount <= 0:
        return 0
    return round(amount / 10) if currency == "IRR" else round(amount)


def _extract_jalali_date(raw: str) -> str:
    eng = to_english_digits(_clean_text(raw))
    m = re.search(r"(1[34]\d{2})[/-](\d{1,2})[/-](\d{1,2})", eng)
    if not m:
        return ""
    return normalize_jalali_date(f"{m.group(1)}/{m.group(2)}/{m.group(3)}")


def _resolve_product_url(href: str, base_origin: str) -> str:
    trimmed = html_lib.unescape(href or "").strip()
    if not trimmed or trimmed.startswith("#") or trimmed.lower().startswith("javascript:"):
        return ""
    resolved = urljoin(base_origin, trimmed)
    parsed = urlparse(resolved)
    if parsed.scheme not in ("http", "https"):
        return ""
    return resolved


def _extract_first_href(fragment: str, base_origin: str) -> str:
    m = re.search(r'<a[^>]+href=["\']([^"\']+)["\']', fragment, re.I)
    return _resolve_product_url(m.group(1), base_origin) if m else ""


def _extract_balanced_tag(doc: str, open_pattern: str, tag_name: str) -> str:
    start_m = re.search(open_pattern, doc, re.I)
    if not start_m:
        return ""
    start_idx = start_m.start()
    tag_re = re.compile(rf"<(/?){tag_name}\b[^>]*>", re.I)
    depth = 0
    for m in tag_re.finditer(doc, start_idx):
        if m.group(1) == "/":
            depth -= 1
            if depth <= 0:
                return doc[start_idx : m.end()]
        else:
            depth += 1
    return doc[start_idx:]


def _get_cells(tr_html: str) -> List[str]:
    return [m.group(1) for m in _CELL_RE.finditer(tr_html)]


def _detect_store(doc: str) -> str:
    low = doc.lower()
    if "product-list-factor" in low or "lionelectronic.ir" in low or "لیون الکترونیک" in doc:
        return "lion"
    if "my-orders-table" in low or "thecaferobot.com" in low or "کافه ربات" in doc:
        return "caferobot"
    if 'id="order-products"' in low or "id='order-products'" in low or "eshop.eca.ir" in low or "الکترونیک ECA" in doc:
        return "eca"
    return "generic"


def _parse_lion(doc: str) -> Dict[str, Any]:
    base_origin = "https://lionelectronic.ir"
    currency = "IRT" if ("تومان" in doc and "به ریال" not in doc) else "IRR"
    warnings: List[str] = []

    canon_m = re.search(r'<link[^>]+rel=["\']canonical["\'][^>]+href=["\']([^"\']+)["\']', doc, re.I) or re.search(
        r'<meta[^>]+property=["\']og:url["\'][^>]+content=["\']([^"\']+)["\']', doc, re.I
    )
    source_url = _resolve_product_url(canon_m.group(1), base_origin) if canon_m else ""

    invoice_number = ""
    order_number = ""
    order_date = ""
    header_table = _extract_balanced_tag(
        doc, r'<table[^>]+class=["\'][^"\']*invoice-header-table[^"\']*["\'][^>]*>', "table"
    )
    if header_table:
        for tr_m in re.finditer(r"<tr[^>]*>([\s\S]*?)</tr>", header_table, re.I):
            cells = [_strip_tags(c) for c in _get_cells(tr_m.group(1))]
            for i in range(len(cells) - 1):
                lbl, val = cells[i], cells[i + 1]
                if "شماره فاکتور" in lbl and not invoice_number:
                    invoice_number = to_english_digits(val)
                if "شماره سفارش" in lbl and not order_number:
                    order_number = to_english_digits(val)
                if "تاریخ ثبت سفارش" in lbl and not order_date:
                    order_date = _extract_jalali_date(val)

    if not order_number:
        m = re.search(r"شماره\s*سفارش[:\s_#-]*([0-9۰-۹]+)", doc)
        if m:
            order_number = to_english_digits(m.group(1))

    items: List[Dict[str, Any]] = []
    subtotal_orig = 0
    prod_table = _extract_balanced_tag(
        doc, r'<table[^>]+class=["\'][^"\']*product-list-factor[^"\']*["\'][^>]*>', "table"
    )
    if prod_table:
        tb_m = re.search(r"<tbody[^>]*>([\s\S]*?)</tbody>", prod_table, re.I)
        body_html = tb_m.group(1) if tb_m else prod_table
        for tr_m in re.finditer(r"<tr([^>]*)>([\s\S]*?)</tr>", body_html, re.I):
            attrs, inner = tr_m.group(1) or "", tr_m.group(2) or ""
            if re.search(r"invoice-words-row", attrs, re.I):
                continue
            if re.search(r"invoice-total-row", attrs, re.I):
                tds = _get_cells(inner)
                if len(tds) >= 2:
                    subtotal_orig = _parse_amount(_strip_tags(tds[-1]))
                continue
            if re.search(r"<th\b", inner, re.I) and not re.search(r"<td\b", inner, re.I):
                continue

            tds = _get_cells(inner)
            if len(tds) < 6:
                continue

            code = to_english_digits(_strip_tags(tds[1]))
            name_cell = tds[2]
            link_m = (
                re.search(
                    r'<a[^>]+class=["\'][^"\']*invoice-product-link[^"\']*["\'][^>]*href=["\']([^"\']+)["\'][^>]*>([\s\S]*?)</a>',
                    name_cell,
                    re.I,
                )
                or re.search(
                    r'<a[^>]+href=["\']([^"\']+)["\'][^>]*class=["\'][^"\']*invoice-product-link[^"\']*["\'][^>]*>([\s\S]*?)</a>',
                    name_cell,
                    re.I,
                )
                or re.search(r'<a[^>]+href=["\']([^"\']+)["\'][^>]*>([\s\S]*?)</a>', name_cell, re.I)
            )
            product_url = _resolve_product_url(link_m.group(1), base_origin) if link_m else ""
            part_number = _strip_tags(link_m.group(2)) if link_m else ""

            desc_ps = [_strip_tags(p.group(1)) for p in re.finditer(r"<p[^>]*>([\s\S]*?)</p>", name_cell, re.I)]
            desc_ps = [p for p in desc_ps if p]
            persian_desc = desc_ps[0] if len(desc_ps) > 0 else ""
            english_desc = desc_ps[1] if len(desc_ps) > 1 else ""

            if persian_desc and part_number and part_number not in persian_desc:
                display_name = f"{persian_desc} ({part_number})"
            else:
                display_name = persian_desc or part_number or _strip_tags(name_cell)

            qty = _parse_qty(_strip_tags(tds[3]))
            unit_orig = _parse_amount(_strip_tags(tds[4]))
            total_orig = _parse_amount(_strip_tags(tds[5])) or (qty * unit_orig)

            items.append(
                {
                    "index": len(items) + 1,
                    "name": display_name,
                    "sku": code,
                    "partNumber": part_number,
                    "description": "\n".join([d for d in (persian_desc, english_desc) if d]),
                    "productUrl": product_url,
                    "quantity": qty,
                    "unitPriceOriginal": unit_orig,
                    "totalPriceOriginal": total_orig,
                    "unitPriceToman": _to_toman(unit_orig, currency),
                    "totalPriceToman": _to_toman(total_orig, currency),
                }
            )

    shipping_orig = 0
    shipping_method = ""
    discount_orig = 0
    grand_total_orig = 0
    customer_notes = ""
    tracking_code = ""

    summary_table = _extract_balanced_tag(
        doc, r'<table[^>]+class=["\'][^"\']*invoice-summary-table[^"\']*["\'][^>]*>', "table"
    )
    if summary_table:
        for tr_m in re.finditer(r"<tr([^>]*)>([\s\S]*?)</tr>", summary_table, re.I):
            attrs = tr_m.group(1) or ""
            tds = [_strip_tags(c) for c in _get_cells(tr_m.group(2))]
            if len(tds) < 2:
                continue
            lbl, val = tds[0], tds[1]
            if "هزینه ارسال" in lbl:
                if ":" in lbl:
                    shipping_method = lbl.split(":", 1)[1].strip()
                shipping_orig = _parse_amount(val)
            elif lbl == "تخفیف" or "کد تخفیف" in lbl:
                discount_orig += _parse_amount(val)
            elif re.search(r"invoice-order-total-row", attrs, re.I) or "مجموع سفارش" in lbl:
                grand_total_orig = _parse_amount(val)
            elif re.search(r"invoice-description-row", attrs, re.I) or "توضیحات" in lbl:
                customer_notes = val
            elif "کد رهگیری" in lbl:
                tracking_code = to_english_digits(val)

    if subtotal_orig == 0:
        subtotal_orig = sum(i["totalPriceOriginal"] for i in items)
    if grand_total_orig == 0:
        grand_total_orig = max(0, subtotal_orig + shipping_orig - discount_orig)
    if not items:
        warnings.append("هیچ ردیف کالایی در جدول فاکتور لیون الکترونیک یافت نشد.")

    return {
        "storeKey": "lion",
        "storeName": "لیون الکترونیک",
        "sourceUrl": source_url,
        "invoiceNumber": invoice_number,
        "orderNumber": order_number,
        "orderDate": order_date,
        "status": "",
        "originalCurrency": currency,
        "currencyLabel": "ریال" if currency == "IRR" else "تومان",
        "items": items,
        "subtotalOriginal": subtotal_orig,
        "shippingCostOriginal": shipping_orig,
        "discountOriginal": discount_orig,
        "grandTotalOriginal": grand_total_orig,
        "subtotalToman": _to_toman(subtotal_orig, currency),
        "shippingCostToman": _to_toman(shipping_orig, currency),
        "discountToman": _to_toman(discount_orig, currency),
        "grandTotalToman": _to_toman(grand_total_orig, currency),
        "shippingMethod": shipping_method,
        "trackingCode": tracking_code,
        "paymentMethod": "",
        "customerNotes": customer_notes,
        "warnings": warnings,
    }


def _parse_caferobot(doc: str) -> Dict[str, Any]:
    base_origin = "https://thecaferobot.com"
    currency = "IRT"
    warnings: List[str] = []

    order_number = ""
    title_m = re.search(r'<h1[^>]+class=["\'][^"\']*page-title[^"\']*["\'][^>]*>([\s\S]*?)</h1>', doc, re.I) or re.search(
        r"<title[^>]*>([\s\S]*?)</title>", doc, re.I
    )
    if title_m:
        nm = re.search(r"#?\s*([0-9۰-۹]{4,})", _strip_tags(title_m.group(1)))
        if nm:
            order_number = to_english_digits(nm.group(1))

    status_m = re.search(r'<span[^>]+class=["\'][^"\']*order-status[^"\']*["\'][^>]*>([\s\S]*?)</span>', doc, re.I)
    status = _strip_tags(status_m.group(1)) if status_m else ""

    date_m = re.search(r'<div[^>]+class=["\'][^"\']*order-date[^"\']*["\'][^>]*>([\s\S]*?)</div>', doc, re.I)
    order_date = _extract_jalali_date(_strip_tags(date_m.group(1))) if date_m else ""

    ship_m = re.search(
        r'<div[^>]+class=["\'][^"\']*box-order-shipping-method[^"\']*["\'][^>]*>[\s\S]*?<div[^>]+class=["\'][^"\']*box-content[^"\']*["\'][^>]*>([\s\S]*?)</div>',
        doc,
        re.I,
    )
    shipping_method = _strip_tags(ship_m.group(1)) if ship_m else ""

    pay_m = re.search(
        r'<div[^>]+class=["\'][^"\']*box-order-billing-method[^"\']*["\'][^>]*>[\s\S]*?<div[^>]+class=["\'][^"\']*box-content[^"\']*["\'][^>]*>([\s\S]*?)</div>',
        doc,
        re.I,
    )
    payment_method = _strip_tags(pay_m.group(1)) if pay_m else ""

    tracking_code = ""
    track_m = re.search(
        r'<[^>]+class=["\'][^"\']*tracking-number[^"\']*["\'][^>]*>([\s\S]*?)</(?:div|span|td|p)>', doc, re.I
    )
    if track_m:
        raw_track = to_english_digits(_strip_tags(track_m.group(1)))
        tm = re.search(r"[A-Za-z0-9]{8,}", raw_track)
        tracking_code = tm.group(0) if tm else raw_track

    items: List[Dict[str, Any]] = []
    subtotal_orig = 0
    shipping_orig = 0
    discount_orig = 0
    grand_total_orig = 0

    order_table = _extract_balanced_tag(doc, r'<table[^>]+id=["\']my-orders-table["\'][^>]*>', "table")
    if order_table:
        for rm in re.finditer(r'<tr[^>]+id=["\']order-item-row-\d+["\'][^>]*>([\s\S]*?)</tr>', order_table, re.I):
            tr_html = rm.group(1)

            name_td_m = re.search(r'<td[^>]+class=["\'][^"\']*\bcol\s+name\b[^"\']*["\'][^>]*>([\s\S]*?)</td>', tr_html, re.I)
            name_td = name_td_m.group(1) if name_td_m else ""
            product_url = _extract_first_href(name_td, base_origin)

            strong_m = re.search(
                r'<strong[^>]+class=["\'][^"\']*product-item-name[^"\']*["\'][^>]*>([\s\S]*?)</strong>', name_td, re.I
            )
            name = _strip_tags(strong_m.group(1)) if strong_m else _strip_tags(name_td)

            opt_m = re.search(r'<dl[^>]+class=["\'][^"\']*item-options[^"\']*["\'][^>]*>([\s\S]*?)</dl>', name_td, re.I)
            if opt_m:
                opt_parts = []
                for om in re.finditer(r"<dt[^>]*>([\s\S]*?)</dt>\s*<dd[^>]*>([\s\S]*?)</dd>", opt_m.group(1), re.I):
                    k, v = _strip_tags(om.group(1)), _strip_tags(om.group(2))
                    if k and v:
                        opt_parts.append(f"{k}: {v}")
                if opt_parts:
                    name = f"{name} ({'، '.join(opt_parts)})"

            sku_m = re.search(r'<td[^>]+class=["\'][^"\']*\bcol\s+sku\b[^"\']*["\'][^>]*>([\s\S]*?)</td>', tr_html, re.I)
            sku = _strip_tags(sku_m.group(1)) if sku_m else ""

            price_m = re.search(r'<td[^>]+class=["\'][^"\']*\bcol\s+price\b[^"\']*["\'][^>]*>([\s\S]*?)</td>', tr_html, re.I)
            unit_orig = _parse_amount(_strip_tags(price_m.group(1))) if price_m else 0

            qty_td_m = re.search(r'<td[^>]+class=["\'][^"\']*\bcol\s+qty\b[^"\']*["\'][^>]*>([\s\S]*?)</td>', tr_html, re.I)
            qty = 1
            if qty_td_m:
                qty_td = qty_td_m.group(1)
                ordered_m = re.search(
                    r'<li[^>]*>[\s\S]*?سفارش داده شده[\s\S]*?<span[^>]+class=["\'][^"\']*content[^"\']*["\'][^>]*>([\s\S]*?)</span>',
                    qty_td,
                    re.I,
                ) or re.search(r'<span[^>]+class=["\'][^"\']*content[^"\']*["\'][^>]*>([\s\S]*?)</span>', qty_td, re.I)
                qty = _parse_qty(_strip_tags(ordered_m.group(1))) if ordered_m else _parse_qty(_strip_tags(qty_td))

            sub_m = re.search(r'<td[^>]+class=["\'][^"\']*\bcol\s+subtotal\b[^"\']*["\'][^>]*>([\s\S]*?)</td>', tr_html, re.I)
            total_orig = _parse_amount(_strip_tags(sub_m.group(1))) if sub_m else (qty * unit_orig)

            items.append(
                {
                    "index": len(items) + 1,
                    "name": name,
                    "sku": sku,
                    "partNumber": sku,
                    "description": "",
                    "productUrl": product_url,
                    "quantity": qty,
                    "unitPriceOriginal": unit_orig,
                    "totalPriceOriginal": total_orig,
                    "unitPriceToman": _to_toman(unit_orig, currency),
                    "totalPriceToman": _to_toman(total_orig, currency),
                }
            )

        tfoot_m = re.search(r"<tfoot[^>]*>([\s\S]*?)</tfoot>", order_table, re.I)
        if tfoot_m:
            for fr in re.finditer(r"<tr([^>]*)>([\s\S]*?)</tr>", tfoot_m.group(1), re.I):
                cls = fr.group(1) or ""
                if re.search(r"base_grandtotal", cls, re.I):
                    continue
                row_txt = _strip_tags(fr.group(2))
                ps = re.search(r'<span[^>]+class=["\'][^"\']*price[^"\']*["\'][^>]*>([\s\S]*?)</span>', fr.group(2), re.I)
                amt = _parse_amount(_strip_tags(ps.group(1))) if ps else _parse_amount(row_txt)
                if re.search(r"\bsubtotal\b", cls, re.I) or "قیمت کالا" in row_txt:
                    subtotal_orig = amt
                elif re.search(r"\bshipping\b", cls, re.I) or "ارسال و حمل" in row_txt:
                    shipping_orig = amt
                elif re.search(r"\bdiscount\b", cls, re.I) or "تخفیف" in row_txt:
                    discount_orig = amt
                elif re.search(r"\bgrand_total\b", cls, re.I) or "مبلغ کل نهایی" in row_txt:
                    grand_total_orig = amt

    if subtotal_orig == 0:
        subtotal_orig = sum(i["totalPriceOriginal"] for i in items)
    if grand_total_orig == 0:
        grand_total_orig = max(0, subtotal_orig + shipping_orig - discount_orig)
    if not items:
        warnings.append("هیچ ردیف کالایی در جدول سفارش کافه ربات یافت نشد.")

    return {
        "storeKey": "caferobot",
        "storeName": "کافه ربات",
        "sourceUrl": f"{base_origin}/store/sales/order/view/" if order_number else "",
        "invoiceNumber": "",
        "orderNumber": order_number,
        "orderDate": order_date,
        "status": status,
        "originalCurrency": currency,
        "currencyLabel": "تومان",
        "items": items,
        "subtotalOriginal": subtotal_orig,
        "shippingCostOriginal": shipping_orig,
        "discountOriginal": discount_orig,
        "grandTotalOriginal": grand_total_orig,
        "subtotalToman": _to_toman(subtotal_orig, currency),
        "shippingCostToman": _to_toman(shipping_orig, currency),
        "discountToman": _to_toman(discount_orig, currency),
        "grandTotalToman": _to_toman(grand_total_orig, currency),
        "shippingMethod": shipping_method,
        "trackingCode": tracking_code,
        "paymentMethod": payment_method,
        "customerNotes": "",
        "warnings": warnings,
    }


def _parse_eca(doc: str) -> Dict[str, Any]:
    base_origin = "https://eshop.eca.ir"
    currency = "IRT" if ("تومان" in doc and "ریال" not in doc) else "IRR"
    warnings: List[str] = []

    og_m = re.search(r'<meta[^>]+property=["\']og:url["\'][^>]+content=["\']([^"\']+)["\']', doc, re.I) or re.search(
        r'<meta[^>]+content=["\']([^"\']+)["\'][^>]+property=["\']og:url["\']', doc, re.I
    )
    source_url = _resolve_product_url(og_m.group(1), base_origin) if og_m else ""

    order_number = ""
    ref_m = re.search(r'class=["\'][^"\']*order-detail-reference[^"\']*["\'][^>]*>([\s\S]*?)</', doc, re.I)
    if ref_m:
        order_number = to_english_digits(_strip_tags(ref_m.group(1)))
    else:
        tm = re.search(r"سفارش\s*[#_:\s]*([0-9۰-۹]+)", doc)
        if tm:
            order_number = to_english_digits(tm.group(1))

    order_date = ""
    dm = re.search(r"تاریخ\s*ثبت\s*سفارش\s*:?\s*(?:<[^>]+>\s*)*([0-9۰-۹]{4}[/-][0-9۰-۹]{1,2}[/-][0-9۰-۹]{1,2})", doc, re.I)
    if dm:
        order_date = _extract_jalali_date(dm.group(1))

    items: List[Dict[str, Any]] = []
    subtotal_orig = 0
    shipping_orig = 0
    discount_orig = 0
    grand_total_orig = 0

    prod_table = _extract_balanced_tag(doc, r'<table[^>]+id=["\']order-products["\'][^>]*>', "table")
    if prod_table:
        tb_m = re.search(r"<tbody[^>]*>([\s\S]*?)</tbody>", prod_table, re.I)
        body_html = tb_m.group(1) if tb_m else prod_table
        for tr_m in re.finditer(r"<tr[^>]*>([\s\S]*?)</tr>", body_html, re.I):
            tds = _get_cells(tr_m.group(1))
            if len(tds) < 4:
                continue

            name_td = tds[0]
            a_m = re.search(r'<a[^>]+href=["\']([^"\']+)["\'][^>]*>([\s\S]*?)</a>', name_td, re.I)
            product_url = _resolve_product_url(a_m.group(1), base_origin) if a_m else ""
            name = _strip_tags(a_m.group(2)) if a_m else ""

            full_txt = _strip_tags(name_td)
            sku_m = re.search(r"کد\s*کالا\s*:?\s*([A-Za-z0-9۰-۹_-]+)", full_txt)
            sku = to_english_digits(sku_m.group(1)) if sku_m else ""
            if not name:
                name = re.sub(r"کد\s*کالا\s*:?\s*[A-Za-z0-9۰-۹_-]+", "", full_txt).strip()

            qty = _parse_qty(_strip_tags(tds[1]))
            unit_orig = _parse_amount(_strip_tags(tds[2]))
            total_orig = _parse_amount(_strip_tags(tds[3])) or (qty * unit_orig)

            items.append(
                {
                    "index": len(items) + 1,
                    "name": name,
                    "sku": sku,
                    "partNumber": sku,
                    "description": "",
                    "productUrl": product_url,
                    "quantity": qty,
                    "unitPriceOriginal": unit_orig,
                    "totalPriceOriginal": total_orig,
                    "unitPriceToman": _to_toman(unit_orig, currency),
                    "totalPriceToman": _to_toman(total_orig, currency),
                }
            )

        tfoot_m = re.search(r"<tfoot[^>]*>([\s\S]*?)</tfoot>", prod_table, re.I)
        if tfoot_m:
            for fr in re.finditer(r"<tr([^>]*)>([\s\S]*?)</tr>", tfoot_m.group(1), re.I):
                cls = fr.group(1) or ""
                tds = [_strip_tags(c) for c in _get_cells(fr.group(2))]
                if len(tds) < 2:
                    continue
                lbl, amt = tds[0], _parse_amount(tds[-1])
                if re.search(r"line-products", cls, re.I) or "کالاها" in lbl:
                    subtotal_orig = amt
                elif re.search(r"line-shipping", cls, re.I) or "ارسال" in lbl:
                    shipping_orig = amt
                elif re.search(r"line-discount|voucher", cls, re.I) or "تخفیف" in lbl:
                    discount_orig += amt
                elif re.search(r"line-total", cls, re.I) or "مجموع" in lbl:
                    grand_total_orig = amt

    shipping_method = ""
    tracking_code = ""
    payment_method = ""
    for pm in re.finditer(
        r'<span[^>]+class=["\'][^"\']*obc-lbl[^"\']*["\'][^>]*>([\s\S]*?)</span>\s*<span[^>]+class=["\'][^"\']*obc-val[^"\']*["\'][^>]*>([\s\S]*?)</span>',
        doc,
        re.I,
    ):
        lbl, val = _strip_tags(pm.group(1)), _strip_tags(pm.group(2))
        if lbl == "حامل" and not shipping_method:
            shipping_method = val
        if "کد رهگیری" in lbl and not tracking_code:
            tracking_code = to_english_digits(val)
        if "روش پرداخت" in lbl and not payment_method:
            payment_method = val
        if lbl == "تاریخ" and not order_date:
            order_date = _extract_jalali_date(val)

    if subtotal_orig == 0:
        subtotal_orig = sum(i["totalPriceOriginal"] for i in items)
    if grand_total_orig == 0:
        grand_total_orig = max(0, subtotal_orig + shipping_orig - discount_orig)
    if not items:
        warnings.append("هیچ ردیف کالایی در جدول فاکتور فروشگاه ECA یافت نشد.")

    return {
        "storeKey": "eca",
        "storeName": "فروشگاه ECA",
        "sourceUrl": source_url,
        "invoiceNumber": "",
        "orderNumber": order_number,
        "orderDate": order_date,
        "status": "",
        "originalCurrency": currency,
        "currencyLabel": "ریال" if currency == "IRR" else "تومان",
        "items": items,
        "subtotalOriginal": subtotal_orig,
        "shippingCostOriginal": shipping_orig,
        "discountOriginal": discount_orig,
        "grandTotalOriginal": grand_total_orig,
        "subtotalToman": _to_toman(subtotal_orig, currency),
        "shippingCostToman": _to_toman(shipping_orig, currency),
        "discountToman": _to_toman(discount_orig, currency),
        "grandTotalToman": _to_toman(grand_total_orig, currency),
        "shippingMethod": shipping_method,
        "trackingCode": tracking_code,
        "paymentMethod": payment_method,
        "customerNotes": "",
        "warnings": warnings,
    }


def _parse_generic(doc: str) -> Dict[str, Any]:
    warnings: List[str] = []
    currency = "IRR" if ("ریال" in doc and "تومان" not in doc) else "IRT"
    title_m = re.search(r"<title[^>]*>([\s\S]*?)</title>", doc, re.I)
    title_text = _strip_tags(title_m.group(1)) if title_m else ""
    om = re.search(
        r"(?:سفارش|فاکتور|order|invoice)[^\d۰-۹]{0,12}([0-9۰-۹]{3,})",
        f"{title_text} {_strip_tags(doc[:6000])}",
        re.I,
    )
    order_number = to_english_digits(om.group(1)) if om else ""
    order_date = _extract_jalali_date(doc[:15000])

    items: List[Dict[str, Any]] = []
    for tbl_m in re.finditer(r"<table[^>]*>([\s\S]*?)</table>", doc, re.I):
        trs = [m.group(1) for m in re.finditer(r"<tr[^>]*>([\s\S]*?)</tr>", tbl_m.group(1), re.I)]
        if len(trs) < 2:
            continue
        headers = [_strip_tags(c) for c in _get_cells(trs[0])]
        joined = " ".join(headers)
        if not re.search(r"(کالا|محصول|شرح|نام|product|item)", joined, re.I):
            continue
        if not re.search(r"(قیمت|مبلغ|مجموع|price|total)", joined, re.I):
            continue

        name_idx = next((i for i, h in enumerate(headers) if re.search(r"(کالا|محصول|شرح|نام|product|item)", h, re.I)), 0)
        qty_idx = next((i for i, h in enumerate(headers) if re.search(r"(تعداد|qty|quantity)", h, re.I)), -1)
        unit_idx = next((i for i, h in enumerate(headers) if re.search(r"(واحد|فی|قیمت واحد|unit|price)", h, re.I)), -1)
        total_idx = next((i for i, h in enumerate(headers) if re.search(r"(جمع|مجموع|کل|subtotal|total)", h, re.I)), -1)

        for row_html in trs[1:]:
            raw_cells = _get_cells(row_html)
            if len(raw_cells) < 3:
                continue
            cells = [_strip_tags(c) for c in raw_cells]
            name = cells[name_idx] if name_idx < len(cells) else cells[0]
            if not name or re.match(r"^(جمع|مجموع|ارسال|تخفیف|مبلغ به حروف)", name):
                continue
            qty = _parse_qty(cells[qty_idx]) if 0 <= qty_idx < len(cells) else 1
            unit_p = _parse_amount(cells[unit_idx]) if 0 <= unit_idx < len(cells) else 0
            total_p = _parse_amount(cells[total_idx]) if 0 <= total_idx < len(cells) else qty * unit_p
            if unit_p == 0 and total_p == 0:
                continue
            final_unit = unit_p or round(total_p / max(1, qty))
            final_total = total_p or (qty * final_unit)
            items.append(
                {
                    "index": len(items) + 1,
                    "name": name,
                    "sku": "",
                    "partNumber": "",
                    "description": "",
                    "productUrl": _extract_first_href(raw_cells[name_idx] if name_idx < len(raw_cells) else "", "https://example.com"),
                    "quantity": qty,
                    "unitPriceOriginal": final_unit,
                    "totalPriceOriginal": final_total,
                    "unitPriceToman": _to_toman(final_unit, currency),
                    "totalPriceToman": _to_toman(final_total, currency),
                }
            )
        if items:
            break

    if not items:
        warnings.append(
            "قالب این فایل HTML به‌طور خودکار شناسایی نشد. قالب‌های پشتیبانی‌شده: لیون الکترونیک، کافه ربات و فروشگاه ECA."
        )
    else:
        warnings.append("این فاکتور با الگوی عمومی استخراج شده است؛ لطفاً مقادیر را پیش از ثبت بررسی کنید.")

    subtotal_orig = sum(i["totalPriceOriginal"] for i in items)
    store_name = re.split(r"[|–—-]", title_text)[0].strip()[:60] if title_text else "فروشگاه نامشخص"
    return {
        "storeKey": "generic",
        "storeName": store_name or "فروشگاه نامشخص",
        "sourceUrl": "",
        "invoiceNumber": "",
        "orderNumber": order_number,
        "orderDate": order_date,
        "status": "",
        "originalCurrency": currency,
        "currencyLabel": "ریال" if currency == "IRR" else "تومان",
        "items": items,
        "subtotalOriginal": subtotal_orig,
        "shippingCostOriginal": 0,
        "discountOriginal": 0,
        "grandTotalOriginal": subtotal_orig,
        "subtotalToman": _to_toman(subtotal_orig, currency),
        "shippingCostToman": 0,
        "discountToman": 0,
        "grandTotalToman": _to_toman(subtotal_orig, currency),
        "shippingMethod": "",
        "trackingCode": "",
        "paymentMethod": "",
        "customerNotes": "",
        "warnings": warnings,
    }


def parse_invoice_html(doc: str) -> Dict[str, Any]:
    if not isinstance(doc, str) or not doc.strip():
        return {
            "storeKey": "generic",
            "storeName": "نامشخص",
            "sourceUrl": "",
            "invoiceNumber": "",
            "orderNumber": "",
            "orderDate": "",
            "status": "",
            "originalCurrency": "IRT",
            "currencyLabel": "تومان",
            "items": [],
            "subtotalOriginal": 0,
            "shippingCostOriginal": 0,
            "discountOriginal": 0,
            "grandTotalOriginal": 0,
            "subtotalToman": 0,
            "shippingCostToman": 0,
            "discountToman": 0,
            "grandTotalToman": 0,
            "shippingMethod": "",
            "trackingCode": "",
            "paymentMethod": "",
            "customerNotes": "",
            "warnings": ["محتوای فایل HTML خالی است."],
        }

    store = _detect_store(doc)
    if store == "lion":
        return _parse_lion(doc)
    if store == "caferobot":
        return _parse_caferobot(doc)
    if store == "eca":
        return _parse_eca(doc)
    return _parse_generic(doc)
