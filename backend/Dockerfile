FROM node:22-alpine AS runtime
WORKDIR /srv
RUN apk add --no-cache openssl
COPY package*.json ./
COPY backend/package.json backend/
COPY frontend/package.json frontend/
COPY backend/prisma backend/prisma
RUN npm ci --omit=dev --workspace backend
RUN npm run db:generate --workspace backend
COPY backend/src backend/src
COPY backend/scripts backend/scripts
USER node
EXPOSE 4000
CMD ["sh", "-c", "npm run db:migrate -w backend && exec node backend/src/server.js"]

FROM runtime AS development
COPY backend/integration backend/integration
COPY backend/test backend/test

# Render builds the last stage. Keep test fixtures out of the deployment.
FROM runtime AS production
