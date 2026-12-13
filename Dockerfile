FROM node:24-bookworm
RUN apt-get update && apt-get install -y --no-install-recommends postgresql-client && rm -rf /var/lib/apt/lists/*
WORKDIR /shop
COPY package*.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run generate && npm run build && mkdir -p backups && chown node:node backups
USER node
EXPOSE 3000
CMD ["npm","start"]
