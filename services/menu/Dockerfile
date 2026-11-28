# ARM64 only: Fargate runs ARM64 and we build on Apple Silicon.
ARG NODE_IMAGE=node:24-alpine
FROM --platform=linux/arm64 ${NODE_IMAGE}
ENV NODE_ENV=production PORT=3000
WORKDIR /app

# Take the OS security fixes released since the base image was built.
RUN apk upgrade --no-cache

COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force

COPY src ./src
COPY scripts ./scripts

# The only writable place when the root filesystem is read only. Declared as a
# volume so that ECS keeps the image's permissions on it.
VOLUME ["/tmp"]

USER node
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=3s --start-period=10s --retries=3 \
  CMD wget -q -O /dev/null "http://127.0.0.1:${PORT}/health" || exit 1
CMD ["node", "src/server.js"]
