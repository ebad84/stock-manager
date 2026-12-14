"""Unit & integration tests for Stock Manager (Python + Flask)."""

from __future__ import annotations

import base64
import importlib.util
import sys
import tempfile
import unittest
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from jalali_utils import gregorian_to_jalali, jalali_today_str, normalize_jalali_date, to_english_digits, to_persian_digits
from scraper import is_bot_challenge_html, parse_product_html
from security import safe_resolve_under, sanitize_archive_filename, validate_external_url


class TestJalaliUtils(unittest.TestCase):
    def test_gregorian_to_jalali_nowruz(self):
        self.assertEqual(gregorian_to_jalali(2025, 3, 21), (1404, 1, 1))
        self.assertEqual(gregorian_to_jalali(2026, 3, 21), (1405, 1, 1))

    def test_tehran_timezone_rollover(self):
        # 2026-03-20 21:00 UTC == 2026-03-21 00:30 Tehran (Nowruz 1405/01/01)
        dt = datetime(2026, 3, 20, 21, 0, tzinfo=timezone.utc)
        self.assertEqual(jalali_today_str(dt), "۱۴۰۵/۰۱/۰۱")

    def test_digit_conversion_and_normalize(self):
        self.assertEqual(to_persian_digits("1405/05/03"), "۱۴۰۵/۰۵/۰۳")
        self.assertEqual(to_english_digits("۱۴۰۵/۰۵/۰۳"), "1405/05/03")
        self.assertEqual(normalize_jalali_date("1405-5-3"), "۱۴۰۵/۰۵/۰۳")


class TestSecurity(unittest.TestCase):
    def test_validate_external_url_blocks_private_and_local(self):
        for bad in (
            "http://127.0.0.1:5000/api/dashboard",
            "http://localhost/admin",
            "http://169.254.169.254/latest/meta-data",
            "http://10.0.0.1/secret",
            "file:///etc/passwd",
            "javascript:alert(1)",
        ):
            ok, _, _ = validate_external_url(bad, resolve_dns=False)
            self.assertFalse(ok, f"Should have blocked {bad}")

        ok, norm, _ = validate_external_url(
            "https://lionelectronic.ir/products/6257-GS-GG1326402FFYJ-R",
            resolve_dns=False,
        )
        self.assertTrue(ok)
        self.assertEqual(norm, "https://lionelectronic.ir/products/6257-GS-GG1326402FFYJ-R")

    def test_zip_slip_filename_sanitizer(self):
        self.assertIsNone(sanitize_archive_filename("../../etc/passwd"))
        self.assertIsNone(sanitize_archive_filename(".."))
        self.assertEqual(sanitize_archive_filename("datasheet.pdf"), "datasheet.pdf")

        with tempfile.TemporaryDirectory() as tmp:
            base = Path(tmp)
            self.assertIsNone(safe_resolve_under(base, "../escape.txt"))
            resolved = safe_resolve_under(base, "safe.pdf")
            self.assertIsNotNone(resolved)
            self.assertEqual(resolved.parent, base.resolve())


class TestProductScraper(unittest.TestCase):
    def test_lion_electronic_extraction(self):
        html = """<!doctype html><html><head>
        <meta property="og:image" content="/uploads/products/68a6d4f972a74.png" />
        </head><body>
        <h1>GS-GG1326402FFYJ-R</h1>
        <div class="price-row">3,630,960 ریال</div>
        <table>
          <tr><td>Yes</td><td>Backlighting</td></tr>
          <tr><td>132 x 64</td><td>Resolution</td></tr>
        </table>
        <a href="/uploads/catalog/GS-GG1326402FFYJ-R-Genda-LCD.pdf">Download</a>
        </body></html>"""

        res = parse_product_html(html, "https://lionelectronic.ir/products/6257-GS-GG1326402FFYJ-R")
        self.assertEqual(res["vendor"], "لیون الکترونیک")
        self.assertEqual(res["name"], "GS-GG1326402FFYJ-R")
        self.assertEqual(res["unitPrice"], 363096)
        self.assertEqual(res["imageUrl"], "https://lionelectronic.ir/uploads/products/68a6d4f972a74.png")
        self.assertEqual(len(res["datasheets"]), 1)
        self.assertIn("GS-GG1326402FFYJ-R-Genda-LCD.pdf", res["datasheets"][0]["title"])
        self.assertIn("Backlighting: Yes", res["description"])
        self.assertIn("Resolution: 132 x 64", res["description"])

    def test_eca_prestashop_extraction(self):
        html = """<!doctype html><html><head>
        <meta property="og:title" content="رزبری پای پیکو Raspberry Pi Pico H" />
        <meta property="og:image" content="https://eshop.eca.ir/135090-medium_default/pico.jpg" />
        <meta property="product:price:amount" content="29000000" />
        <meta property="product:price:currency" content="IRR" />
        </head><body>
        <h1>رزبری پای پیکو Raspberry Pi Pico H</h1>
        <div class="product-description">برد میکروکنترلر RP2040 دو هسته‌ای با هدر لحیم‌شده.</div>
        <a href="https://server4.eca.ir/eshop/000/raspberrypi_pico/raspberrypi_pico.pdf">Datasheet</a>
        </body></html>"""

        res = parse_product_html(html, "https://eshop.eca.ir/raspberry-pi/21215-pico.html")
        self.assertEqual(res["vendor"], "فروشگاه ECA")
        self.assertEqual(res["unitPrice"], 2900000)
        self.assertIn("RP2040", res["description"])
        self.assertEqual(len(res["datasheets"]), 1)

    def test_caferobot_jsonld_extraction(self):
        html = """<!doctype html><html><head>
        <script type="application/ld+json">
        {"@type":"Product","name":"Raspberry Pi 3 B","description":"برد ۶۴ بیتی چهار هسته‌ای","image":"https://thecaferobot.com/img/rpi3.jpg","offers":{"@type":"Offer","price":"4850000","priceCurrency":"IRT"}}
        </script>
        </head><body></body></html>"""

        res = parse_product_html(html, "https://thecaferobot.com/store/raspberry-pi-3-b")
        self.assertEqual(res["vendor"], "کافه ربات")
        self.assertEqual(res["name"], "Raspberry Pi 3 B")
        self.assertEqual(res["unitPrice"], 4850000)

    def test_bot_challenge_detection(self):
        self.assertTrue(is_bot_challenge_html("<html><title>Just a moment...</title><body>arcaptcha</body></html>"))
        self.assertFalse(is_bot_challenge_html("<html><body><h1>ESP32</h1></body></html>"))


HAS_FLASK = importlib.util.find_spec("flask") is not None and importlib.util.find_spec("flask_sqlalchemy") is not None


@unittest.skipUnless(HAS_FLASK, "Flask / Flask-SQLAlchemy not installed in this Python environment")
class TestFlaskApi(unittest.TestCase):
    def setUp(self):
        from app import create_app

        self.tmp = tempfile.TemporaryDirectory()
        root = Path(self.tmp.name)
        self.app = create_app(
            {
                "TESTING": True,
                "SQLALCHEMY_DATABASE_URI": f"sqlite:///{root / 'test.db'}",
                "UPLOADS_DIR": root / "uploads",
                "ATTACHMENTS_DIR": root / "uploads" / "attachments",
                "BACKUPS_DIR": root / "backups",
                "SEED_DEMO_DATA": True,
            }
        )
        self.client = self.app.test_client()

    def tearDown(self):
        self.tmp.cleanup()

    def test_dashboard_parts_attachments_and_backup(self):
        r = self.client.get("/api/dashboard")
        self.assertEqual(r.status_code, 200)
        self.assertGreaterEqual(r.get_json()["stats"]["partTypes"], 5)

        # SSRF blocked on extract-product
        ssrf = self.client.post("/api/extract-product", json={"url": "http://127.0.0.1:5000/api/health"})
        self.assertEqual(ssrf.status_code, 400)

        # Create part + PDF attachment + serve + delete
        created = self.client.post(
            "/api/parts",
            json={
                "name": "نمایشگر LCD تست",
                "description": "مشخصات آزمایشی",
                "sourceUrl": "https://lionelectronic.ir/products/6257-GS-GG1326402FFYJ-R",
            },
        )
        self.assertEqual(created.status_code, 201)
        part_id = created.get_json()["id"]

        pdf_b64 = base64.b64encode(b"%PDF-1.4 sample").decode("ascii")
        att_res = self.client.post(
            f"/api/parts/{part_id}/attachments",
            json={
                "title": "دیتاشیت نمایشگر",
                "filename": "lcd.pdf",
                "dataUrl": f"data:application/pdf;base64,{pdf_b64}",
            },
        )
        self.assertEqual(att_res.status_code, 201)
        att = att_res.get_json()
        self.assertEqual(att["kind"], "pdf")

        dl = self.client.get(att["filePath"])
        self.assertEqual(dl.status_code, 200)
        self.assertEqual(dl.headers.get("X-Content-Type-Options"), "nosniff")

        # Backup export
        exp = self.client.post(
            "/api/backup/export",
            json={"parts": True, "projects": True, "ideas": True, "invoices": True, "images": True},
        )
        self.assertEqual(exp.status_code, 200)
        self.assertTrue(exp.headers.get("X-Backup-Filename", "").endswith(".zip"))

        del_att = self.client.delete(f"/api/parts/{part_id}/attachments/{att['id']}")
        self.assertEqual(del_att.status_code, 200)

    def test_project_invoices_edit_and_item_tags(self):
        orgs = self.client.get("/api/organizations").get_json()
        tags = self.client.get("/api/tags").get_json()
        parts = self.client.get("/api/parts").get_json()
        projects = self.client.get("/api/projects").get_json()

        org1, org2 = orgs[0], orgs[1]
        part = parts[0]
        proj = projects[0]

        # Create invoice with project link and part tagIds
        cr = self.client.post(
            "/api/invoices",
            json={
                "organizationId": org1["id"],
                "invoiceDate": "۱۴۰۵/۰۵/۱۲",
                "notes": "فاکتور تست",
                "projectIds": [proj["id"]],
                "items": [
                    {
                        "partId": part["id"],
                        "quantity": 2,
                        "unitPrice": 200000,
                        "tagIds": [tags[0]["id"], tags[1]["id"]],
                    }
                ],
            },
        )
        self.assertEqual(cr.status_code, 201)
        inv_dto = cr.get_json()
        inv_id = inv_dto["invoice"]["id"]
        self.assertEqual(len(inv_dto["invoice"]["projects"]), 1)
        self.assertEqual(len(inv_dto["items"][0]["partTags"]), 2)

        # Edit invoice changing organization & tags
        up = self.client.put(
            f"/api/invoices/{inv_id}",
            json={
                "organizationId": org2["id"],
                "invoiceDate": "۱۴۰۵/۰۵/۱۳",
                "received": True,
                "notes": "سازمان تغییر یافت",
                "items": [
                    {
                        "partId": part["id"],
                        "quantity": 2,
                        "unitPrice": 210000,
                        "tagIds": [tags[2]["id"]],
                    }
                ],
            },
        )
        self.assertEqual(up.status_code, 200)
        edited = up.get_json()
        self.assertEqual(edited["invoice"]["organizationId"], org2["id"])
        self.assertEqual(edited["invoice"]["organizationName"], org2["name"])
        self.assertEqual([t["id"] for t in edited["items"][0]["partTags"]], [tags[2]["id"]])

        # Verify Purchase vendor synced to org2
        part_detail = self.client.get(f"/api/parts/{part['id']}").get_json()
        linked_pu = [p for p in part_detail["purchases"] if p["invoiceId"] == inv_id]
        self.assertEqual(len(linked_pu), 1)
        self.assertEqual(linked_pu[0]["organizationId"], org2["id"])
        self.assertEqual(linked_pu[0]["vendor"], org2["name"])

        # Detach & re-attach invoice on project
        rm = self.client.delete(f"/api/projects/{proj['id']}/invoices/{inv_id}")
        self.assertEqual(rm.status_code, 200)
        self.assertEqual(rm.get_json()["project"]["invoiceCount"], 0)

        st = self.client.put(
            f"/api/projects/{proj['id']}/invoices",
            json={"invoiceIds": [inv_id]},
        )
        self.assertEqual(st.status_code, 200)
        self.assertEqual(st.get_json()["project"]["invoiceCount"], 1)

    def test_project_invoice_allocation_and_complete_without_return(self):
        org = self.client.post("/api/organizations", json={"name": "فروشگاه پروژه"}).get_json()
        p1 = self.client.post("/api/parts", json={"name": "برد RP2040"}).get_json()
        p2 = self.client.post("/api/parts", json={"name": "خازن ۱۰۰uF"}).get_json()

        inv = self.client.post(
            "/api/invoices",
            json={
                "organizationId": org["id"],
                "items": [
                    {"partId": p1["id"], "quantity": 3, "unitPrice": 200000},
                    {"partId": p2["id"], "quantity": 4, "unitPrice": 10000},
                ],
            },
        ).get_json()["invoice"]

        proj = self.client.post("/api/projects", json={"name": "دستگاه تحویلی"}).get_json()

        # Assign invoice without auto-allocate
        linked = self.client.put(
            f"/api/projects/{proj['id']}/invoices",
            json={"invoiceIds": [inv["id"]], "autoAllocateParts": False},
        ).get_json()
        self.assertEqual(len(linked["invoiceParts"]), 2)

        # Allocate 1 unit of p1 directly from the invoice
        pp = self.client.post(
            f"/api/projects/{proj['id']}/parts",
            json={"partId": p1["id"], "quantityUsed": 1, "invoiceId": inv["id"]},
        )
        self.assertEqual(pp.status_code, 201)
        self.assertEqual(pp.get_json()["invoiceId"], inv["id"])
        self.assertEqual(pp.get_json()["organizationId"], org["id"])

        # Complete project without returning parts + deductRemainingInvoiceParts
        comp = self.client.post(
            f"/api/projects/{proj['id']}/complete",
            json={"returns": [], "deductRemainingInvoiceParts": True},
        )
        self.assertEqual(comp.status_code, 200)
        comp_data = comp.get_json()
        self.assertEqual(comp_data["project"]["status"], "completed")
        self.assertEqual(comp_data["returnedTotal"], 0)
        self.assertEqual(comp_data["allocatedUnits"], 6)

        # Free stock should be 0 for both parts
        self.assertEqual(self.client.get(f"/api/parts/{p1['id']}").get_json()["part"]["quantityFree"], 0)
        self.assertEqual(self.client.get(f"/api/parts/{p2['id']}").get_json()["part"]["quantityFree"], 0)

        # Test auto-allocate + bulk allocate endpoint
        inv2 = self.client.post(
            "/api/invoices",
            json={
                "organizationId": org["id"],
                "items": [{"partId": p1["id"], "quantity": 2, "unitPrice": 200000}],
            },
        ).get_json()["invoice"]
        proj2 = self.client.post("/api/projects", json={"name": "پروژه خودکار"}).get_json()
        auto = self.client.put(
            f"/api/projects/{proj2['id']}/invoices",
            json={"invoiceIds": [inv2["id"]], "autoAllocateParts": True},
        )
        self.assertEqual(auto.status_code, 200)
        self.assertEqual(auto.get_json()["allocationSummary"]["allocatedUnits"], 2)

        # Idempotent bulk allocate returns 0
        again = self.client.post(f"/api/projects/{proj2['id']}/allocate-invoice-parts", json={})
        self.assertEqual(again.status_code, 200)
        self.assertEqual(again.get_json()["allocatedUnits"], 0)


if __name__ == "__main__":
    unittest.main()


