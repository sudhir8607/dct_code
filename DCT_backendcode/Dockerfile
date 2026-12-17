FROM node:22-alpine
WORKDIR /app
COPY backend-node/package*.json ./
RUN npm install
COPY backend-node/ ./
RUN npm run build
EXPOSE 4000
CMD ["npm","start"]
