FROM node:22-alpine

WORKDIR /app
COPY package.json ./
COPY server ./server
COPY public ./public

ENV NODE_ENV=production
ENV PORT=4200
ENV DATA_DIR=/app/data

EXPOSE 4200
CMD ["node", "server/index.js"]
