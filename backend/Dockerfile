# ENGAGE backend – build from the dct-app/backend folder:  docker build -t engage-backend .
FROM node:22-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build && npm run build:tools && cp db/*.sql dist-tools/db/

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY package*.json ./
RUN npm ci --omit=dev
COPY --from=build /app/dist ./dist
COPY --from=build /app/dist-tools ./dist-tools
COPY scripts ./scripts
EXPOSE 4000
# .env is not in the image: pass the settings with --env-file
CMD ["node", "dist/server.js"]
