FROM node:22-alpine
WORKDIR /app
COPY package.json server.js lib.js ./
COPY public ./public
ENV NODE_ENV=production DATA_FILE=/data/pointage.json PORT=3000
VOLUME /data
USER node
EXPOSE 3000
CMD ["node", "server.js"]
