# syntax=docker/dockerfile:1
# GFH Corp — React/Vite static build served by unprivileged Nginx (Fly.io).
# Vite inlines VITE_* values at BUILD time. Pass them as build args (public values only).
# NEVER pass service_role keys, DB passwords, or OAuth client secrets.

# ---------- Stage 1: build ----------
FROM node:22.14.0-alpine3.21 AS build
WORKDIR /app

# APP_MODE=production -> main Supabase project; APP_MODE=staging -> staging project (+ staging banner)
ARG APP_MODE=production
ARG VITE_SUPABASE_URL
ARG VITE_SUPABASE_PUBLISHABLE_KEY
ARG VITE_SUPABASE_OTP_LENGTH=6
ARG VITE_APP_ENV=

COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

COPY . .

# Fail fast if required public build variables are missing
RUN test -n "$VITE_SUPABASE_URL" && test -n "$VITE_SUPABASE_PUBLISHABLE_KEY" \
    || (echo "ERROR: VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY build args are required" && exit 1)

ENV VITE_SUPABASE_URL=$VITE_SUPABASE_URL \
    VITE_SUPABASE_PUBLISHABLE_KEY=$VITE_SUPABASE_PUBLISHABLE_KEY \
    VITE_SUPABASE_OTP_LENGTH=$VITE_SUPABASE_OTP_LENGTH \
    VITE_APP_ENV=$VITE_APP_ENV

RUN npx tsc -b && npx vite build --mode "$APP_MODE"

# ---------- Stage 2: serve ----------
FROM nginxinc/nginx-unprivileged:1.27.4-alpine AS runtime
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY nginx-security-headers.conf /etc/nginx/snippets/security-headers.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1:8080/healthz || exit 1
