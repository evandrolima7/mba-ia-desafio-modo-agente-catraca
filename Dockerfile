FROM node:24-bookworm-slim
WORKDIR /app
COPY src ./src
RUN mkdir -p /data && chown node:node /data
USER node
ENV DB_PATH=/data/catraca.sqlite
EXPOSE 3000
CMD ["node", "src/server.mjs"]
