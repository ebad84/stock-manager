"""Jalali (Persian) calendar utilities with Tehran (UTC+03:30) timezone support."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Optional, Tuple

TEHRAN_TZ = timezone(timedelta(hours=3, minutes=30))

_EN_DIGITS = "0123456789"
_FA_DIGITS = "۰۱۲۳۴۵۶۷۸۹"
_AR_DIGITS = "٠١٢٣٤٥٦٧٨٩"

_TO_FA_TABLE = str.maketrans(_EN_DIGITS, _FA_DIGITS)
_TO_EN_TABLE = str.maketrans(_FA_DIGITS + _AR_DIGITS, _EN_DIGITS + _EN_DIGITS)


def to_persian_digits(value: object) -> str:
    return str(value).translate(_TO_FA_TABLE)


def to_english_digits(value: object) -> str:
    return str(value).translate(_TO_EN_TABLE)


def gregorian_to_jalali(gy: int, gm: int, gd: int) -> Tuple[int, int, int]:
    """Convert Gregorian date to Jalali (jy, jm, jd) using the Kazemi/Borkowski algorithm."""
    g_d_m = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334]
    gy2 = gy + 1 if gm > 2 else gy
    days = (
        355666
        + (365 * gy)
        + ((gy2 + 3) // 4)
        - ((gy2 + 99) // 100)
        + ((gy2 + 399) // 400)
        + gd
        + g_d_m[gm - 1]
    )
    jy = -1595 + (33 * (days // 12053))
    days %= 12053
    jy += 4 * (days // 1461)
    days %= 1461
    if days > 365:
        jy += (days - 1) // 365
        days = (days - 1) % 365
    if days < 186:
        jm = 1 + (days // 31)
        jd = 1 + (days % 31)
    else:
        jm = 7 + ((days - 186) // 30)
        jd = 1 + ((days - 186) % 30)
    return jy, jm, jd


def jalali_today_str(now: Optional[datetime] = None) -> str:
    """Return today's Jalali date string (YYYY/MM/DD in Persian digits) in Tehran timezone."""
    dt = (now or datetime.now(timezone.utc)).astimezone(TEHRAN_TZ)
    jy, jm, jd = gregorian_to_jalali(dt.year, dt.month, dt.day)
    return to_persian_digits(f"{jy:04d}/{jm:02d}/{jd:02d}")


def jalali_now_str(now: Optional[datetime] = None) -> str:
    """Return current Jalali date and time (YYYY/MM/DD HH:MM) in Tehran timezone."""
    dt = (now or datetime.now(timezone.utc)).astimezone(TEHRAN_TZ)
    jy, jm, jd = gregorian_to_jalali(dt.year, dt.month, dt.day)
    return to_persian_digits(f"{jy:04d}/{jm:02d}/{jd:02d} {dt.hour:02d}:{dt.minute:02d}")


def normalize_jalali_date(raw: Optional[str]) -> str:
    """Normalize a Jalali date string to Persian digits YYYY/MM/DD if valid, else stripped string."""
    if not raw:
        return ""
    text = to_english_digits(raw).strip().replace("-", "/")
    parts = [p for p in text.split("/") if p]
    if len(parts) == 3 and all(p.isdigit() for p in parts):
        y, m, d = int(parts[0]), int(parts[1]), int(parts[2])
        if 1300 <= y <= 1500 and 1 <= m <= 12 and 1 <= d <= 31:
            return to_persian_digits(f"{y:04d}/{m:02d}/{d:02d}")
    return str(raw).strip()
