#!/usr/bin/env bash
set -euo pipefail

# One-step Linux systemd service installer for Stock Manager (no Docker required)
# Usage: sudo bash deploy/install-service.sh

APP_DIR="${APP_DIR:-/opt/stock-manager}"
SERVICE_USER="${SERVICE_USER:-stockmgr}"
SERVICE_NAME="stock-manager"
SRC_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

if [[ "${EUID}" -ne 0 ]]; then
  echo "لطفاً این اسکریپت را با دسترسی root (sudo) اجرا کنید:"
  echo "  sudo bash deploy/install-service.sh"
  exit 1
fi

echo "==> ۱. ایجاد کاربر اختصاصی سرویس (${SERVICE_USER})..."
if ! id -u "${SERVICE_USER}" >/dev/null 2>&1; then
  useradd --system --create-home --shell /usr/sbin/nologin "${SERVICE_USER}"
fi

echo "==> ۲. آماده‌سازی مسیر نصب (${APP_DIR})..."
mkdir -p "${APP_DIR}"
if [[ "${SRC_DIR}" != "${APP_DIR}" ]]; then
  tar -C "${SRC_DIR}" \
    --exclude='.git' \
    --exclude='.venv' \
    --exclude='venv' \
    --exclude='.env' \
    --exclude='data' \
    --exclude='__pycache__' \
    --exclude='*.pyc' \
    -cf - . | tar -C "${APP_DIR}" -xf -
fi
mkdir -p "${APP_DIR}/data/uploads/attachments" "${APP_DIR}/data/backups"

echo "==> ۳. ساخت محیط مجازی پایتون و نصب وابستگی‌ها..."
python3 -m venv "${APP_DIR}/.venv"
"${APP_DIR}/.venv/bin/pip" install --upgrade pip
"${APP_DIR}/.venv/bin/pip" install -r "${APP_DIR}/requirements.txt"

if [[ ! -f "${APP_DIR}/frontend/dist/index.html" ]]; then
  echo "خطا: پوشه بیلدشده frontend/dist یافت نشد. مخزن را به‌صورت کامل کلون کنید." >&2
  exit 1
fi

echo "==> ۴. ساخت فایل تنظیمات .env در صورت نبودن..."
if [[ ! -f "${APP_DIR}/.env" ]]; then
  SECRET=$("${APP_DIR}/.venv/bin/python" -c "import secrets; print(secrets.token_hex(32))")
  cat > "${APP_DIR}/.env" <<EOF
SECRET_KEY=${SECRET}
PORT=5000
DATA_DIR=${APP_DIR}/data
SEED_DEMO_DATA=1
PLAYWRIGHT_FALLBACK=0
FLASK_DEBUG=0
EOF
  chmod 600 "${APP_DIR}/.env"
fi

chown -R "${SERVICE_USER}:${SERVICE_USER}" "${APP_DIR}"

echo "==> ۵. نصب و فعال‌سازی سرویس systemd..."
sed \
  -e "s|/opt/stock-manager|${APP_DIR}|g" \
  -e "s|User=stockmgr|User=${SERVICE_USER}|g" \
  -e "s|Group=stockmgr|Group=${SERVICE_USER}|g" \
  "${APP_DIR}/deploy/stock-manager.service" > "/etc/systemd/system/${SERVICE_NAME}.service"

systemctl daemon-reload
systemctl enable "${SERVICE_NAME}"
systemctl restart "${SERVICE_NAME}"

echo ""
echo "نصب با موفقیت انجام شد! سرویس ${SERVICE_NAME} هم‌اکنون فعال است."
echo "آدرس دسترسی: http://localhost:5000"
echo "بررسی وضعیت: sudo systemctl status ${SERVICE_NAME}"
echo "مشاهده لاگ‌ها: sudo journalctl -u ${SERVICE_NAME} -f"
