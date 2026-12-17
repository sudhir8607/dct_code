FROM node:22-alpine AS build
WORKDIR /app
COPY frontend-angular/package*.json ./
RUN npm install
COPY frontend-angular/ ./
RUN npm run build
FROM nginx:alpine
COPY --from=build /app/dist/engage/browser /usr/share/nginx/html
COPY deploy/nginx.conf /etc/nginx/conf.d/default.conf
EXPOSE 80
