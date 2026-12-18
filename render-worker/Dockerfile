FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg fonts-dejavu-core ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json ./
RUN npm install --omit=dev
COPY worker.mjs ./
ENV NODE_ENV=production
ENV IDLE_EXIT_MS=0
ENV POLL_INTERVAL_MS=5000
CMD ["npm","start"]
