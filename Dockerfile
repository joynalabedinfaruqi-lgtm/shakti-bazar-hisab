FROM node:20-alpine
WORKDIR /app
COPY package.json ./
RUN npm install --omit=dev
COPY server.js ./
COPY public ./public
ENV NODE_ENV=production
ENV PORT=8080
ENV DATA_DIR=/app/data
VOLUME ["/app/data"]
EXPOSE 8080
USER node
CMD ["node", "server.js"]
