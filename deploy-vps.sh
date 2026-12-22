#!/usr/bin/env bash
# Deploy do Sistema de Controle Interno (UCI) na VPS da Câmara Municipal de Itapoá.
# Uso: ./deploy-vps.sh   ou   ADMIN_PASSWORD='nova_senha' ./deploy-vps.sh
set -e

VPS_HOST="${VPS_HOST:-ticamitp@177.153.60.71}"
VPS_PORT="${VPS_PORT:-22}"
SSH_KEY="${SSH_KEY:-$HOME/.ssh/id_ed25519}"
LOCAL_DIR="$(cd "$(dirname "$0")" && pwd)"

echo "🚀 Conectando na VPS ($VPS_HOST:$VPS_PORT) para implantar o Controle Interno..."

REMOTE_ENV="export ADMIN_PASSWORD=$(printf '%q' "${ADMIN_PASSWORD:-}");"

ssh -o StrictHostKeyChecking=no -p "$VPS_PORT" -i "$SSH_KEY" "$VPS_HOST" "$REMOTE_ENV bash -s" << 'EOF'
set -e

APP_DIR=/var/www/controleinterno
sudo mkdir -p "$APP_DIR"
sudo chown -R "$USER":"$USER" "$APP_DIR"

if [ ! -d "$APP_DIR/.git" ]; then
  git clone https://github.com/Surflah/ControleInterno.git "$APP_DIR"
else
  cd "$APP_DIR"
  git fetch origin main
  git reset --hard origin/main
fi

mkdir -p "$APP_DIR/data/google" "$APP_DIR/data/batches"
chmod 700 "$APP_DIR/data/google"

if [ ! -f "$APP_DIR/.env" ]; then
  cat > "$APP_DIR/.env" << ENVEOF
DATABASE_PATH="./data/controle-interno.db"
GOOGLE_CREDENTIALS_PATH="./data/google/credentials.json"
GOOGLE_TOKEN_PATH="./data/google/token.json"
JWT_SECRET="$(openssl rand -hex 32)"
ENVEOF
  chmod 600 "$APP_DIR/.env"
fi
EOF

# Sincroniza credenciais OAuth2 locais apenas no primeiro deploy (nunca sobrescreve token.json já atualizado na VPS nem em queda de SSH)
if [ -f "$LOCAL_DIR/data/google/credentials.json" ] && [ -f "$LOCAL_DIR/data/google/token.json" ]; then
  TOKEN_CHECK="$(ssh -o StrictHostKeyChecking=no -p "$VPS_PORT" -i "$SSH_KEY" "$VPS_HOST" 'if [ -f /var/www/controleinterno/data/google/token.json ]; then echo EXISTS; else echo MISSING; fi' 2>/dev/null || echo SSH_ERROR)"
  if [ "$TOKEN_CHECK" = "MISSING" ]; then
    echo "🔐 Copiando credenciais OAuth2 Google iniciais para a VPS..."
    scp -o StrictHostKeyChecking=no -P "$VPS_PORT" -i "$SSH_KEY" \
      "$LOCAL_DIR/data/google/credentials.json" \
      "$LOCAL_DIR/data/google/token.json" \
      "$VPS_HOST:/var/www/controleinterno/data/google/"
  elif [ "$TOKEN_CHECK" = "SSH_ERROR" ]; then
    echo "⚠️ Não foi possível checar token.json na VPS; pulando cópia por segurança."
  fi
fi

ssh -o StrictHostKeyChecking=no -p "$VPS_PORT" -i "$SSH_KEY" "$VPS_HOST" "$REMOTE_ENV bash -s" << 'EOF'
set -e
cd /var/www/controleinterno
chmod 600 data/google/*.json 2>/dev/null || true

npm ci --silent || npm install --silent

if [ -n "$ADMIN_PASSWORD" ]; then
  npx tsx scripts/set-admin-password.ts
fi

npm run build

NPM_BIN="$(command -v npm)"
sed -e "s#^User=.*#User=$USER#" -e "s#/usr/bin/npm#$NPM_BIN#" deploy/controleinterno.service | sudo tee /etc/systemd/system/controleinterno.service > /dev/null
sudo systemctl daemon-reload
sudo systemctl enable controleinterno.service
sudo systemctl restart controleinterno.service

if [ ! -f /etc/nginx/sites-available/controleinterno ] || ! grep -q "ssl_certificate" /etc/nginx/sites-available/controleinterno; then
  sudo cp deploy/nginx-controleinterno.conf /etc/nginx/sites-available/controleinterno
  sudo ln -sf /etc/nginx/sites-available/controleinterno /etc/nginx/sites-enabled/controleinterno
  sudo nginx -t
  sudo systemctl reload nginx
  sudo certbot --nginx -d controleinterno.camaraitapoa.sc.gov.br --non-interactive --agree-tos \
    -m tecnologia@camaraitapoa.sc.gov.br --redirect || true
fi

sleep 3
curl -sS -o /dev/null -w "HTTP local (3009): %{http_code}\n" http://127.0.0.1:3009/login || true
echo "✅ Deploy em https://controleinterno.camaraitapoa.sc.gov.br concluído!"
EOF
