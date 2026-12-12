# Falcon: the React UI built by Vite, served by the Express server. Two stages: the build tools stay out of the image.
FROM node:24-alpine AS ui
WORKDIR /ui
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production FALCON_PUBLIC_DIR=/app/public
COPY server/package.json server/package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY server/src ./src
COPY server/migrations ./migrations
COPY --from=ui /ui/dist ./public
# Not root; the numeric id lets Kubernetes check runAsNonRoot.
USER 10001:10001
EXPOSE 8099
CMD ["node", "src/index.js"]
