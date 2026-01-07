FROM node:22-slim

WORKDIR /app

# Install dependencies for better-sqlite3
RUN apt-get update && apt-get install -y python3 make g++ && rm -rf /var/lib/apt/lists/*

# Copy package files
COPY package*.json ./

# Install dependencies
RUN npm install

# Copy application files
COPY server.ts ./
COPY public ./public

# Create data directory for SQLite
RUN mkdir -p /data

ENV DB_PATH=/data/kadu.db
ENV NODE_ENV=production

# Expose port (Cloud Run uses PORT env var)
EXPOSE 8080

# Start server with experimental strip-types
CMD ["node", "--experimental-strip-types", "server.ts"]
